// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  prepareManualDriveBackupUpload,
  resolveDriveRestoreOutcome,
  syncDriveE2eeMetaAfterUpload,
} from "@/components/backup/driveBackupFlowHelpers";
import { lockDriveSessionPassphrase, unlockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { applyManualDriveSyncComplete } from "@/components/backup/useDriveAutoSyncLifecycle";
import { resolveSyncBadgePresentation } from "@/components/dashboard/DashboardSyncBadge";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  inspectRemoteDriveBackupState,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const PASS = "SentetikRollback14!";

interface StoredFile {
  id: string;
  name: string;
  modifiedTime: string;
  body: string;
}

function makeState(usdTryRate: string): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    usdTryRate,
    holdings: [
      {
        id: "h-r1-1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
        quantity: "10", marketValueTry: "1000.00", costTry: "900.00", updatedAt: "2026-12-14T09:00:00.000Z",
      },
    ],
    cashflows: [],
  };
}

function createDriveSim() {
  const files = new Map<string, StoredFile>();
  let idSeq = 0;
  let clockMs = Date.parse("2026-12-14T10:00:00.000Z");

  const parseMeta = (raw: string): { id?: string; name?: string } => {
    const part = raw.split("\r\n\r\n")[1] ?? "";
    try {
      return JSON.parse(part.split("\r\n--")[0] ?? "{}") as { id?: string; name?: string };
    } catch {
      return {};
    }
  };

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.r1", expiresIn: 3600 });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      idSeq += 1;
      return Response.json({ ids: [`r1_file_${String(idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      const meta = parseMeta(String(init.body ?? ""));
      const media = uploadedMedia(init);
      const id = meta.id ?? `r1_srv_${idSeq}`;
      if (files.has(id)) return Response.json({ error: { code: 409 } }, { status: 409 });
      clockMs += 2000;
      const stored: StoredFile = {
        id,
        name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(clockMs).toISOString(),
        body: media,
      };
      files.set(id, stored);
      return Response.json({ id: stored.id, modifiedTime: stored.modifiedTime });
    }
    if (url.pathname === "/drive/v3/files" && url.searchParams.get("spaces") === "appDataFolder") {
      return Response.json({
        incompleteSearch: false,
        files: Array.from(files.values()).map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      });
    }
    const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (m) {
      const f = files.get(decodeURIComponent(m[1]));
      if (!f) return Response.json({ error: { code: 404 } }, { status: 404 });
      if (url.searchParams.get("alt") === "media") return new Response(f.body, { status: 200 });
      return Response.json({ id: f.id, name: f.name, modifiedTime: f.modifiedTime });
    }
    return Response.json({ error: { code: 404 } }, { status: 404 });
  });

  return { files };
}

async function pushSeed(state: StoredAppState, passphrase?: string) {
  markLocalDataUpdatedAt("2026-12-14T10:00:00.000Z", { markDriveDirty: true });
  const res = await runDriveAutoPush(state, "ya29.r1", { passphrase });
  expect(res.pushed).toBe(true);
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

describe("KR-DRIVE-02-R1 — Önceki sürüme dönüşten sonra yeniden yedekleme", () => {
  async function runRollbackReuploadScenario(mode: "standart" | "şifreli", flow: "otomatik" | "elle") {
    const drive = createDriveSim();
    const passphrase = mode === "şifreli" ? PASS : undefined;
    writeDriveAutoSyncEnabled(true);
    if (passphrase) unlockDriveSessionPassphrase(passphrase);

    // F0 = 40.50 -> F1 = 41.00
    await pushSeed(makeState("40.50"), passphrase);
    const f0Id = readDriveSyncMeta().lastKnownRemoteFileId!;
    await pushSeed(makeState("41.00"), passphrase);
    const f1Id = readDriveSyncMeta().lastKnownRemoteFileId!;
    expect(drive.files.size).toBe(2);

    let currentState = makeState("41.00");
    const onRestore = vi.fn((next: Partial<StoredAppState>) => {
      currentState = { ...currentState, ...next };
      return true;
    });

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    try {
      act(() => {
        root.render(
          createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, {
            state: currentState,
            onRestoreState: onRestore,
          })),
        );
      });

      // Gercek gecmis paneli acilir (pull check sonucu previousVersions yuklenir)
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="drive-previous-versions-panel"]')).not.toBeNull();
      }, { timeout: 3000 });

      const prevBtn = host.querySelector<HTMLButtonElement>('[data-testid="drive-previous-version-btn-0"]')!;
      // 1) F0 onizle -> iptal et -> F1 korunmali
      await act(async () => { prevBtn.click(); });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="backup-restore-preview"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-cancel-btn"]')!.click();
      });
      expect(onRestore).not.toHaveBeenCalled();
      expect(currentState.usdTryRate).toBe("41.00");

      // 2) useSubmitGuard(450) sonrasi tekrar ac -> onayla -> yerel 40.50 olur, rozet yesil olmaz
      await act(async () => { await new Promise((r) => setTimeout(r, 480)); });
      await act(async () => { prevBtn.click(); });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="backup-restore-confirm-btn"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
      });
      expect(currentState.usdTryRate).toBe("40.50");
      const metaAfterRollback = readDriveSyncMeta();
      expect(metaAfterRollback.dirtyAt).not.toBeNull();
      expect(resolveSyncBadgePresentation({
        ...metaAfterRollback,
        autoSyncEnabled: true,
        isAutoSyncing: false,
        lastSuccessAt: metaAfterRollback.lastAutoSyncAt,
      }).tone).not.toBe("positive");
    } finally {
      act(() => { root.unmount(); });
      host.remove();
    }

    // 3) 42.00 gir -> elle veya otomatik yedekle
    const state42 = makeState("42.00");
    markLocalDataUpdatedAt("2026-12-14T10:10:00.000Z", { markDriveDirty: true });
    if (flow === "otomatik") {
      const pushRes = await runDriveAutoPush(state42, "ya29.r1", { passphrase });
      expect(pushRes.pushed).toBe(true);
    } else {
      const startMeta = readDriveSyncMeta();
      const prepared = await prepareManualDriveBackupUpload({ accessToken: "ya29.r1", state: state42, passphrase });
      const uploaded = await uploadBackupToDrive("ya29.r1", prepared.pkg, {
        writeGate: { startedEpoch: startMeta.syncSessionEpoch ?? 0, intent: passphrase ? "manual_encrypted" : "manual_standard" },
        expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime,
        pregeneratedFileId: prepared.pregeneratedFileId,
        parentFileId: prepared.parentFileId,
        parentChecksumSha256: prepared.parentChecksumSha256,
        fileName: prepared.fileName,
      });
      syncDriveE2eeMetaAfterUpload(prepared.pkg);
      const cs = "checksumSha256" in prepared.pkg ? prepared.pkg.checksumSha256 : prepared.pkg.integritySha256;
      applyManualDriveSyncComplete(uploaded.modifiedTime, {
        clearDirty: true, remoteFileId: uploaded.id, checksumSha256: cs,
        startedEpoch: startMeta.syncSessionEpoch, startedChangeSeq: startMeta.pendingChangeSeq,
      }, vi.fn());
    }

    expect(drive.files.size).toBe(3);
    window.localStorage.clear();
    clearDriveSyncTracking();
    const cleanRead = await downloadBackupFromDrive("ya29.r1", { passphrase });
    expect(cleanRead.payload.usdTryRate).toBe("42.00");
    expect((await downloadBackupFromDrive("ya29.r1", { passphrase, fileId: f0Id })).payload.usdTryRate).toBe("40.50");
    expect((await downloadBackupFromDrive("ya29.r1", { passphrase, fileId: f1Id })).payload.usdTryRate).toBe("41.00");
  }

  it.each([
    { mode: "standart" as const, flow: "otomatik" as const },
    { mode: "standart" as const, flow: "elle" as const },
  ])("$mode × $flow: gerçek geçmiş panelinden F0 iptal/onay sonrası 42,00 yedeklenir, temiz istemci 42,00 okur, F0 ve F1 korunur", async ({ mode, flow }) => {
    await runRollbackReuploadScenario(mode, flow);
  });

  // Her şifreli senaryo 8 gerçek Argon2id (3 encrypt + 5 decrypt) + 480ms bekleme çalıştırır
  // (yerel tekil ölçüm ~3.45–3.48s; paralel CI worker yükünde 5000ms sınırını aşar).
  it.each([
    { mode: "şifreli" as const, flow: "otomatik" as const },
    { mode: "şifreli" as const, flow: "elle" as const },
  ])("$mode × $flow: gerçek geçmiş panelinden F0 iptal/onay sonrası 42,00 yedeklenir, temiz istemci 42,00 okur, F0 ve F1 korunur", async ({ mode, flow }) => {
    await runRollbackReuploadScenario(mode, flow);
  }, 15_000);

  it("geri alma sonrasi yeni degisiklik olmadan otomatik gonderim 40,50'yi F2 olarak yazar; onizleme sirasinda baska cihaz F2 yazarsa eski onay reddedilir", async () => {
    const drive = createDriveSim();
    writeDriveAutoSyncEnabled(true);
    await pushSeed(makeState("40.50"));
    const f0Id = readDriveSyncMeta().lastKnownRemoteFileId!;
    await pushSeed(makeState("41.00"));
    const f1Meta = readDriveSyncMeta();

    // 1) Geri alma sonrasi ek degisiklik yapmadan otomatik gonderim
    const previewOutcome = await resolveDriveRestoreOutcome("ya29.r1", makeState("41.00"), undefined, {
      fileId: f0Id,
      isHistoricalRollback: true,
    });
    expect(previewOutcome.kind).toBe("preview");
    if (previewOutcome.kind === "preview") {
      expect(previewOutcome.preview.writeBaseline?.fileId).toBe(f1Meta.lastKnownRemoteFileId);
      expect(previewOutcome.preview.writeBaseline?.modifiedTime).toBe(f1Meta.lastKnownRemoteModifiedAt);
      expect(previewOutcome.preview.writeBaseline?.checksum).toBe(f1Meta.lastSyncedRemoteChecksum);
      applyManualDriveSyncComplete(previewOutcome.preview.envelope.exportedAt, {
        clearDirty: true,
        isRestore: true,
        isHistoricalRollback: true,
        remoteFileId: previewOutcome.preview.writeBaseline?.fileId,
        remoteModifiedTime: previewOutcome.preview.writeBaseline?.modifiedTime,
        checksumSha256: previewOutcome.preview.writeBaseline?.checksum,
      }, vi.fn());
    }
    const autoAfterRollback = await runDriveAutoPush(makeState("40.50"), "ya29.r1");
    expect(autoAfterRollback.pushed).toBe(true);
    expect(drive.files.size).toBe(3);
    expect((await downloadBackupFromDrive("ya29.r1")).payload.usdTryRate).toBe("40.50");

    // 2) Onizleme sirasinda baska cihaz yeni surum yazarsa eski tabanla yazim engellenir
    const headBeforeOtherDevice = readDriveSyncMeta();
    const otherPrep = await prepareManualDriveBackupUpload({ accessToken: "ya29.other", state: makeState("43.00") });
    await uploadBackupToDrive("ya29.other", otherPrep.pkg, {
      writeGate: { startedEpoch: readDriveSyncMeta().syncSessionEpoch ?? 0, intent: "manual_standard" },
      pregeneratedFileId: otherPrep.pregeneratedFileId,
      parentFileId: otherPrep.parentFileId,
      parentChecksumSha256: otherPrep.parentChecksumSha256,
      fileName: otherPrep.fileName,
    });
    updateDriveSyncMeta({
      lastKnownRemoteFileId: headBeforeOtherDevice.lastKnownRemoteFileId,
      lastKnownRemoteModifiedAt: headBeforeOtherDevice.lastKnownRemoteModifiedAt,
      lastSyncedRemoteChecksum: headBeforeOtherDevice.lastSyncedRemoteChecksum,
    });
    const blocked = await runDriveAutoPush(makeState("40.50"), "ya29.r1");
    expect(blocked.pushed).toBe(false);
    expect((await inspectRemoteDriveBackupState("ya29.r1")).kind).toBe("standard_plain");
    expect((await downloadBackupFromDrive("ya29.r1")).payload.usdTryRate).toBe("43.00");
  });

  it("sifreli gecmiste eski Standart F0'a donuste e2ee korumasi surer ve duz metin yazim engellenir", async () => {
    createDriveSim();
    writeDriveAutoSyncEnabled(true);
    // F0 Standart, F1 manuel gecisle Sifreli v1
    await pushSeed(makeState("40.50"));
    const f0Id = readDriveSyncMeta().lastKnownRemoteFileId!;
    const f1Prep = await prepareManualDriveBackupUpload({
      accessToken: "ya29.r1",
      state: makeState("41.00"),
      passphrase: PASS,
    });
    const f1Meta = await uploadBackupToDrive("ya29.r1", f1Prep.pkg, {
      writeGate: { startedEpoch: readDriveSyncMeta().syncSessionEpoch ?? 0, intent: "manual_encrypted" },
      pregeneratedFileId: f1Prep.pregeneratedFileId,
      parentFileId: f1Prep.parentFileId,
      parentChecksumSha256: f1Prep.parentChecksumSha256,
      fileName: f1Prep.fileName,
    });
    syncDriveE2eeMetaAfterUpload(f1Prep.pkg);
    const f1Cs = "checksumSha256" in f1Prep.pkg ? f1Prep.pkg.checksumSha256 : f1Prep.pkg.integritySha256;
    applyManualDriveSyncComplete(f1Meta.modifiedTime, {
      clearDirty: true, remoteFileId: f1Meta.id, checksumSha256: f1Cs,
    }, vi.fn());

    // F0 (Standart) geri alma onizlemesi: writeBaseline.hasEncryptedHistory=true
    const previewOutcome = await resolveDriveRestoreOutcome("ya29.r1", makeState("41.00"), undefined, {
      fileId: f0Id,
      isHistoricalRollback: true,
    });
    expect(previewOutcome.kind).toBe("preview");
    if (previewOutcome.kind === "preview") {
      expect(previewOutcome.preview.writeBaseline?.hasEncryptedHistory).toBe(true);
      applyManualDriveSyncComplete(previewOutcome.preview.envelope.exportedAt, {
        clearDirty: true,
        isRestore: true,
        isHistoricalRollback: true,
        preserveEncryptedMode: true,
        remoteFileId: previewOutcome.preview.writeBaseline?.fileId,
        remoteModifiedTime: previewOutcome.preview.writeBaseline?.modifiedTime,
        checksumSha256: previewOutcome.preview.writeBaseline?.checksum,
      }, vi.fn());
    }
    expect(readDriveSyncMeta().e2eeEnabled).toBe(true);
    const plainPush = await runDriveAutoPush(makeState("40.50"), "ya29.r1");
    expect(plainPush.pushed).toBe(false);
    expect(plainPush.pausedReason).toBe("e2ee_passphrase_required");
  });
});
