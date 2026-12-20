// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDriveSyncTracking, clearDriveWriteBrake, readDriveSyncMeta,
  updateDriveSyncMeta, writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { runConfirmRemotePreview } from "@/components/backup/driveAutoSyncRemoteActions";
import { confirmPendingRestoreAction } from "@/components/backup/driveManualBackupActions";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE } from "@/components/dashboard/externalAdoptionSignal";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  loadGoogleIdentityScript: vi.fn(async () => undefined),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  authorizeGoogleDrive: vi.fn(async () => ({ status: "token", accessToken: "mock-token" })),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  downloadBackupFromDrive: vi.fn(),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function buildRealState(note: string, amount = "1250.00", cfId = "cf-a-1"): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
    holdings: [], recurringTemplates: [],
    cashflows: [{ id: cfId, flowType: "FIXED_EXPENSE", category: "HOUSING", amount, currency: "TRY", flowDate: "2026-12-05", isRecurring: false, note }],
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

describe("KR-FIN-AY-02 · Sekmeler Arası Önizleme Benimseme Bütünlüğü (S1–S4, S10)", () => {
  const roots: Root[] = [];

  function mountHarness() {
    let latestStore!: ReturnType<typeof usePortfolioStore>;
    let latestAutoSync!: ReturnType<typeof useDriveAutoSync>;
    let latestBackup!: ReturnType<typeof useDriveAndFileBackup>;

    function Harness() {
      const store = usePortfolioStore();
      const autoSync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked, onRestoreState: store.restoreState, active: true,
      });
      const backup = useDriveAndFileBackup(store.state, store.restoreState, autoSync, store.storageProtectionLocked);
      latestStore = store; latestAutoSync = autoSync; latestBackup = backup;
      return null;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => { root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness))); });
    return { get store() { return latestStore; }, get autoSync() { return latestAutoSync; }, get backup() { return latestBackup; } };
  }

  beforeEach(() => {
    window.localStorage.clear(); window.sessionStorage.clear();
    clearDriveSyncTracking(); clearDriveWriteBrake(); writeDriveAutoSyncEnabled(false);
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) act(() => root.unmount());
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("S1: Drive önizlemesi açıkken B gider ekler; önizleme kapanır ve eski önizleme onayı yazmaz", async () => {
    const stateA = buildRealState("Sekme A ilk", "1000.00", "cf-a");
    const stateB = buildRealState("Sekme B yeni gider", "2500.00", "cf-b");
    const envelope = await createBackupEnvelope(buildRealState("Drive eski", "500.00", "cf-drive"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValueOnce({
      kind: "standard_plain", metadata: { id: "file-drv-1", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256, hasEncryptedHistory: false, previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async (_tok, opts) => {
      opts?.onMetadata?.({ id: "file-drv-1", modifiedTime: "2026-12-19T18:00:00.000Z", remoteChecksum: envelope.checksumSha256, mode: "standard_plain" });
      return envelope;
    });

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    act(() => { h.backup.handleDriveRestore(); });
    await vi.waitFor(() => { expect(h.backup.pendingRestore).not.toBeNull(); expect(h.backup.busyAction).toBeNull(); }, WAIT_OPTS);
    const capturedPreview = h.backup.pendingRestore!;
    const metaBefore = readDriveSyncMeta();

    act(() => { simulateTabBUpdate(stateB); });
    await vi.waitFor(() => expect(h.backup.pendingRestore).toBeNull(), WAIT_OPTS);

    const onRestoreSpy = vi.fn(() => true);
    const showToast = vi.fn();
    confirmPendingRestoreAction(capturedPreview, {
      onRestoreRef: { current: onRestoreSpy }, autoSyncRef: { current: h.autoSync },
      setPendingRestore: vi.fn(), setErrorMsg: vi.fn(), setLastDriveBackupAt: vi.fn(),
      showToast, updateLocalMeta: vi.fn(),
    });
    expect(showToast).toHaveBeenCalledWith(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    expect(onRestoreSpy).toHaveBeenCalledTimes(0);
    expect(readNormalizedStorage()).toEqual(normalizeExpectedState(stateB));
    expect(readDriveSyncMeta()).toEqual(metaBefore);
  });

  it("S2: Dosya önizlemesi açıkken B geçerli yedek yükler; eski önizleme onayı yazmaz", async () => {
    const stateA = buildRealState("Sekme A", "1000.00", "cf-a");
    const stateB = buildRealState("Sekme B yedek", "3300.00", "cf-b-file");
    const envelope = await createBackupEnvelope(buildRealState("Eski dosya", "700.00", "cf-file-old"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));
    const file = new File([serializeBackupEnvelope(envelope)], "yedek.json", { type: "application/json" });

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    act(() => { h.backup.handleFileSelected(file); });
    await vi.waitFor(() => { expect(h.backup.pendingRestore).not.toBeNull(); expect(h.backup.busyAction).toBeNull(); }, WAIT_OPTS);
    const capturedPreview = h.backup.pendingRestore!;
    const metaBefore = readDriveSyncMeta();

    act(() => { simulateTabBUpdate(stateB); });
    await vi.waitFor(() => expect(h.backup.pendingRestore).toBeNull(), WAIT_OPTS);

    const onRestoreSpy = vi.fn(() => true);
    confirmPendingRestoreAction(capturedPreview, {
      onRestoreRef: { current: onRestoreSpy }, autoSyncRef: { current: h.autoSync },
      setPendingRestore: vi.fn(), setErrorMsg: vi.fn(), setLastDriveBackupAt: vi.fn(),
      showToast: vi.fn(), updateLocalMeta: vi.fn(),
    });
    expect(onRestoreSpy).toHaveBeenCalledTimes(0);
    expect(readNormalizedStorage()).toEqual(normalizeExpectedState(stateB));
    expect(readDriveSyncMeta()).toEqual(metaBefore);
  });

  it("S3: Sürüm geçmişi önizlemesi açıkken B gider ekler; onayda yazma ve Drive meta değişimi olmaz", async () => {
    const stateA = buildRealState("Sekme A", "1000.00", "cf-a");
    const stateB = buildRealState("Sekme B gider", "4200.00", "cf-b-s3");
    const envelope = await createBackupEnvelope(buildRealState("Eski sürüm", "800.00", "cf-old-ver"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));
    updateDriveSyncMeta({ dirtyAt: "2026-12-19T17:00:00.000Z", lastKnownRemoteFileId: "head-1" });

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValueOnce({
      kind: "standard_plain", metadata: { id: "head-1", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: "head-checksum", hasEncryptedHistory: false, previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async (_tok, opts) => {
      opts?.onMetadata?.({ id: "old-ver-1", modifiedTime: "2026-12-18T10:00:00.000Z", remoteChecksum: envelope.checksumSha256, mode: "standard_plain" });
      return envelope;
    });

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    act(() => { h.backup.handlePreviewDriveVersion("old-ver-1", { isHistoricalRollback: true }); });
    await vi.waitFor(() => { expect(h.backup.pendingRestore).not.toBeNull(); expect(h.backup.busyAction).toBeNull(); }, WAIT_OPTS);
    const capturedPreview = h.backup.pendingRestore!;
    const metaBefore = readDriveSyncMeta();

    act(() => { simulateTabBUpdate(stateB); });
    await vi.waitFor(() => expect(h.backup.pendingRestore).toBeNull(), WAIT_OPTS);

    const onRestoreSpy = vi.fn(() => true);
    confirmPendingRestoreAction(capturedPreview, {
      onRestoreRef: { current: onRestoreSpy }, autoSyncRef: { current: h.autoSync },
      setPendingRestore: vi.fn(), setErrorMsg: vi.fn(), setLastDriveBackupAt: vi.fn(),
      showToast: vi.fn(), updateLocalMeta: vi.fn(),
    });
    expect(onRestoreSpy).toHaveBeenCalledTimes(0);
    expect(readNormalizedStorage()).toEqual(normalizeExpectedState(stateB));
    expect(readDriveSyncMeta()).toEqual(metaBefore);
  });

  it("S4: Otomatik eşitleme 'daha yeni yedek' önizlemesi açıkken B gider ekler; onayda yazma olmaz", async () => {
    const stateA = buildRealState("Sekme A", "1000.00", "cf-a");
    const stateB = buildRealState("Sekme B", "5100.00", "cf-b-s4");
    const envelope = await createBackupEnvelope(buildRealState("Uzak yedek", "900.00", "cf-remote-s4"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));
    updateDriveSyncMeta({ dirtyAt: "2026-12-19T17:30:00.000Z", lastKnownRemoteFileId: "base-s4" });

    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async (_tok, opts) => {
      opts?.onMetadata?.({ id: "remote-s4", modifiedTime: "2026-12-19T18:10:00.000Z", remoteChecksum: envelope.checksumSha256, mode: "standard_plain" });
      return envelope;
    });

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    await act(async () => { await h.autoSync.loadNewerRemoteBackup(); });
    await vi.waitFor(() => expect(h.autoSync.pendingRemotePreview).not.toBeNull(), WAIT_OPTS);
    const capturedPreview = h.autoSync.pendingRemotePreview!;
    const metaBefore = readDriveSyncMeta();

    act(() => { simulateTabBUpdate(stateB); });
    await vi.waitFor(() => expect(h.autoSync.pendingRemotePreview).toBeNull(), WAIT_OPTS);

    const onRestoreSpy = vi.fn(() => true);
    runConfirmRemotePreview(capturedPreview, {
      stateRef: { current: h.store.state }, onRestoreRef: { current: onRestoreSpy },
      lastSignatureRef: { current: null }, newerRemoteBackup: null,
      setNewerRemoteBackup: vi.fn(), setPendingRemotePreview: vi.fn(),
      setRemoteActionError: vi.fn(), showToast: vi.fn(),
    });
    expect(onRestoreSpy).toHaveBeenCalledTimes(0);
    expect(readNormalizedStorage()).toEqual(normalizeExpectedState(stateB));
    expect(readDriveSyncMeta()).toEqual(metaBefore);
  });

  it("S10: Benimseme yokken A önizlemeyi onaylarsa yedek normal geri yüklenir", async () => {
    const stateA = buildRealState("Sekme A", "1000.00", "cf-a-s10");
    const envelope = await createBackupEnvelope(buildRealState("Geçerli dosya S10", "8800.00", "cf-file-s10"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));
    const file = new File([serializeBackupEnvelope(envelope)], "yedek-s10.json", { type: "application/json" });

    const h = mountHarness();
    await vi.waitFor(() => expect(h.store.hydrated).toBe(true), WAIT_OPTS);
    act(() => { h.backup.handleFileSelected(file); });
    await vi.waitFor(() => { expect(h.backup.pendingRestore).not.toBeNull(); expect(h.backup.busyAction).toBeNull(); }, WAIT_OPTS);

    act(() => { h.backup.handleConfirmRestore(); });
    await vi.waitFor(() => expect(h.backup.pendingRestore).toBeNull(), WAIT_OPTS);
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect(persisted.cashflows.map((c) => c.id)).toEqual(["cf-file-s10"]);
    expect(persisted.cashflows[0]?.amount).toBe("8800.00");
  });
});
