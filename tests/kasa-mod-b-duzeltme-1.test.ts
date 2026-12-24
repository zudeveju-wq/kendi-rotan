// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { prepareManualDriveBackupUpload } from "@/components/backup/driveBackupFlowHelpers";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { Argon2idParams } from "@/core/crypto";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { resolveDriveWriteMode } from "@/lib/backup/driveBackupModePolicy";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import {
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  inspectRemoteDriveBackupState,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

function makeState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "88888888-8888-4888-8888-888888888888",
    usdTryRate: "40.00",
    holdings: [
      {
        id: "h-d1-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "35000.00",
        costTry: "25000.00",
        updatedAt: "2026-12-13T12:00:00.000Z",
      },
    ],
    cashflows: [],
    ...overrides,
  };
}

beforeEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
});

afterEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("Duzeltme 1 — Bulgu 1: Ortak Tek Dosyada Kosulsuz PATCH Ezme Engeli", () => {
  it("mevcut Drive dosyasi varken uploadBackupToDrive kosulsuz PATCH gondermez, dirtyAt korunur; bos hedef POST ve geri yukleme acik kalir", async () => {
    const existingStd = await createBackupEnvelope(makeState({ usdTryRate: "39.00" }));
    const existingEnc = await createEncryptedDriveBackup(makePayload(), "CihazAParola10!", { kdfParams: FAST_KDF });
    let patchCalls = 0;
    let postCalls = 0;
    let remoteHasFile = true;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/upload/drive/v3/files") && init?.method === "PATCH") {
        patchCalls += 1;
        return new Response(JSON.stringify({ id: "file_shared_1", modifiedTime: "2026-12-13T16:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("/upload/drive/v3/files") && init?.method === "POST") {
        postCalls += 1;
        return new Response(JSON.stringify({ id: "file_new_post", modifiedTime: "2026-12-13T16:05:00.000Z" }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(
          JSON.stringify({
            files: remoteHasFile
              ? [{ id: "file_shared_1", modifiedTime: "2026-12-13T15:00:00.000Z" }]
              : [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/file_new_post?alt=media")) return new Response(serializeBackupEnvelope(nextStd));
      if (url.includes("alt=media")) {
        return new Response(serializeBackupEnvelope(existingStd), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    markLocalDataUpdatedAt("2026-12-13T15:10:00.000Z", { markDriveDirty: true });
    const nextStd = await createBackupEnvelope(makeState({ usdTryRate: "41.00" }));
    await expect(uploadBackupToDrive("ya29.tok", nextStd, { writeGate: { startedEpoch: 0, intent: "manual_standard" } })).rejects.toMatchObject({
      code: "REMOTE_OVERWRITE_BLOCKED",
    });
    await expect(uploadBackupToDrive("ya29.tok", existingEnc, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } })).rejects.toMatchObject({
      code: "REMOTE_OVERWRITE_BLOCKED",
    });
    expect(patchCalls).toBe(0);
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();

    // Mevcut dosya geri yukleme (GET) akisi acik kalir
    const restored = await downloadBackupFromDrive("ya29.tok");
    expect(restored.payload.usdTryRate).toBe("39.00");

    // Gercekten bos yeni hedefe guvenli POST acik kalir
    remoteHasFile = false;
    const created = await uploadBackupToDrive("ya29.tok", nextStd, { writeGate: { startedEpoch: 0, intent: "manual_standard" }, expectedRemoteModifiedTime: null });
    expect(created.id).toBe("file_new_post");
    expect(postCalls).toBe(1);
    expect(patchCalls).toBe(0);
  });
});

describe("Duzeltme 1 — Bulgu 2: Hedef ve Koruma Dogrulamasi", () => {
  it("coklu aday veya nextPageToken durumunda hedef belirsiz sayilir ve manuel/oto gonderim sifir olur", async () => {
    let uploadCalls = 0;
    let mode: "multi" | "nextPageToken" | "error503" = "multi";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/upload/drive/v3/files") && (init?.method === "POST" || init?.method === "PATCH")) {
        uploadCalls += 1;
      }
      if (url.includes("spaces=appDataFolder")) {
        if (mode === "error503") {
          return new Response("Service Unavailable", { status: 503 });
        }
        if (mode === "nextPageToken") {
          return new Response(
            JSON.stringify({
              nextPageToken: "page_2_token",
              files: [{ id: "file_page_1", modifiedTime: "2026-12-13T15:00:00.000Z" }],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            files: [
              { id: "file_dup_1", modifiedTime: "2026-12-13T15:00:00.000Z" },
              { id: "file_dup_2", modifiedTime: "2026-12-13T14:00:00.000Z" },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    const state = makeState();
    writeDriveAutoSyncEnabled(true);

    // 1) Coklu aday
    expect((await inspectRemoteDriveBackupState("ya29.tok")).kind).toBe("ambiguous_remote");
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toThrow();
    expect((await runDriveAutoPush(state, "ya29.tok")).pushed).toBe(false);

    // 2) Tek aday + nextPageToken (eksik liste)
    mode = "nextPageToken";
    expect((await inspectRemoteDriveBackupState("ya29.tok")).kind).toBe("ambiguous_remote");
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toThrow();
    expect((await runDriveAutoPush(state, "ya29.tok")).pushed).toBe(false);

    // 3) Okuma hatasi (503) ASLA bos hesap sayilmaz
    mode = "error503";
    await expect(inspectRemoteDriveBackupState("ya29.tok")).rejects.toThrow();
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toThrow();
    expect((await runDriveAutoPush(state, "ya29.tok")).pushed).toBe(false);
    expect(uploadCalls).toBe(0);
  });

  it("ayni zaman farkli icerik, 1 sn fark, farkli dosya kimligi, hesap degisimi, acilmamis ve yanlis parolada mevcut yedek korunur", async () => {
    const state = makeState();
    const baseTime = "2026-12-13T15:00:00.000Z";
    const plusOneSec = "2026-12-13T15:00:01.000Z";

    // Ayni zaman + farkli icerik (checksum) -> blok
    expect(
      resolveDriveWriteMode({
        remoteState: {
          kind: "standard_plain",
          metadata: { id: "file_same_1", modifiedTime: baseTime },
          deviceId: state.deviceId,
          exportedAt: baseTime,
          checksumSha256: "b".repeat(64),
        },
        localMeta: {
          lastKnownRemoteFileId: "file_same_1",
          lastKnownRemoteModifiedAt: baseTime,
          lastSyncedRemoteChecksum: "a".repeat(64),
        },
        localDeviceId: state.deviceId,
        hasLocalData: true,
        explicitManual: true,
      }).action,
    ).toBe("block");

    // 1 sn fark (eski 2000ms toleransi kapali) -> blok
    expect(
      resolveDriveWriteMode({
        remoteState: {
          kind: "standard_plain",
          metadata: { id: "file_same_1", modifiedTime: plusOneSec },
          deviceId: state.deviceId,
          exportedAt: plusOneSec,
          checksumSha256: "a".repeat(64),
        },
        localMeta: {
          lastKnownRemoteFileId: "file_same_1",
          lastKnownRemoteModifiedAt: baseTime,
          lastSyncedRemoteChecksum: "a".repeat(64),
        },
        localDeviceId: state.deviceId,
        hasLocalData: true,
        explicitManual: true,
      }).action,
    ).toBe("block");

    // Farkli dosya kimligi (ayni zaman ve checksum olsa bile) -> blok
    expect(
      resolveDriveWriteMode({
        remoteState: {
          kind: "standard_plain",
          metadata: { id: "file_other_2", modifiedTime: baseTime },
          deviceId: state.deviceId,
          exportedAt: baseTime,
          checksumSha256: "a".repeat(64),
        },
        localMeta: {
          lastKnownRemoteFileId: "file_same_1",
          lastKnownRemoteModifiedAt: baseTime,
          lastSyncedRemoteChecksum: "a".repeat(64),
        },
        localDeviceId: state.deviceId,
        hasLocalData: true,
        explicitManual: true,
      }).action,
    ).toBe("block");

    // Hesap degisimi (accountSwitchInProgress) -> hem manuel hem otomatikte sifir gonderim
    let uploadCalls = 0;
    const realEncrypted = await createEncryptedDriveBackup(makePayload(), "GercekParola10!", { kdfParams: FAST_KDF });
    let returnEmpty = true;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/upload/drive/v3/files")) uploadCalls += 1;
      if (url.includes("spaces=appDataFolder")) {
        return new Response(
          JSON.stringify({
            files: returnEmpty ? [] : [{ id: "file_enc_1", modifiedTime: baseTime }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("alt=media")) {
        return new Response(JSON.stringify(realEncrypted), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    updateDriveSyncMeta({ accountSwitchInProgress: true });
    writeDriveAutoSyncEnabled(true);
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toThrow();
    expect((await runDriveAutoPush(state, "ya29.tok")).pushed).toBe(false);

    // Yeni telefonda acilmamis sifreli yedek + YANLIS ama >=10 karakter parola -> DECRYPTION_FAILED
    updateDriveSyncMeta({ accountSwitchInProgress: false });
    returnEmpty = false;
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toMatchObject({
      code: "PASSPHRASE_REQUIRED",
    });
    await expect(
      prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state, passphrase: "YanlisParola10!" }),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });
    expect(uploadCalls).toBe(0);
  });
});
