// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebtRecord, DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { DrivePassphraseSection } from "@/components/backup/DrivePassphraseSection";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking, DRIVE_SYNC_META_STORAGE_KEY, markLocalDataUpdatedAt,
  readDriveSyncMeta, resetDriveAccountSessionMeta, updateDriveSyncMeta, writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { buildConflictCopyPreview, saveDriveConflictCopy } from "@/components/backup/driveConflictCopy";
import { executeConflictUseDevice } from "@/components/backup/driveContinueExecution";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { confirmPendingRestoreAction } from "@/components/backup/driveManualBackupActions";
import { executeDrivePassphraseUnlock } from "@/components/backup/drivePassphraseUnlock";
import { isDriveSessionUnlocked, lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { getDriveStartupGateSnapshot, resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createFileBackupActions } from "@/components/backup/useFileBackupActions";
import { createDefaultState, getTodayIsoDate, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import * as backupEnvelopeMod from "@/lib/backup/backupEnvelope";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const FAST_KDF = { memoryKiB: 16384, iterations: 2, parallelism: 1, hashLength: 32 } as const;
type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeState(symbol: string, costTry: string, withDueDebt = false): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "88888888-8888-4888-8888-888888888888",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
    debts: withDueDebt ? [createDebtRecord({
      id: "debt-ek2-1", title: "Taksit EK2", kind: "installment", currency: "TRY",
      remainingAmount: "12000", totalInstallments: 12, monthlyPayment: "1000",
      dueDay: 1, autoPayEnabled: true, autoPostToCashflow: false, firstDueDate: `${getTodayIsoDate().slice(0, 7)}-01`,
    })] : [],
  };
}

async function makePlainFile(
  fileId: string, state: StoredAppState, modifiedTime: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const env = await createBackupEnvelope(state, {
    now: new Date(modifiedTime),
    driveChain: { fileId, parentFileId: parent?.id ?? null, parentChecksumSha256: parent?.checksum ?? null },
  });
  return {
    file: { id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`, modifiedTime, body: serializeBackupEnvelope(env) },
    checksum: env.checksumSha256,
  };
}

async function makeEncryptedFile(
  fileId: string, state: StoredAppState, modifiedTime: string, passphrase: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const pkg = await createEncryptedDriveBackup(state, passphrase, {
    now: new Date(modifiedTime), kdfParams: FAST_KDF,
    driveChain: { fileId, parentFileId: parent?.id ?? null, parentChecksumSha256: parent?.checksum ?? null },
  });
  return {
    file: { id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`, modifiedTime, body: JSON.stringify(pkg) },
    checksum: pkg.integritySha256,
  };
}

function installMockDrive(
  getFiles: () => FakeFile[],
  onPost?: () => void,
  onMediaRead?: (fileId: string) => void,
) {
  let genIdx = 0;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === "/api/auth/drive/refresh") {
      return new Response(JSON.stringify({ accessToken: "tok-ek2", expiresIn: 3600 }), { status: 200 });
    }
    if (url.includes("generateIds")) {
      genIdx += 1;
      return new Response(JSON.stringify({ ids: [`file_gen_ek2_${genIdx}`] }), { status: 200 });
    }
    if (url.includes("spaces=appDataFolder")) {
      return new Response(JSON.stringify({
        files: getFiles().map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      }), { status: 200 });
    }
    if (url.includes("alt=media")) {
      const m = getFiles().find((f) => url.includes(encodeURIComponent(f.id)));
      if (m) onMediaRead?.(m.id);
      return new Response(m?.body ?? "", { status: m ? 200 : 404 });
    }
    if (init?.method === "POST" && url.includes("uploadType=multipart")) {
      onPost?.();
      return new Response(JSON.stringify({ id: "file_unexpected", modifiedTime: "2026-12-22T13:00:00.000Z" }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });
}

describe("KR-DRIVE-DEVAM-01-EK2 · Dar düzeltme testleri (Madde 1–4)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    lockDriveSessionPassphrase();
    document.body.innerHTML = "";
  });

  it("Madde 1: Kilidi aç yalnız gerçek şifreli yedeği açar; düğme gizlenir; hesap değişimi iptal eder", async () => {
    const plain = await makePlainFile("file_ek2_plain", makeState("THYAO", "3000"), "2026-12-22T10:00:00.000Z");
    const corrupt: FakeFile = {
      id: "file_ek2_bad", name: "kendi-rotan-yedek-v-file_ek2_bad.json",
      modifiedTime: "2026-12-22T10:00:00.000Z", body: "{bozuk-json",
    };
    let activeFiles: FakeFile[] = [plain.file];
    const mediaHook: { fn?: (id: string) => void } = {};
    installMockDrive(() => activeFiles, undefined, (id) => mediaHook.fn?.(id));

    // 1a: düz, boş, bozuk -> oturum açılmaz ve e2eeEnabled false kalır
    for (const files of [[plain.file], [], [corrupt]]) {
      activeFiles = files;
      const res = await executeDrivePassphraseUnlock({ passphrase: "DenemeParola123!", isCancelled: () => false });
      expect(res.ok).toBe(false);
      expect(isDriveSessionUnlocked()).toBe(false);
      expect(readDriveSyncMeta().e2eeEnabled).toBe(false);
    }

    // 1b: düğme e2eeEnabled ve e2eeSyncPaused kapalıyken görünmez
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => {
      root.render(createElement(DrivePassphraseSection, {
        drivePassphrase: "DenemeParola123!", onChangePassphrase: () => {},
        passphraseOpen: true, onTogglePassphraseOpen: () => {},
        e2eeEnabled: false, e2eeSyncPaused: false, sessionUnlocked: false,
        onLockSession: () => {}, onUnlockSession: () => {},
      }));
    });
    expect(host.querySelector('[data-testid="drive-e2ee-unlock-btn"]')).toBeNull();
    act(() => root.unmount());

    // 1c: doğrulama beklerken hesap değişir -> gerçekten tetiklenir ve cancelled: true döner
    const pass = "CokGucluParola99!";
    const enc = await makeEncryptedFile("file_ek2_enc", makeState("ASELS", "5000"), "2026-12-22T12:00:00.000Z", pass);
    activeFiles = [enc.file];
    let switched = false;
    mediaHook.fn = () => {
      if (switched) return;
      switched = true;
      resetDriveAccountSessionMeta();
    };
    const resSwitch = await executeDrivePassphraseUnlock({ passphrase: pass, isCancelled: () => false });
    expect(switched).toBe(true);
    expect(resSwitch).toEqual({ ok: false, cancelled: true });
    expect(isDriveSessionUnlocked()).toBe(false);
  });

  it("Madde 2: Dosya ve cihaz kopyası önizlemesi açıkken kayıt eklenirse onay kaydı ezmez; yalnız kur değişimi engellemez", async () => {
    const base = makeState("THYAO", "3000");
    const incoming = makeState("ASELS", "5000");
    const edited = makeState("GARAN", "9000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(base));

    const fileEnv = await createBackupEnvelope(incoming, { now: new Date("2026-12-22T12:00:00.000Z") });
    const file = new File([serializeBackupEnvelope(fileEnv)], "yedek.json", { type: "application/json" });
    let pending: Parameters<typeof confirmPendingRestoreAction>[0] | null = null;
    const actions = createFileBackupActions({
      stateRef: { current: base }, runFileGuarded: (task) => task(),
      setBusyAction: () => {}, setErrorMsg: () => {}, setLastFailedIntent: () => {},
      setPendingRestore: (p) => { pending = p; }, showToast: () => {},
    });
    actions.handleFileSelected(file);
    await vi.waitFor(() => { expect(pending).not.toBeNull(); });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(edited));
    markLocalDataUpdatedAt();
    const confirmWith = (preview: Parameters<typeof confirmPendingRestoreAction>[0], spy: ReturnType<typeof vi.fn>) => confirmPendingRestoreAction(preview, {
      onRestoreRef: { current: spy },
      autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as unknown as DriveAutoSyncController },
      setPendingRestore: () => {}, setErrorMsg: () => {}, setLastDriveBackupAt: () => {}, showToast: () => {}, updateLocalMeta: () => {},
    });
    const onRestoreA = vi.fn(() => true);
    confirmWith(pending!, onRestoreA);
    expect(onRestoreA).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("GARAN");

    // 2b: Cihaz kopyası önizlemesi -> araya kayıt eklenir -> onayla -> yeni kayıt durur
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(base));
    saveDriveConflictCopy(incoming);
    const copyPreview = await buildConflictCopyPreview(base);
    expect(copyPreview).not.toBeNull();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(edited));
    markLocalDataUpdatedAt();
    const onRestoreB = vi.fn(() => true);
    confirmWith(copyPreview!, onRestoreB);
    expect(onRestoreB).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("GARAN");

    // 2c: Yalnız kur değişimi cihaz kopyası onayını engellemez
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(base));
    const copyPreviewFx = await buildConflictCopyPreview(base);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...base, usdTryRate: "41.25" }));
    const onRestoreFx = vi.fn(() => true);
    confirmWith(copyPreviewFx!, onRestoreFx);
    expect(onRestoreFx).toHaveBeenCalledTimes(1);
  });

  it("Madde 3: (a) başka sekmede epoch değişince B sorusu kapanır ve 8 sn sonra taksit işlenir; (b) çevrimdışı açılış -> çevrimiçi A ile borç 1 kez işlenir", async () => {
    const state1 = makeState("THYAO", "3000", true);
    const stateLocal = makeState("GARAN", "4000", true);
    const stateRemote = makeState("ASELS", "5000", true);
    const v1 = await makePlainFile("file_ek2_3a", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makePlainFile("file_ek2_3b", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    const driveFiles: FakeFile[] = [v1.file, v2.file];
    installMockDrive(() => driveFiles);

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked,
        onRestoreState: store.restoreState, debounceMs: 60000, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await vi.waitFor(() => {
      expect(ref.current?.sync.pendingContinuePrompt).not.toBeNull();
      expect(getDriveStartupGateSnapshot().phase).toBe("prompt_open");
    });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const nextMeta = { ...readDriveSyncMeta(), syncSessionEpoch: (readDriveSyncMeta().syncSessionEpoch ?? 0) + 1 };
    window.localStorage.setItem(DRIVE_SYNC_META_STORAGE_KEY, JSON.stringify(nextMeta));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: DRIVE_SYNC_META_STORAGE_KEY, newValue: JSON.stringify(nextMeta),
      }));
    });
    expect(ref.current?.sync.pendingContinuePrompt).toBeNull();
    expect(getDriveStartupGateSnapshot().phase).not.toBe("prompt_open");
    act(() => { vi.advanceTimersByTime(8100); });
    expect(ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("Madde 3b: çevrimdışı açılış -> çevrimiçi A ile vadesi gelmiş borç 1 kez işlenir", async () => {
    const stateNoDebt = makeState("THYAO", "3000", false);
    const stateRemote = makeState("ASELS", "5000", true);
    const v1b = await makePlainFile("file_ek2_3c", stateNoDebt, "2026-12-22T10:00:00.000Z");
    const v2b = await makePlainFile("file_ek2_3d", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1b.file.id, checksum: v1b.checksum,
    });
    const fp1b = await computeDriveSyncContentFingerprint(stateNoDebt);
    installMockDrive(() => [v1b.file, v2b.file]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateNoDebt));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1b.file.id, lastKnownRemoteModifiedAt: v1b.file.modifiedTime,
      lastSyncedRemoteChecksum: v1b.checksum, lastSyncedContentFingerprint: fp1b, lastKnownAncestors: [], dirtyAt: null,
    });
    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness3b() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked,
        onRestoreState: store.restoreState, debounceMs: 60000, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }
    const onlineSpy = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const root2: Root = createRoot(host2);
    act(() => { root2.render(createElement(ActionToastProvider, null, createElement(Harness3b))); });
    await vi.waitFor(() => { expect(ref.current?.store.hydrated).toBe(true); });
    expect(ref.current?.store.state.debts).toHaveLength(0);
    onlineSpy.mockRestore();
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await act(async () => { await ref.current?.sync.triggerSmartPullCheck(true); });
    await vi.waitFor(() => {
      expect(ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
      expect(ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    });
    act(() => root2.unmount());
  });

  it("Madde 4: uploadBackupToDrive iç doğrulaması beklerken kayıt veya hesap değişirse 0 POST (D ve otomatik gönderim)", async () => {
    const stateLocal = makeState("GARAN", "4000");
    const stateRemote = makeState("ASELS", "5000");
    const v1 = await makePlainFile("file_ek2_4a", stateLocal, "2026-12-22T10:00:00.000Z");
    const v2 = await makePlainFile("file_ek2_4b", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fpLocal = await computeDriveSyncContentFingerprint(stateLocal);
    let postCount = 0;
    installMockDrive(() => [v1.file, v2.file], () => { postCount += 1; });

    // 4a: D'de uploadBackupToDrive ic dogrulamasi (hazirlik gectikten sonra, beforePostCheck oncesi) beklerken kayit degisir -> 0 POST
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, dirtyAt: "2026-12-22T11:00:00.000Z",
    });
    const metaA = readDriveSyncMeta();
    const origParse = backupEnvelopeMod.parseAndValidateBackupEnvelope;
    const interceptUploadVerify = (onHit: () => void) => {
      let hit = false;
      vi.spyOn(backupEnvelopeMod, "parseAndValidateBackupEnvelope").mockImplementation(async (raw) => {
        const env = await origParse(raw);
        if (!hit && typeof raw === "string" && raw.includes('"parentFileId":"file_ek2_4b"')) {
          hit = true;
          onHit();
        }
        return env;
      });
      return () => hit;
    };
    const makePrompt = (meta: ReturnType<typeof readDriveSyncMeta>) => ({
      remoteFileId: v2.file.id, remoteModifiedTime: v2.file.modifiedTime,
      remoteChecksum: v2.checksum, remoteExportedAt: v2.file.modifiedTime,
      remoteMode: "standard_plain" as const, remoteHasEncryptedHistory: false,
      remoteAncestors: [{ id: v1.file.id, checksum: v1.checksum }],
      localUpdatedAt: meta.localUpdatedAt, capturedEpoch: meta.syncSessionEpoch ?? 0,
      capturedChangeSeq: meta.pendingChangeSeq ?? 0, capturedAdoptionSeq: 0,
      capturedExpectedRaw: window.localStorage.getItem(STORAGE_KEY),
      capturedContentFingerprint: fpLocal,
    });
    const hitA = interceptUploadVerify(() => markLocalDataUpdatedAt());
    const res4a = await executeConflictUseDevice({ prompt: makePrompt(metaA), stateRef: { current: stateLocal } });
    expect(hitA()).toBe(true);
    expect(postCount).toBe(0);
    expect(res4a.status).toBe("stale_refresh");

    // 4b: D'de ayni noktada (uploadBackupToDrive ic dogrulamasinda) hesap degisir -> 0 POST, stale_refresh
    const hitB = interceptUploadVerify(() => resetDriveAccountSessionMeta());
    const res4b = await executeConflictUseDevice({ prompt: makePrompt(readDriveSyncMeta()), stateRef: { current: stateLocal } });
    expect(hitB()).toBe(true);
    expect(postCount).toBe(0);
    expect(res4b.status).toBe("stale_refresh");

    // 4c: runDriveAutoPush ic dogrulamada hesap degisir -> 0 POST ve yeni hesabin metasinda dirtyAt/hata yok
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v2.file.id, lastKnownRemoteModifiedAt: v2.file.modifiedTime,
      lastSyncedRemoteChecksum: v2.checksum, dirtyAt: "2026-12-22T12:30:00.000Z",
    });
    const hitAuto = interceptUploadVerify(() => resetDriveAccountSessionMeta());
    const resAuto = await runDriveAutoPush(stateLocal, "tok-ek2");
    expect(hitAuto()).toBe(true);
    expect(postCount).toBe(0);
    expect(resAuto.pushed).toBe(false);
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    expect(readDriveSyncMeta().lastSyncErrorAt).toBeNull();
  });
});
