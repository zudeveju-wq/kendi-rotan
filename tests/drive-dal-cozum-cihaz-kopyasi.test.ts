// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDriveSyncTracking,
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  MAX_DRIVE_CONFLICT_COPIES,
  readDriveConflictCopies,
  saveDriveConflictCopy,
} from "@/components/backup/driveConflictCopy";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken, inspectRemoteDriveBackupState } from "@/lib/backup/googleDriveBackup";
import {
  addExpense,
  addRemoteBranchAndRefresh,
  buildForkFixture,
  makeBranchState,
  makeOnlyCf1,
  mountFullHarness,
  refreshBranches,
  resetDriveTestEnv,
  resetSyncOnly,
  restoreCopyById,
  selectBranch,
  setupFakeDrive,
  startConflictScenario,
  waitUntil,
} from "./helpers/driveDalTestHarness";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const mountedCleanups: Array<() => void> = [];

beforeEach(resetDriveTestEnv);
afterEach(() => {
  while (mountedCleanups.length > 0) mountedCleanups.pop()?.();
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("KR-DRIVE-DAL-01-EK2 — Çakışma Cihaz Kopyası Koruması (F1–F12)", () => {
  it("F1, F3: A seçilir → C (0 POST) → B seçilir → D → D seçilir; tek kopya 77 TL kalır ve geri yüklenir", async () => {
    const { fx, drive, h } = await startConflictScenario(mountedCleanups);
    await selectBranch(h, "ek2_branch_A");
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-A");
    expect(readDriveConflictCopies()).toHaveLength(1);
    await addRemoteBranchAndRefresh(h, drive, fx.fileC, 3);
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    await selectBranch(h, "ek2_branch_B");
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-B");
    expect(readDriveSyncMeta().pendingConflictResolution?.keepFileId).toBe("ek2_branch_B");
    expect(readDriveConflictCopies()).toHaveLength(1);
    await addRemoteBranchAndRefresh(h, drive, fx.fileD, 4);
    await selectBranch(h, "ek2_branch_D");
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-D");
    expect(readDriveSyncMeta().pendingConflictResolution?.keepFileId).toBe("ek2_branch_D");
    const copies = readDriveConflictCopies();
    expect(copies).toHaveLength(1);
    await restoreCopyById(h, copies[0].id);
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-1");
    expect(h.getStore().state.cashflows[0]?.amount).toBe("77.00");
  });

  it("F2, F6: A sonrası 12 TL eklenir; (F6) depolama hatasında yükleme/seçim olmaz; (F2) 2 kopya ayrı geri yüklenir", async () => {
    const { fx, drive, h } = await startConflictScenario(mountedCleanups);
    await selectBranch(h, "ek2_branch_A");
    addExpense(h, "12.00", "Ek12");
    await addRemoteBranchAndRefresh(h, drive, fx.fileC, 3);
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    const failSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === DRIVE_CONFLICT_COPY_STORAGE_KEY) throw new Error("QuotaExceededError");
      return origSetItem(k, v);
    });
    await selectBranch(h, "ek2_branch_B");
    failSpy.mockRestore();
    expect(h.getBackup().errorMsg).toMatch(/kopyası depolamaya kaydedilemediği/i);
    expect(h.getStore().state.cashflows.some((c) => c.amount === "12.00")).toBe(true);
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    expect(drive.getPostCount()).toBe(0);
    expect(readDriveConflictCopies()).toHaveLength(1);
    await selectBranch(h, "ek2_branch_B");
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-B");
    const copies = readDriveConflictCopies();
    expect(copies).toHaveLength(2);
    expect(h.getBackup().conflictCopies).toHaveLength(2);
    await restoreCopyById(h, copies[0].id);
    expect(h.getStore().state.cashflows[0]?.amount).toBe("77.00");
    await restoreCopyById(h, copies[1].id);
    expect(h.getStore().state.cashflows.some((c) => c.id === "cf-A")).toBe(true);
    expect(h.getStore().state.cashflows.some((c) => c.amount === "12.00")).toBe(true);
  });

  it("F4, F5: (F4) başka cihaz M'de birleştirir, soru kartında Drive'dakini yükle iki kopyayı korur; (F5) yenileme sonrası ilk kopya korunur", async () => {
    const { fx, drive, h } = await startConflictScenario(mountedCleanups);
    await selectBranch(h, "ek2_branch_A");
    expect((await inspectRemoteDriveBackupState("ya29.ek2")).kind).toBe("conflict_branches");
    addExpense(h, "12.00", "F4-Ek12");
    const mEnv = await createBackupEnvelope(makeBranchState("M", "909.00"), {
      driveChain: { fileId: "ek2_merge_M", parentFileId: "ek2_branch_A", parentChecksumSha256: fx.aEnv.checksumSha256 },
      driveClosedBranches: [{ fileId: "ek2_branch_B", checksumSha256: fx.bEnv.checksumSha256 }],
    });
    drive.files.set("ek2_merge_M", fx.toFile("ek2_merge_M", "2026-12-20T09:10:00.000Z", mEnv));
    const afterMerge = await inspectRemoteDriveBackupState("ya29.ek2");
    expect(afterMerge.kind).toBe("standard_plain");
    if (afterMerge.kind === "standard_plain") expect(afterMerge.metadata.id).toBe("ek2_merge_M");
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    await waitUntil(() => h.getSync().pendingContinuePrompt?.remoteFileId === "ek2_merge_M");
    await act(async () => { await h.getSync().acceptConflictRemote?.(); });
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-M");
    const copiesF4 = readDriveConflictCopies();
    expect(copiesF4).toHaveLength(2);
    await restoreCopyById(h, copiesF4[0].id);
    expect(h.getStore().state.cashflows[0]?.amount).toBe("77.00");
    await restoreCopyById(h, copiesF4[1].id);
    expect(h.getStore().state.cashflows.some((c) => c.amount === "12.00")).toBe(true);
    h.unmount();

    resetDriveTestEnv();
    vi.restoreAllMocks();
    const s5 = await startConflictScenario(mountedCleanups);
    await selectBranch(s5.h, "ek2_branch_A");
    s5.h.unmount();
    s5.drive.files.set(s5.fx.fileC.id, s5.fx.fileC);
    resetDriveStartupGateForTests();
    resetDriveSyncLockForTests();
    const h5b = mountFullHarness(mountedCleanups);
    await waitUntil(() => h5b.getBackup().conflictBranches.length === 3);
    await selectBranch(h5b, "ek2_branch_B");
    expect(h5b.getStore().state.cashflows[0]?.id).toBe("cf-B");
    const copiesF5 = readDriveConflictCopies();
    expect(copiesF5).toHaveLength(1);
    await restoreCopyById(h5b, copiesF5[0].id);
    expect(h5b.getStore().state.cashflows[0]?.amount).toBe("77.00");
  });

  it("F7, F8, F11: (F7) eski tek kopya yeni kopyadan önce/sonra geri yüklenir; (F8) temizleme sonrası yeniden kurulumda boş; (F11) yalnız FIRE kopyalanır", async () => {
    const fx = await buildForkFixture();
    setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem(DRIVE_CONFLICT_COPY_STORAGE_KEY, JSON.stringify({
      savedAt: "2026-12-19T10:00:00.000Z", reason: "conflict_remote_load", state: makeOnlyCf1("66.00", "Eski"),
    }));
    const legacyCopies = readDriveConflictCopies();
    expect(legacyCopies[0]?.state.cashflows[0]?.amount).toBe("66.00");
    const h7 = mountFullHarness(mountedCleanups, makeOnlyCf1("88.00", "Yeni"));
    await waitUntil(() => h7.getBackup().conflictBranches.length === 2);

    // F7: eski kopya yeni kopya alinmadan ONCE de geri yuklenir
    await restoreCopyById(h7, legacyCopies[0].id);
    expect(h7.getStore().state.cashflows[0]?.amount).toBe("66.00");
    addExpense(h7, "88.00", "Yeni-88");
    await selectBranch(h7, "ek2_branch_A");
    const copiesF7 = readDriveConflictCopies();
    expect(copiesF7.length).toBeGreaterThanOrEqual(2);
    await restoreCopyById(h7, copiesF7[0].id);
    expect(h7.getStore().state.cashflows[0]?.amount).toBe("66.00");

    // F8: temizleme sonrasi kancalar yeniden kurulunca kopya donmez
    act(() => h7.getStore().clearAllData());
    h7.unmount();
    expect(window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY)).toBeNull();
    resetSyncOnly();
    const h8 = mountFullHarness(mountedCleanups);
    await waitUntil(() => h8.getStore().hydrated);
    expect(h8.getBackup().conflictCopies).toHaveLength(0);
    expect(readDriveConflictCopies()).toHaveLength(0);
    h8.unmount();

    // F11: yalniz FIRE ayari degismisse kopyalanir
    resetSyncOnly();
    writeDriveAutoSyncEnabled(true);
    const fireOnly: StoredAppState = {
      ...createDefaultState(),
      fireSettings: { ...createDefaultState().fireSettings, annualExpense: "950000" },
    };
    const h11 = mountFullHarness(mountedCleanups, fireOnly);
    await waitUntil(() => h11.getBackup().conflictBranches.length === 2);
    await selectBranch(h11, "ek2_branch_A");
    expect(readDriveConflictCopies()[0]?.state.fireSettings.annualExpense).toBe("950000");
  });

  it("F10: A sonrası 12 TL eklenip (a) ilk kopya veya (b) dosya geri yüklenince içerik hemen gelir ve A+12 TL o anda kopyalanır", async () => {
    const fx = await buildForkFixture();
    const fileEnv = await createBackupEnvelope(makeBranchState("FILE", "555.00"));
    for (const mode of ["copy", "file"] as const) {
      resetDriveTestEnv();
      vi.restoreAllMocks();
      const { drive, h } = await startConflictScenario(mountedCleanups);
      await selectBranch(h, "ek2_branch_A");
      addExpense(h, "12.00", `F10-${mode}`);
      if (mode === "copy") {
        await restoreCopyById(h, readDriveConflictCopies()[0].id);
        expect(h.getStore().state.cashflows[0]?.id).toBe("cf-1");
        expect(h.getStore().state.cashflows[0]?.amount).toBe("77.00");
      } else {
        const file = new File([serializeBackupEnvelope(fileEnv)], "yedek.json", { type: "application/json" });
        act(() => h.getBackup().handleFileSelected(file));
        await waitUntil(() => h.getBackup().pendingRestore?.source === "file");
        act(() => h.getBackup().handleConfirmRestore());
        expect(h.getStore().state.cashflows[0]?.id).toBe("cf-FILE");
        expect(h.getStore().state.cashflows[0]?.amount).toBe("555.00");
      }
      // B secilmeden ONCE A + 12 TL kopyasi o anda alinmis olmali
      const copyBeforeB = readDriveConflictCopies().find((c) =>
        c.state.cashflows.some((cf) => cf.amount === "12.00" && cf.note === `F10-${mode}`),
      );
      expect(copyBeforeB).toBeDefined();

      await addRemoteBranchAndRefresh(h, drive, fx.fileC, 3, false);
      await selectBranch(h, "ek2_branch_B");
      expect(h.getStore().state.cashflows[0]?.id).toBe("cf-B");
      await restoreCopyById(h, copyBeforeB!.id);
      expect(h.getStore().state.cashflows.some((cf) => cf.amount === "12.00")).toBe(true);
      h.unmount();
    }
  });

  it("F9, F12: sınır doluyken düğme ekranda görünür, cihaz yolu 1 POST ile kapatır (F12b), kapanınca yeni kopya (F9), aynı içerikte yükleme (F12a)", async () => {
    const fx = await buildForkFixture();
    const drive = setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    for (let i = 1; i <= MAX_DRIVE_CONFLICT_COPIES; i += 1) {
      expect(saveDriveConflictCopy(makeOnlyCf1(`${10 * i}.00`, `Limit-${i}`)).saved).toBe(true);
    }
    const h = mountFullHarness(mountedCleanups, fx.aEnv.payload, { debounceMs: 25, renderCard: true });
    await waitUntil(() => h.getBackup().conflictBranches.length === 2);

    // F12: "Bu cihazdaki kayıtları kullan" dugmesi ekranda gorunur
    const useDeviceBtn = h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-use-device-btn"]');
    expect(useDeviceBtn).not.toBeNull();
    expect(useDeviceBtn?.disabled).toBe(false);

    await selectBranch(h, "ek2_branch_B");
    expect(h.getBackup().errorMsg).toMatch(/en fazla 3/i);
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-A");
    expect(readDriveConflictCopies()).toHaveLength(MAX_DRIVE_CONFLICT_COPIES);

    act(() => h.getBackup().handleConfirmUseDeviceInConflict());
    await waitUntil(() => drive.getPostCount() === 1);
    expect((await inspectRemoteDriveBackupState("ya29.ek2")).kind).toBe("standard_plain");

    const mergedId = Array.from(drive.files.keys()).find((k) => k.startsWith("gen_ek2_"))!;
    const mergedEnv = JSON.parse(drive.files.get(mergedId)!.body) as { checksumSha256: string };
    const xEnv = await createBackupEnvelope(makeBranchState("X", "701.00"), {
      driveChain: { fileId: "ek2_branch_X", parentFileId: mergedId, parentChecksumSha256: mergedEnv.checksumSha256 },
    });
    const yEnv = await createBackupEnvelope(makeBranchState("Y", "702.00"), {
      driveChain: { fileId: "ek2_branch_Y", parentFileId: mergedId, parentChecksumSha256: mergedEnv.checksumSha256 },
    });
    drive.files.set("ek2_branch_X", fx.toFile("ek2_branch_X", "2026-12-20T13:00:00.000Z", xEnv));
    drive.files.set("ek2_branch_Y", fx.toFile("ek2_branch_Y", "2026-12-20T13:01:00.000Z", yEnv));
    addExpense(h, "99.00", "F9-Yeni");
    await refreshBranches(h, 2);
    await selectBranch(h, "ek2_branch_X");
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-X");
    const afterReopenCopies = readDriveConflictCopies();
    expect(afterReopenCopies).toHaveLength(MAX_DRIVE_CONFLICT_COPIES);
    expect(afterReopenCopies[afterReopenCopies.length - 1]?.state.cashflows.some((c) => c.amount === "99.00")).toBe(true);

    expect(saveDriveConflictCopy(makeOnlyCf1("21.00", "Pad-2")).saved).toBe(true);
    expect(saveDriveConflictCopy(makeOnlyCf1("22.00", "Pad-3")).saved).toBe(true);
    updateDriveSyncMeta({ pendingConflictResolution: null, hasRemoteConflict: true });
    await refreshBranches(h, 2);
    await selectBranch(h, "ek2_branch_Y");
    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-Y");
    expect(readDriveConflictCopies()).toHaveLength(MAX_DRIVE_CONFLICT_COPIES);
  });
});
