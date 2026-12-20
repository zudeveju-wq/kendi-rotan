// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDriveSyncTracking, clearDriveWriteBrake, readDriveSyncMeta, writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  runManualDriveBackupWithToken, runManualDriveRestoreWithToken,
} from "@/components/backup/driveManualBackupActions";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import {
  EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE,
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
} from "@/components/dashboard/externalAdoptionSignal";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  loadGoogleIdentityScript: vi.fn(async () => undefined),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  authorizeGoogleDrive: vi.fn(async () => ({ status: "token", accessToken: "mock-token" })),
  generateDriveBackupFileId: vi.fn(async () => "gen-file-id-s9"),
  uploadBackupToDrive: vi.fn(async () => ({ id: "f-up-s9", modifiedTime: "2026-12-19T19:00:00.000Z" })),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  downloadBackupFromDrive: vi.fn(),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function buildRealState(note: string, amount: string, cfId: string): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
    holdings: [], recurringTemplates: [],
    cashflows: [{ id: cfId, flowType: "FIXED_EXPENSE", category: "HOUSING", amount, currency: "TRY", flowDate: "2026-12-05", isRecurring: false, note }],
  };
}

function buildDemoState(): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1, isDemoData: true, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
  };
}

const WAIT_OPTS = { timeout: 2000 };

function simulateTabBUpdate(nextState: StoredAppState): void {
  const raw = JSON.stringify(nextState);
  window.localStorage.setItem(STORAGE_KEY, raw);
  window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: raw }));
}

function readNormalizedStorage(): StoredAppState | null {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw ? parseStoredAppState(raw, createDefaultState()) : null;
}

function normalizeExpectedState(state: StoredAppState): StoredAppState | null {
  return parseStoredAppState(JSON.stringify(state), createDefaultState());
}

describe("KR-FIN-AY-02 · Anında Geri Yükleme ve Elle Drive Yükleme Benimseme Koruması (S5, S9)", () => {
  const roots: Root[] = [];

  function mountHarness(onRestoreOverride?: (next: Partial<StoredAppState>) => boolean | void) {
    let latestStore!: ReturnType<typeof usePortfolioStore>;
    let latestAutoSync!: ReturnType<typeof useDriveAutoSync>;
    let latestBackup!: ReturnType<typeof useDriveAndFileBackup>;

    function Harness() {
      const store = usePortfolioStore();
      const restoreFn = onRestoreOverride ?? store.restoreState;
      const autoSync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked, onRestoreState: restoreFn, active: true,
      });
      const backup = useDriveAndFileBackup(store.state, restoreFn, autoSync, store.storageProtectionLocked);
      latestStore = store; latestAutoSync = autoSync; latestBackup = backup;
      return null;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => { root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness))); });
    return {
      get store() { return latestStore; },
      get autoSync() { return latestAutoSync; },
      get backup() { return latestBackup; },
    };
  }

  beforeEach(() => {
    window.localStorage.clear(); window.sessionStorage.clear();
    clearDriveSyncTracking(); clearDriveWriteBrake(); writeDriveAutoSyncEnabled(false);
    vi.clearAllMocks();
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockReset().mockResolvedValue("mock-token");
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockReset().mockResolvedValue({ kind: "empty" } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockReset();
    vi.mocked(googleDriveBackup.uploadBackupToDrive).mockReset().mockResolvedValue({ id: "f-up-s9", modifiedTime: "2026-12-19T19:00:00.000Z" } as never);
  });

  const cleanups: Array<() => void> = [];
  afterEach(async () => {
    for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) act(() => root.unmount());
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("S5: Anında Drive geri yüklemesi indirme beklerken B gider ekler; onRestore çağrılmaz, depo B kalır", async () => {
    const stateB = buildRealState("Sekme B gerçek", "6200.00", "cf-b-s5");
    const envelope = await createBackupEnvelope(buildRealState("Uzak yedek S5", "300.00", "cf-remote-s5"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildDemoState()));

    let resolveDownload!: (v: typeof envelope) => void;
    const downloadPromise = new Promise<typeof envelope>((res) => { resolveDownload = res; });
    cleanups.push(() => resolveDownload(envelope));
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValueOnce({
      kind: "standard_plain", metadata: { id: "file-s5", modifiedTime: "2026-12-19T18:20:00.000Z" },
      checksumSha256: envelope.checksumSha256, hasEncryptedHistory: false, previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async () => downloadPromise);

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    const metaBefore = readDriveSyncMeta();
    const onRestoreSpy = vi.fn(() => true);
    const showToast = vi.fn();
    const restoreTask = runManualDriveRestoreWithToken("mock-token", {
      stateRef: { current: h.store.state }, onRestoreRef: { current: onRestoreSpy }, autoSyncRef: { current: h.autoSync },
      resolveEffectivePassphrase: () => "", setBusyAction: vi.fn(), setErrorMsg: vi.fn(), setPendingRestore: vi.fn(),
      setLastDriveBackupAt: vi.fn(), setPassphraseOpen: vi.fn(), setConflictBranches: vi.fn(), setPreviousVersions: vi.fn(), showToast,
    });
    await vi.waitFor(() => expect(googleDriveBackup.downloadBackupFromDrive).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });

    resolveDownload(envelope);
    await restoreTask;

    expect(showToast).toHaveBeenCalledWith(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    expect(onRestoreSpy).toHaveBeenCalledTimes(0);
    expect(readNormalizedStorage()).toEqual(normalizeExpectedState(stateB));
    expect(readDriveSyncMeta()).toEqual(metaBefore);
  });

  it("T-F24-EK-a: Geri yükleme yetkilendirme beklerken B tüm kayıtları siler; onRestore çağrılmaz, depo B boş kalır", async () => {
    const stateA = buildRealState("Sekme A kayıt", "1800.00", "cf-a-f24a");
    const stateBEmpty: StoredAppState = {
      ...createDefaultState(),
      version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
      holdings: [], cashflows: [], recurringTemplates: [],
    };
    const envelope = await createBackupEnvelope(buildRealState("Uzak eski F24a", "900.00", "cf-remote-f24a"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    let resolveAuth!: (v: string | null) => void;
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockImplementationOnce(
      async () => new Promise<string | null>((res) => { resolveAuth = res; }),
    );
    cleanups.push(() => resolveAuth?.(null));
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValueOnce({
      kind: "standard_plain", metadata: { id: "file-f24a", modifiedTime: "2026-12-19T18:20:00.000Z" },
      checksumSha256: envelope.checksumSha256, hasEncryptedHistory: false, previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValueOnce(envelope);

    const onRestoreSpy = vi.fn(() => true);
    const h = mountHarness(onRestoreSpy);
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    const metaBefore = readDriveSyncMeta();

    act(() => { h.backup.handleDriveRestore(); });
    await vi.waitFor(() => expect(googleDriveBackup.trySilentAccessToken).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateBEmpty); });

    resolveAuth("mock-token");
    await vi.waitFor(() => {
      expect(h.backup.errorMsg).toBe(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      expect(h.backup.busyAction).toBeNull();
    }, WAIT_OPTS);

    expect(onRestoreSpy).toHaveBeenCalledTimes(0);
    expect(h.backup.pendingRestore).toBeNull();
    expect(readNormalizedStorage()).toEqual(normalizeExpectedState(stateBEmpty));
    expect(readDriveSyncMeta()).toEqual(metaBefore);
  });

  it("T-F24-EK-b: Sürüm geçmişi önizlemesi yetkilendirme beklerken B günceller; önizleme oluşmaz, depo B kalır", async () => {
    const stateA = buildRealState("Sekme A", "1000.00", "cf-a-f24b");
    const stateB = buildRealState("Sekme B yeni", "4900.00", "cf-b-f24b");
    const envelope = await createBackupEnvelope(buildRealState("Eski sürüm F24b", "600.00", "cf-old-f24b"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    let resolveAuth!: (v: string | null) => void;
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockImplementationOnce(
      async () => new Promise<string | null>((res) => { resolveAuth = res; }),
    );
    cleanups.push(() => resolveAuth?.(null));
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValueOnce({
      kind: "standard_plain", metadata: { id: "head-f24b", modifiedTime: "2026-12-19T18:20:00.000Z" },
      checksumSha256: "head-cs", hasEncryptedHistory: false, previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValueOnce(envelope);

    const onRestoreSpy = vi.fn(() => true);
    const h = mountHarness(onRestoreSpy);
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    const metaBefore = readDriveSyncMeta();

    act(() => { h.backup.handlePreviewDriveVersion("old-ver-f24b", { isHistoricalRollback: true }); });
    await vi.waitFor(() => expect(googleDriveBackup.trySilentAccessToken).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });

    resolveAuth("mock-token");
    await vi.waitFor(() => {
      expect(h.backup.errorMsg).toBe(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      expect(h.backup.busyAction).toBeNull();
    }, WAIT_OPTS);

    expect(onRestoreSpy).toHaveBeenCalledTimes(0);
    expect(h.backup.pendingRestore).toBeNull();
    expect(readNormalizedStorage()).toEqual(normalizeExpectedState(stateB));
    expect(readDriveSyncMeta()).toEqual(metaBefore);
  });

  it("S9 (yetkilendirme aşaması): Elle yedek yetkilendirme beklerken B günceller; güncel benimsenen B yüklenir", async () => {
    const stateA = buildRealState("Sekme A eski", "1000.00", "cf-a-s9-auth");
    const stateB = buildRealState("Sekme B güncel", "9100.00", "cf-b-s9-auth");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    let resolveAuth!: (v: string | null) => void;
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockImplementationOnce(
      async () => new Promise<string | null>((res) => { resolveAuth = res; }),
    );
    cleanups.push(() => resolveAuth?.(null));

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);

    act(() => { h.backup.handleDriveBackup(); });
    await vi.waitFor(() => expect(googleDriveBackup.trySilentAccessToken).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });

    resolveAuth("mock-token");
    await vi.waitFor(() => {
      expect(googleDriveBackup.uploadBackupToDrive).toHaveBeenCalledTimes(1);
      expect(h.backup.busyAction).toBeNull();
    }, WAIT_OPTS);

    const uploadedPkg = vi.mocked(googleDriveBackup.uploadBackupToDrive).mock.calls[0]?.[1] as {
      payload?: StoredAppState;
    };
    expect(uploadedPkg?.payload?.cashflows.map((c) => c.id)).toEqual(["cf-b-s9-auth"]);
  });

  it("S9: Elle Drive yedeği hazırlanırken B gider ekler; uploadBackupToDrive çağrılmaz, bilgi verilir", async () => {
    const stateA = buildRealState("Sekme A eski", "1000.00", "cf-a-s9");
    const stateB = buildRealState("Sekme B yeni", "7400.00", "cf-b-s9");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    let resolveInspect!: (v: unknown) => void;
    const inspectPromise = new Promise((res) => { resolveInspect = res; });
    cleanups.push(() => resolveInspect({ kind: "empty" }));
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockImplementationOnce(async () => inspectPromise as never);

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    const showToast = vi.fn();
    const backupTask = runManualDriveBackupWithToken("mock-token", {
      stateRef: { current: h.store.state }, onRestoreRef: { current: h.store.restoreState }, autoSyncRef: { current: h.autoSync },
      resolveEffectivePassphrase: () => "", setBusyAction: vi.fn(), setErrorMsg: vi.fn(), setPendingRestore: vi.fn(),
      setLastDriveBackupAt: vi.fn(), setPassphraseOpen: vi.fn(), setConflictBranches: vi.fn(), setPreviousVersions: vi.fn(), showToast,
    });
    await vi.waitFor(() => expect(googleDriveBackup.inspectRemoteDriveBackupState).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });

    resolveInspect({ kind: "empty" });
    await backupTask;

    expect(showToast).toHaveBeenCalledWith(EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE, "info");
    expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();
  });
});
