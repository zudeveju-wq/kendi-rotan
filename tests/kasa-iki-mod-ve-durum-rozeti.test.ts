// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  performDriveSwitchAccount,
  prepareManualDriveBackupUpload,
  resolveDriveRestoreOutcome,
} from "@/components/backup/driveBackupFlowHelpers";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import {
  DashboardSyncBadge,
  resolveSyncBadgePresentation,
} from "@/components/dashboard/DashboardSyncBadge";
import { DriveSyncAttentionBar } from "@/components/dashboard/DriveSyncAttentionBar";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createVaultV2, type Argon2idParams } from "@/core/crypto";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { resolveDriveWriteMode } from "@/lib/backup/driveBackupModePolicy";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import {
  clearGoogleDriveToken,
  inspectRemoteDriveBackupState,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountEl(el: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => { root.render(el); });
  return host;
}

function makeRealState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "77777777-7777-4777-8777-777777777777",
    usdTryRate: "39.50",
    holdings: [
      {
        id: "h-modb-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "80",
        marketValueTry: "28000.00",
        costTry: "21000.00",
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    ],
    cashflows: [],
    ...overrides,
  };
}

function makeEmptyState(): StoredAppState {
  return { ...createDefaultState(), holdings: [], cashflows: [], quickEntries: [] };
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
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => { entry.root.unmount(); });
    entry.host.remove();
  }
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("B Secenegi — Standart (Varsayilan) ve Gelismis Gizlilik Ortak Mod Politikasi", () => {
  it("yeni/mevcut Standart kullanici bos veya ayni hesap Standart hedefine parolasiz manuel/otomatik yedekler; bos cihaz uzak yedegi ezmez", async () => {
    const state = makeRealState();
    let storedJson: string | null = null;
    let uploadCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/drive/v3/files/generateIds")) {
        return new Response(JSON.stringify({ ids: ["std_file_1"] }), { status: 200 });
      }
      if (url.includes("/upload/drive/v3/files") && (init?.method === "POST" || init?.method === "PATCH")) {
        uploadCount += 1;
        const body = String(init.body ?? "");
        const jsonMatch = body.includes('"format":"kendi-rotan/backup/v2"')
          ? body.slice(body.indexOf('{"schemaVersion"'), body.lastIndexOf("}") + 1)
          : body;
        storedJson = jsonMatch;
        return new Response(JSON.stringify({ id: "std_file_1", modifiedTime: "2026-12-13T14:00:00.000Z" }), {
          status: 200,
        });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(
          JSON.stringify({
            files: storedJson ? [{ id: "std_file_1", modifiedTime: "2026-12-13T14:00:00.000Z" }] : [],
          }),
          { status: 200 },
        );
      }
      if (url.includes("alt=media") && storedJson) {
        return new Response(storedJson, { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    // 1. Yeni Standart kullanici: bos hedefte parolasiz manuel yedekleme basarili (POST)
    const prepared = await prepareManualDriveBackupUpload({ accessToken: "ya29.std", state });
    expect(prepared.mode).toBe("standard_plain");
    await uploadBackupToDrive("ya29.std", prepared.pkg, {
      writeGate: { startedEpoch: 0, intent: "manual_standard" },
      expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime,
    });
    expect(uploadCount).toBe(1);

    // 2. Mevcut tek dosya uzerine atomik olmayan guncelleme durdurulur; mevcut yedek korunur
    writeDriveAutoSyncEnabled(true);
    const overwriteBlocked = await runDriveAutoPush(makeRealState({ usdTryRate: "40.10" }), "ya29.std");
    expect(overwriteBlocked.pushed).toBe(false);
    expect(uploadCount).toBe(1);

    // 2b. Gercekten bos hedefte otomatik Standart yedekleme de parolasiz calisir (POST)
    storedJson = null;
    const autoRes = await runDriveAutoPush(makeRealState({ usdTryRate: "40.10" }), "ya29.std");
    expect(autoRes.pushed).toBe(true);
    expect(uploadCount).toBe(2);
    expect(readDriveSyncMeta().e2eeEnabled).toBe(false);

    // 3. Bos cihaz uzak yedegi asla ezmez ve geri yuklemede kayitlari dogrudan alir
    const emptyPush = await runDriveAutoPush(makeEmptyState(), "ya29.std");
    expect(emptyPush.pushed).toBe(false);
    expect(uploadCount).toBe(2);

    const emptyRestore = await resolveDriveRestoreOutcome("ya29.std", makeEmptyState());
    expect(emptyRestore.kind).toBe("immediate");
    if (emptyRestore.kind === "immediate") {
      expect(emptyRestore.envelope.payload.usdTryRate).toBe("40.10");
    }

    // 4. Yerelde veri varsa sessizce degistirmez -> preview doner
    const filledRestore = await resolveDriveRestoreOutcome("ya29.std", makeRealState({ usdTryRate: "41.00" }));
    expect(filledRestore.kind).toBe("preview");
  });

  it("uzakta sifreli v1, v2 veya bozuk yedek varken ya da ag/401/403 hatasinda Standart yuklemeye ASLA dusmez", async () => {
    const state = makeRealState();
    const encryptedRemote = await createEncryptedDriveBackup(makePayload(), "MevcutSifreli10!", { kdfParams: FAST_KDF });
    const v2Remote = await createVaultV2({ payload: makePayload(), passphrase: "V2Parola2026!", kdfParams: FAST_KDF });

    let remoteBody = JSON.stringify(encryptedRemote);
    let remoteStatus = 200;
    let uploadAttempts = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/drive/v3/files/generateIds")) {
        return new Response(JSON.stringify({ ids: ["std_file_1"] }), { status: 200 });
      }
      if (url.includes("/upload/drive/v3/files") && (init?.method === "POST" || init?.method === "PATCH")) {
        uploadAttempts += 1;
        return new Response(JSON.stringify({ id: "bad", modifiedTime: "2026-12-13T15:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        if (remoteStatus !== 200) return new Response("err", { status: remoteStatus });
        return new Response(
          JSON.stringify({ files: [{ id: "file_guard_1", modifiedTime: "2026-12-13T13:00:00.000Z" }] }),
          { status: 200 },
        );
      }
      if (url.includes("alt=media")) {
        if (remoteStatus !== 200) return new Response("err", { status: remoteStatus });
        return new Response(remoteBody, { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    // A: Yerel ayar silinmis olsa bile uzaktaki sifreli v1 yedege parolasiz manuel/oto yazim SIFIR
    writeDriveAutoSyncEnabled(true);
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toMatchObject({
      code: "PASSPHRASE_REQUIRED",
    });
    expect(readDriveSyncMeta().e2eeSyncPaused).toBe(true);

    updateDriveSyncMeta({ e2eeEnabled: false, e2eeSyncPaused: false });
    const autoEnc = await runDriveAutoPush(state, "ya29.tok");
    expect(autoEnc).toEqual({ pushed: false, savedAt: null, pausedReason: "e2ee_passphrase_required" });
    expect(uploadAttempts).toBe(0);

    // B: Uzakta v2 veya bozuk JSON varken yazim SIFIR
    updateDriveSyncMeta({ e2eeEnabled: false, e2eeSyncPaused: false });
    remoteBody = JSON.stringify(v2Remote.envelope);
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toMatchObject({
      code: "UNSUPPORTED_VERSION",
    });
    remoteBody = "{bozuk-json";
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state })).rejects.toMatchObject({
      code: "INVALID_STRUCTURE",
    });

    // C: Yetki kaybi (401) veya kota/erisim hatasi (403) ASLA bos hedef sayilmaz
    remoteStatus = 401;
    await expect(inspectRemoteDriveBackupState("ya29.tok")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    remoteStatus = 403;
    await expect(inspectRemoteDriveBackupState("ya29.tok")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(uploadAttempts).toBe(0);
  });

  it("hesap degisimi sirasinda bekleyen otomatik yazma, mod celiskisi ve eszamanli uzak degisiklik engellenir", async () => {
    const state = makeRealState();
    writeDriveAutoSyncEnabled(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

    // Hesap degisimi baslatildiginda accountSwitchInProgress=true olur -> oto-yazma SIFIR ag istegiyle durur
    (globalThis as unknown as { google?: unknown }).google = {
      accounts: { oauth2: { initCodeClient: () => ({ requestCode: () => {} }) } },
    };
    void performDriveSwitchAccount(false);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
    const switchPush = await runDriveAutoPush(state, "ya29.old");
    expect(switchPush).toEqual({ pushed: false, savedAt: null, pausedReason: "account_uncertain" });
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining("/upload/drive/v3/files"), expect.anything());

    // Ortak mod politikasi: baska cihazdan bilinmeyen Standart yedek ve eszamanli checksum farki engellenir
    const otherDeviceDecision = resolveDriveWriteMode({
      remoteState: {
        kind: "standard_plain",
        metadata: { id: "f1", modifiedTime: "2026-12-13T14:00:00.000Z" },
        deviceId: "99999999-9999-4999-8999-999999999999",
        exportedAt: "2026-12-13T14:00:00.000Z",
        checksumSha256: "a".repeat(64),
      },
      localMeta: { lastKnownRemoteModifiedAt: null, lastSyncedRemoteChecksum: null },
      localDeviceId: state.deviceId,
      hasLocalData: true,
      explicitManual: false,
    });
    expect(otherDeviceDecision).toMatchObject({ action: "block", reason: "remote_unverified_account_or_conflict" });

    // Yazma aninda uzak modifiedTime degistiyse uploadBackupToDrive PATCH atmadan durur
    const plainEnv = await createBackupEnvelope(state);
    let patchCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/upload/drive/v3/files")) {
        patchCalls += 1;
        return new Response(JSON.stringify({ id: "file_conflict_1", modifiedTime: "2026-12-13T16:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(
          JSON.stringify({ files: [{ id: "file_conflict_1", modifiedTime: "2026-12-13T15:30:00.000Z" }] }),
          { status: 200 },
        );
      }
      return new Response(serializeBackupEnvelope(plainEnv), { status: 200 });
    });
    await expect(
      uploadBackupToDrive("ya29.tok", plainEnv, { writeGate: { startedEpoch: 0, intent: "manual_standard" }, expectedRemoteModifiedTime: "2026-12-13T14:00:00.000Z" }),
    ).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH" });
    expect(patchCalls).toBe(0);
  });
});

describe("B Secenegi — Ana Durum Gostergesi ve Kapali Ayarlar Disi Erişilebilir Uyari", () => {
  it("DashboardSyncBadge yukleniyor/bekliyor/kilitli/hatali/bagli-bos durumlarda yesil gostermez; guncel yedekte son zamani gosterir", () => {
    expect(
      resolveSyncBadgePresentation({ autoSyncEnabled: false, isAutoSyncing: false, dirtyAt: null }).tone,
    ).toBe("neutral");
    expect(
      resolveSyncBadgePresentation({ autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, lastSuccessAt: null }),
    ).toMatchObject({ tone: "neutral", stateKey: "connected_empty", desktopLabel: "Bağlı · Yedek yok" });
    expect(
      resolveSyncBadgePresentation({ autoSyncEnabled: true, isAutoSyncing: true, dirtyAt: null }),
    ).toMatchObject({ tone: "warning", stateKey: "syncing", mobileLabel: "Yükleniyor" });
    expect(
      resolveSyncBadgePresentation({ autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: "2026-12-13T12:00:00.000Z" }),
    ).toMatchObject({ tone: "warning", stateKey: "pending", mobileLabel: "Bekliyor" });
    expect(
      resolveSyncBadgePresentation({ autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, e2eeSyncPaused: true }),
    ).toMatchObject({ tone: "warning", stateKey: "locked", mobileLabel: "Kilitli" });
    expect(
      resolveSyncBadgePresentation({ autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, lastSyncErrorAt: "2026-12-13T12:05:00.000Z" }),
    ).toMatchObject({ tone: "negative", stateKey: "failed", mobileLabel: "Hata" });

    const synced = resolveSyncBadgePresentation({
      autoSyncEnabled: true,
      isAutoSyncing: false,
      dirtyAt: null,
      lastSuccessAt: "2026-12-13T16:25:00.000Z",
    });
    expect(synced.tone).toBe("positive");
    expect(synced.stateKey).toBe("synced");
    expect(synced.desktopLabel).toMatch(/^Yedekli · \d{2}:\d{2}$/);
  });

  it("DriveSyncAttentionBar kilitli/hatali durumda kapali ayarlar disinda acik metin ve eylem dugmesi sunar", () => {
    const onOpen = vi.fn();
    const host = mountEl(
      createElement("div", null,
        createElement(DashboardSyncBadge, {
          autoSyncEnabled: true,
          isAutoSyncing: false,
          e2eeSyncPaused: true,
          dirtyAt: "2026-12-13T12:00:00.000Z",
          onClick: onOpen,
        }),
        createElement(DriveSyncAttentionBar, {
          autoSyncEnabled: true,
          isAutoSyncing: false,
          syncMeta: {
            dirtyAt: "2026-12-13T12:00:00.000Z",
            localUpdatedAt: null,
            lastAutoSyncAt: null,
            lastKnownRemoteModifiedAt: null,
            sessionNeedsRefresh: false,
            e2eeEnabled: true,
            e2eeSyncPaused: true,
          },
          onOpenBackupSettings: onOpen,
        }),
      ),
    );

    const badge = host.querySelector('[data-testid="header-backup-status-button"]');
    expect(badge?.getAttribute("data-sync-state")).toBe("locked");
    expect(badge?.querySelector(".kr-status-dot")?.getAttribute("data-tone")).toBe("warning");
    expect(badge?.querySelector('[data-sync-indicator="lock"]')).toBeTruthy();
    expect(badge?.textContent).toContain("Yedek kilitli");

    const bar = host.querySelector('[data-testid="drive-sync-attention-bar"]');
    expect(bar?.textContent).toContain("Şifreli yedekleme parola bekliyor");
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-testid="drive-sync-attention-action-btn"]')!.click();
    });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
