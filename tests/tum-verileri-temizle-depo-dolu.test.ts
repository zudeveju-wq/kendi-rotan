// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  DRIVE_SYNC_META_STORAGE_KEY,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { DRIVE_CLEAR_STORAGE_ERROR_MESSAGE } from "@/components/backup/driveClearHold";
import { readDriveConflictCopies, saveDriveConflictCopy } from "@/components/backup/driveConflictCopy";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { ToolsDataImportGroup } from "@/components/dashboard/ToolsTabSections";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  addExpense,
  makeBranchState,
  mountFullHarness,
  resetDriveTestEnv,
  setupFakeDrive,
  waitUntil,
} from "./helpers/driveDalTestHarness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE_ID = "depo_dolu_v1";
const cleanups: Array<() => void> = [];

async function startSyncedDevice(options?: { tombstone?: boolean }) {
  const state: StoredAppState = {
    ...makeBranchState("depodolu", "321.00"),
    fireSettings: { ...createDefaultState().fireSettings, annualExpense: "600000" },
    ...(options?.tombstone ? { deletedRecords: { "holding:h-eski": "2026-12-19T09:00:00.000Z" } } : {}),
  };
  const env = await createBackupEnvelope(state, {
    driveChain: { fileId: BASE_ID, parentFileId: null, parentChecksumSha256: null },
  });
  const modifiedTime = "2026-12-20T09:00:00.000Z";
  const drive = setupFakeDrive([
    { id: BASE_ID, name: `kendi-rotan-yedek-v-${BASE_ID}.json`, modifiedTime, body: serializeBackupEnvelope(env) },
  ]);
  writeDriveAutoSyncEnabled(true);
  updateDriveSyncMeta({
    lastKnownRemoteFileId: BASE_ID,
    lastKnownRemoteModifiedAt: modifiedTime,
    lastSyncedRemoteChecksum: env.checksumSha256,
    lastSyncedContentFingerprint: await computeDriveSyncContentFingerprint(state),
    lastAutoSyncAt: modifiedTime,
    dirtyAt: null,
  });
  const h = mountFullHarness(cleanups, state);
  await waitUntil(() => h.getStore().hydrated && !h.getSync().isAutoSyncing);
  return { drive, h };
}

function mountClearGroup(h: ReturnType<typeof mountFullHarness>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  let root!: Root;
  act(() => {
    root = createRoot(host);
    root.render(
      createElement(
        ActionToastProvider,
        null,
        createElement(ToolsDataImportGroup, {
          state: h.getStore().state,
          onClearAll: () => h.getStore().clearAllData(),
        }),
      ),
    );
  });
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

function clickClearAndConfirm(host: HTMLElement) {
  act(() => { host.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-btn"]')!.click(); });
  act(() => { host.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-confirm"]')!.click(); });
}

describe("Tüm Verileri Temizle — Depo Dolu Koruması (J9, J11a, J12)", () => {
  beforeEach(() => resetDriveTestEnv());
  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    vi.restoreAllMocks();
  });

  it("J9: işaret yazılamazken kasa ve kopya anahtarlarına hiç yazma/silme yapılmaz, neden görünür, boş kasa gönderilmez", async () => {
    const { drive, h } = await startSyncedDevice({ tombstone: true });
    expect(saveDriveConflictCopy(makeBranchState("kopya-j9", "88.00")).saved).toBe(true);
    const beforeState = window.localStorage.getItem(STORAGE_KEY);
    const beforeCopies = window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    const host = mountClearGroup(h);

    const origSet = window.localStorage.setItem.bind(window.localStorage);
    const origRemove = window.localStorage.removeItem.bind(window.localStorage);
    const counts = { metaErr: 0, stateSet: 0, stateRemove: 0, copySet: 0, copyRemove: 0 };
    const setSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((key, value) => {
      if (key === DRIVE_SYNC_META_STORAGE_KEY) {
        counts.metaErr += 1;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      if (key === STORAGE_KEY) counts.stateSet += 1;
      if (key === DRIVE_CONFLICT_COPY_STORAGE_KEY) counts.copySet += 1;
      return origSet(key, value);
    });
    const removeSpy = vi.spyOn(window.localStorage, "removeItem").mockImplementation((key) => {
      if (key === STORAGE_KEY) counts.stateRemove += 1;
      if (key === DRIVE_CONFLICT_COPY_STORAGE_KEY) counts.copyRemove += 1;
      return origRemove(key);
    });

    clickClearAndConfirm(host);
    setSpy.mockRestore();
    removeSpy.mockRestore();

    expect(counts.metaErr).toBeGreaterThan(0);
    expect(counts.stateSet).toBe(0);
    expect(counts.stateRemove).toBe(0);
    expect(counts.copySet).toBe(0);
    expect(counts.copyRemove).toBe(0);
    expect(host.querySelector('[data-testid="tools-clear-all-error"]')?.textContent).toContain(DRIVE_CLEAR_STORAGE_ERROR_MESSAGE);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(beforeState);
    expect(window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY)).toBe(beforeCopies);
    expect(h.getStore().state.cashflows).toHaveLength(1);
    expect(readDriveConflictCopies()).toHaveLength(1);
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    expect(drive.getPostCount()).toBe(0);
  });

  it("J11(a): işaret ilk denemede yazılır, kasa yazılamazsa kopya anahtarına dokunulmaz, eşitleme bilgisi ve bellek hemen geri alınır", async () => {
    const { h } = await startSyncedDevice();
    addExpense(h, "50.00", "Bekleyen yerel gider");
    expect(saveDriveConflictCopy(makeBranchState("kopya-j11a", "77.00")).saved).toBe(true);
    const dirtyBefore = readDriveSyncMeta().dirtyAt;
    expect(dirtyBefore).not.toBeNull();
    const stateBefore = window.localStorage.getItem(STORAGE_KEY);
    const copiesBefore = window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    const host = mountClearGroup(h);

    const origSet = window.localStorage.setItem.bind(window.localStorage);
    const origRemove = window.localStorage.removeItem.bind(window.localStorage);
    const copyOps = { set: 0, remove: 0 };
    const setSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((key, value) => {
      if (key === STORAGE_KEY) throw new DOMException("Quota exceeded", "QuotaExceededError");
      if (key === DRIVE_CONFLICT_COPY_STORAGE_KEY) copyOps.set += 1;
      return origSet(key, value);
    });
    const removeSpy = vi.spyOn(window.localStorage, "removeItem").mockImplementation((key) => {
      if (key === DRIVE_CONFLICT_COPY_STORAGE_KEY) copyOps.remove += 1;
      return origRemove(key);
    });

    // Yeniden cizimden once bellegi sinamak icin ayni senkron adimda onay + aylik gider
    let persistedBeforeRerender!: StoredAppState;
    act(() => { host.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-btn"]')!.click(); });
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-confirm"]')!.click();
      setSpy.mockRestore();
      removeSpy.mockRestore();
      h.getStore().addCashflowWithRecurringTemplate(
        { flowType: "FIXED_EXPENSE", category: "RENT", amount: "100.00", currency: "TRY", flowDate: "2026-12-20", isRecurring: true, note: "J11a aylık gider" },
        { title: "J11a kira", flowType: "FIXED_EXPENSE", category: "RENT", amount: "100.00", currency: "TRY", dayOfMonth: 20, active: true, startMonth: "2026-12" },
      );
      persistedBeforeRerender = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    });

    expect(copyOps.set).toBe(0);
    expect(copyOps.remove).toBe(0);
    expect(host.querySelector('[data-testid="tools-clear-all-error"]')?.textContent).toContain(DRIVE_CLEAR_STORAGE_ERROR_MESSAGE);
    expect(window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY)).toBe(copiesBefore);
    expect(readDriveSyncMeta().dirtyAt).toBe(dirtyBefore);
    expect(readDriveSyncMeta().clearedLocalDataAt).toBeNull();
    expect(readDriveConflictCopies()).toHaveLength(1);
    expect(stateBefore).not.toBeNull();
    expect(persistedBeforeRerender.cashflows).toHaveLength(3);
    expect(h.getStore().state.cashflows).toHaveLength(3);
    const persistedAfter = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    expect(persistedAfter.cashflows).toHaveLength(3);
  });

  it("J12 + sonraki adım: işaret yalnız ilk denemede yazılamazsa hiçbir şey silinmez; depo açılınca tekrar deneme tamamlanır ve 0 gönderim olur", async () => {
    const { drive, h } = await startSyncedDevice();
    addExpense(h, "45.00", "J12 bekleyen gider");
    expect(saveDriveConflictCopy(makeBranchState("kopya-j12", "66.00")).saved).toBe(true);
    const dirtyBefore = readDriveSyncMeta().dirtyAt;
    expect(dirtyBefore).not.toBeNull();
    const stateBefore = window.localStorage.getItem(STORAGE_KEY);
    const copiesBefore = window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    const host = mountClearGroup(h);

    const origSet = window.localStorage.setItem.bind(window.localStorage);
    const origRemove = window.localStorage.removeItem.bind(window.localStorage);
    let metaAttempts = 0;
    const touched = { stateSet: 0, stateRemove: 0, copySet: 0, copyRemove: 0 };
    const setSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((key, value) => {
      if (key === DRIVE_SYNC_META_STORAGE_KEY) {
        metaAttempts += 1;
        if (metaAttempts === 1) throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      if (key === STORAGE_KEY) touched.stateSet += 1;
      if (key === DRIVE_CONFLICT_COPY_STORAGE_KEY) touched.copySet += 1;
      return origSet(key, value);
    });
    const removeSpy = vi.spyOn(window.localStorage, "removeItem").mockImplementation((key) => {
      if (key === STORAGE_KEY) touched.stateRemove += 1;
      if (key === DRIVE_CONFLICT_COPY_STORAGE_KEY) touched.copyRemove += 1;
      return origRemove(key);
    });

    clickClearAndConfirm(host);
    setSpy.mockRestore();
    removeSpy.mockRestore();

    expect(metaAttempts).toBe(1);
    expect(touched).toEqual({ stateSet: 0, stateRemove: 0, copySet: 0, copyRemove: 0 });
    expect(host.querySelector('[data-testid="tools-clear-all-error"]')?.textContent).toContain(DRIVE_CLEAR_STORAGE_ERROR_MESSAGE);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(stateBefore);
    expect(window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY)).toBe(copiesBefore);
    expect(readDriveSyncMeta().dirtyAt).toBe(dirtyBefore);
    expect(readDriveSyncMeta().clearedLocalDataAt).toBeNull();
    expect(h.getStore().state.cashflows).toHaveLength(2);
    expect(readDriveConflictCopies()).toHaveLength(1);

    // Sonraki adim: depo acilir, dugmeye yeniden basilir → temizleme tamamlanir, 0 gonderim
    clickClearAndConfirm(host);
    await waitUntil(() => h.getStore().state.cashflows.length === 0);
    expect(readDriveSyncMeta().clearedLocalDataAt).not.toBeNull();
    expect(readDriveConflictCopies()).toHaveLength(0);
    let pushRes!: Awaited<ReturnType<typeof runDriveAutoPush>>;
    await act(async () => { pushRes = await runDriveAutoPush(h.getStore().state, "ya29.j12"); });
    expect(pushRes.pushed).toBe(false);
    expect(drive.getPostCount()).toBe(0);
  });
});
