// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  isDriveConflictCopySessionActive,
  MAX_DRIVE_CONFLICT_COPIES,
  readDriveConflictCopies,
  saveDriveConflictCopy,
} from "@/components/backup/driveConflictCopy";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, parseAndValidateBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { buildConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import { clearGoogleDriveToken, inspectRemoteDriveBackupState } from "@/lib/backup/googleDriveBackup";
import {
  addExpense,
  buildForkFixture,
  makeBranchState,
  makeOnlyCf1,
  mountFullHarness,
  resetDriveTestEnv,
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

async function setupMergedMScenario() {
  const { fx, drive, h } = await startConflictScenario(mountedCleanups);
  await selectBranch(h, "ek2_branch_A");
  addExpense(h, "12.00", "EK3-Ek12");
  const mEnv = await createBackupEnvelope(makeBranchState("M", "909.00"), {
    driveChain: { fileId: "ek2_merge_M", parentFileId: "ek2_branch_A", parentChecksumSha256: fx.aEnv.checksumSha256 },
    driveClosedBranches: [{ fileId: "ek2_branch_B", checksumSha256: fx.bEnv.checksumSha256 }],
  });
  drive.files.set("ek2_merge_M", fx.toFile("ek2_merge_M", "2026-12-20T09:10:00.000Z", mEnv));
  return { fx, drive, h, mEnv };
}

async function waitDriveGuardCooldown() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 470));
  });
}

describe("KR-DRIVE-DAL-01-EK3 — Tek Kapı Geri Yükleme Koruması (H1–H10)", () => {
  it("H1, H3: Drive'dan geri yükle (H1) → 5 TL ekle → önceki sürüme dönüş (H3); içerik değişir ve A+12 ile M+5 ayrı kopyalarda", async () => {
    const { h } = await setupMergedMScenario();
    await waitDriveGuardCooldown();
    act(() => h.getBackup().handleDriveRestore());
    await waitUntil(() => h.getBackup().pendingRestore?.remoteFileId === "ek2_merge_M");
    act(() => h.getBackup().handleConfirmRestore());

    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-M");
    const copiesAfterH1 = readDriveConflictCopies();
    expect(copiesAfterH1).toHaveLength(2);
    const copyA12 = copiesAfterH1.find((c) => c.state.cashflows.some((cf) => cf.amount === "12.00"));
    expect(copyA12).toBeDefined();

    // H3: 5 TL ekle, onceki surume (ek2_branch_A) donusu onayla
    addExpense(h, "5.00", "EK3-Ek5");
    await waitDriveGuardCooldown();
    act(() => h.getBackup().handlePreviewDriveVersion("ek2_branch_A", { isHistoricalRollback: true }));
    await waitUntil(() => h.getBackup().pendingRestore?.remoteFileId === "ek2_branch_A");
    act(() => h.getBackup().handleConfirmRestore());

    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-A");
    const copiesAfterH3 = readDriveConflictCopies();
    expect(copiesAfterH3).toHaveLength(3);
    const copyM5 = copiesAfterH3.find((c) => c.state.cashflows.some((cf) => cf.amount === "5.00"));
    expect(copyM5).toBeDefined();
    expect(copyA12!.id).not.toBe(copyM5!.id);

    await restoreCopyById(h, copyA12!.id);
    expect(h.getStore().state.cashflows.some((cf) => cf.amount === "12.00")).toBe(true);
    await restoreCopyById(h, copyM5!.id);
    expect(h.getStore().state.cashflows.some((cf) => cf.amount === "5.00")).toBe(true);
  });

  it("H2: Yeni yedeği yükle → önizleme onayı ile içerik M olur ve A+12 TL geri yüklenebilir", async () => {
    const { h } = await setupMergedMScenario();
    await act(async () => {
      await h.getSync().loadNewerRemoteBackup();
    });
    await waitUntil(() => h.getSync().pendingRemotePreview?.remoteFileId === "ek2_merge_M");
    act(() => h.getSync().confirmRemotePreview());

    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-M");
    const copyA12 = readDriveConflictCopies().find((c) => c.state.cashflows.some((cf) => cf.amount === "12.00"));
    expect(copyA12).toBeDefined();
    await restoreCopyById(h, copyA12!.id);
    expect(h.getStore().state.cashflows.some((cf) => cf.amount === "12.00")).toBe(true);
  });

  it("H4: H1'de kopya yazımı depolama hatası verirse veri değişmez, ret nedeni kopya hatası, eski kopyalar korunur", async () => {
    const { h } = await setupMergedMScenario();
    await waitDriveGuardCooldown();
    act(() => h.getBackup().handleDriveRestore());
    await waitUntil(() => h.getBackup().pendingRestore?.remoteFileId === "ek2_merge_M");

    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    const failSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === DRIVE_CONFLICT_COPY_STORAGE_KEY) throw new Error("QuotaExceededError");
      return origSetItem(k, v);
    });
    act(() => h.getBackup().handleConfirmRestore());
    failSpy.mockRestore();

    expect(h.getBackup().errorMsg).toMatch(/kopyası depolamaya kaydedilemediği/i);
    expect(h.getStore().state.cashflows.some((c) => c.amount === "12.00")).toBe(true);
    expect(h.getStore().state.cashflows.some((c) => c.id === "cf-M")).toBe(false);
    expect(readDriveConflictCopies()).toHaveLength(1);
    expect(readDriveConflictCopies()[0].state.cashflows[0]?.amount).toBe("77.00");
  });

  it("H5: Oturum açık, kayıtsız yalnız FIRE değişmiş cihazda (a) Drive'dan doğrudan, (b) Yeni yedeği doğrudan, (c) sormadan yükle FIRE kopyasını korur", async () => {
    const remoteEnv = await createBackupEnvelope(makeBranchState("REM", "600.00"), {
      driveChain: { fileId: "ek3_rem_1", parentFileId: null, parentChecksumSha256: null },
    });
    const remoteFile = {
      id: "ek3_rem_1",
      name: "kendi-rotan-yedek-v-ek3_rem_1.json",
      modifiedTime: "2026-12-20T10:00:00.000Z",
      body: serializeBackupEnvelope(remoteEnv),
    };

    for (const mode of ["manual_immediate", "remote_immediate", "auto_load"] as const) {
      resetDriveTestEnv();
      vi.restoreAllMocks();
      setupFakeDrive([remoteFile]);
      // Oturum acik (onceki cakismadan kalan 1 kopya)
      expect(saveDriveConflictCopy(makeOnlyCf1("45.00", "Onceki")).saved).toBe(true);
      expect(isDriveConflictCopySessionActive()).toBe(true);

      const fireOnly: StoredAppState = {
        ...createDefaultState(),
        deviceId: `dev-h5-${mode}`,
        fireSettings: { ...createDefaultState().fireSettings, annualExpense: mode === "manual_immediate" ? "810000" : mode === "remote_immediate" ? "820000" : "830000" },
      };
      const expectedFire = fireOnly.fireSettings.annualExpense;
      writeDriveAutoSyncEnabled(mode === "auto_load");
      const h = mountFullHarness(mountedCleanups, fireOnly);
      await waitUntil(() => h.getStore().hydrated);

      if (mode === "manual_immediate") {
        await waitDriveGuardCooldown();
        act(() => h.getBackup().handleDriveRestore());
        await waitUntil(() => h.getStore().state.cashflows[0]?.id === "cf-REM");
      } else if (mode === "remote_immediate") {
        await act(async () => {
          await h.getSync().loadNewerRemoteBackup();
        });
        await waitUntil(() => h.getStore().state.cashflows[0]?.id === "cf-REM");
      } else {
        await waitUntil(() => h.getStore().state.cashflows[0]?.id === "cf-REM");
      }

      const fireCopy = readDriveConflictCopies().find(
        (c) => c.state.fireSettings.annualExpense === expectedFire,
      );
      expect(fireCopy).toBeDefined();
      await restoreCopyById(h, fireCopy!.id);
      expect(h.getStore().state.fireSettings.annualExpense).toBe(expectedFire);
      h.unmount();
    }
  });

  it("H6: Çakışma yok, yedeklenmemiş kayıt var, normal geri yüklemede kopya listesi değişmez", async () => {
    const remoteEnv = await createBackupEnvelope(makeBranchState("NORM", "333.00"), {
      driveChain: { fileId: "ek3_norm_1", parentFileId: null, parentChecksumSha256: null },
    });
    setupFakeDrive([{
      id: "ek3_norm_1",
      name: "kendi-rotan-yedek-v-ek3_norm_1.json",
      modifiedTime: "2026-12-20T10:00:00.000Z",
      body: serializeBackupEnvelope(remoteEnv),
    }]);
    writeDriveAutoSyncEnabled(false);
    const h = mountFullHarness(mountedCleanups, makeBranchState("LOCAL", "99.00"));
    await waitUntil(() => h.getStore().hydrated);
    expect(isDriveConflictCopySessionActive()).toBe(false);
    expect(readDriveConflictCopies()).toHaveLength(0);

    await waitDriveGuardCooldown();
    act(() => h.getBackup().handleDriveRestore());
    await waitUntil(() => h.getBackup().pendingRestore?.remoteFileId === "ek3_norm_1");
    act(() => h.getBackup().handleConfirmRestore());

    expect(h.getStore().state.cashflows[0]?.id).toBe("cf-NORM");
    expect(readDriveConflictCopies()).toHaveLength(0);
    expect(isDriveConflictCopySessionActive()).toBe(false);
  });

  it("H7: Gönderim yanıtı beklenirken yeni seçim yapılıp eski yanıt başarıyla gelirse oturum açık, ilk kopya sonraki seçimde durur", async () => {
    const fx = await buildForkFixture();
    let releasePost!: () => void;
    const postBlocked = new Promise<void>((resolve) => {
      releasePost = resolve;
    });
    let holdFirstPost = true;
    const drive = setupFakeDrive(fx.initial, {
      onPost: async () => {
        if (holdFirstPost) {
          holdFirstPost = false;
          await postBlocked;
        }
      },
    });
    writeDriveAutoSyncEnabled(true);
    const h = mountFullHarness(mountedCleanups, makeOnlyCf1("77.00", "Ilk-H7"));
    await waitUntil(() => h.getBackup().conflictBranches.length === 2);

    await selectBranch(h, "ek2_branch_A");
    expect(readDriveConflictCopies()).toHaveLength(1);
    const heads = h.getBackup().conflictBranches.length > 0
      ? h.getBackup().conflictBranches
      : (await inspectRemoteDriveBackupState("ya29.ek2")).kind === "conflict_branches"
        ? ((await inspectRemoteDriveBackupState("ya29.ek2")) as { kind: "conflict_branches"; heads: Parameters<typeof buildConflictResolutionChoice>[0]["heads"] }).heads
        : [];
    const choiceB = buildConflictResolutionChoice({ keepFileId: "ek2_branch_B", heads, sessionEpoch: 0 })!;

    // Eski gonderimi baslat (POST yaniti askida)
    const inflightPush = runDriveAutoPush(h.getStore().state, "ya29.ek2");
    await waitUntil(() => !holdFirstPost);

    // Yanit beklenirken yeni secim (B) yapilir
    updateDriveSyncMeta({ pendingConflictResolution: choiceB });

    // Eski yanit basariyla doner
    releasePost();
    const pushRes = await inflightPush;
    expect(pushRes.pushed).toBe(true);
    expect(drive.getPostCount()).toBe(1);

    // Oturum acik kalmali, yeni secim silinmemeli, sonraki secimde ilk kopya durmali
    expect(isDriveConflictCopySessionActive()).toBe(true);
    expect(readDriveSyncMeta().pendingConflictResolution?.keepFileId).toBe("ek2_branch_B");
    expect(saveDriveConflictCopy(makeOnlyCf1("88.00", "Sonraki-H7")).saved).toBe(true);
    const copies = readDriveConflictCopies();
    expect(copies).toHaveLength(2);
    expect(copies[0].state.cashflows[0]?.amount).toBe("77.00");
  });

  it("H8: Kopya sınırı dolu, kayıtsız sürümde yalnız FIRE değişmiş, yeni uç gelmiş; düğme görünür, 1 POST tek uç, FIRE yazılır", async () => {
    const fx = await buildForkFixture();
    const drive = setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    for (let i = 1; i <= MAX_DRIVE_CONFLICT_COPIES; i += 1) {
      expect(saveDriveConflictCopy(makeOnlyCf1(`${10 * i}.00`, `H8-Limit-${i}`)).saved).toBe(true);
    }
    const fireOnly: StoredAppState = {
      ...createDefaultState(),
      deviceId: "dev-h8-fire",
      fireSettings: { ...createDefaultState().fireSettings, annualExpense: "975000" },
    };
    const h = mountFullHarness(mountedCleanups, fireOnly, { debounceMs: 25, renderCard: true });
    await waitUntil(() => h.getBackup().conflictBranches.length === 2);

    const btn = h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-use-device-btn"]');
    expect(btn).not.toBeNull();
    act(() => btn!.click());
    const confirmBtn = h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-use-device-confirm-btn"]');
    expect(confirmBtn).not.toBeNull();
    act(() => confirmBtn!.click());

    await waitUntil(() => drive.getPostCount() === 1);
    expect((await inspectRemoteDriveBackupState("ya29.ek2")).kind).toBe("standard_plain");
    const uploadedId = Array.from(drive.files.keys()).find((k) => k.startsWith("gen_ek2_"))!;
    const parsed = await parseAndValidateBackupEnvelope(drive.files.get(uploadedId)!.body);
    expect(parsed.payload.fireSettings.annualExpense).toBe("975000");
  });

  it("H9, H10: (H9) işlem notu farkında ayrı kopya, fiyat/kur farkında alınmaz; (H10) depoda contentSignature yok, yinelenen yok, EK2 biçimi okunur", async () => {
    const baseHolding = {
      id: "h-t1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST" as const, currency: "TRY" as const,
      quantity: "10", marketValueTry: "1000.00", costTry: "900.00", updatedAt: "2026-12-20T09:00:00.000Z",
      trades: [{
        id: "tr-1", side: "buy" as const, tradeDate: "2026-12-20", quantity: "10", unitPrice: "90.00",
        feeAmount: "0.00", currency: "TRY" as const, fxAtTradeDate: "40.00",
        costTry: "900.00", costUsdHistorical: "22.50", note: "Not-A",
        updatedAt: "2026-12-20T09:00:00.000Z",
      }],
    };
    const stateA: StoredAppState = { ...createDefaultState(), usdTryRate: "40.00", holdings: [baseHolding] };
    const statePriceOnly: StoredAppState = {
      ...stateA,
      usdTryRate: "42.50",
      holdings: [{ ...baseHolding, marketValueTry: "1250.00", priceAsOf: "2026-12-21T10:00:00.000Z" }],
    };
    const stateNoteDiff: StoredAppState = {
      ...stateA,
      holdings: [{ ...baseHolding, trades: [{ ...baseHolding.trades[0], note: "Not-B" }] }],
    };

    expect(saveDriveConflictCopy(stateA).saved).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(1);
    // Fiyat + kur yenilemesi fark sayilmaz
    const priceRes = saveDriveConflictCopy(statePriceOnly);
    expect(priceRes.saved && priceRes.skipped).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(1);
    // Islem notu farki ayri kopya alir
    const noteRes = saveDriveConflictCopy(stateNoteDiff);
    expect(noteRes.saved && !noteRes.skipped).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(2);

    // H10: depoda contentSignature yazilmaz, ayni icerikle yinelenen yok, sayfa yenilenince okunur
    const rawStored = window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY) ?? "";
    expect(rawStored).not.toContain("contentSignature");
    const dupRes = saveDriveConflictCopy(stateA);
    expect(dupRes.saved && dupRes.skipped).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(2);

    // EK2 bicimindeki (contentSignature iceren) kayit okunur ve ayni icerikte yinelenmez
    const ek2Payload = {
      version: 2,
      conflictActive: true,
      lastLoadedSignature: null,
      copies: [{
        id: "ek2-old-1",
        savedAt: "2026-12-20T08:00:00.000Z",
        reason: "conflict_remote_load",
        state: stateA,
        contentSignature: "stale-ek2-signature",
      }],
    };
    window.localStorage.setItem(DRIVE_CONFLICT_COPY_STORAGE_KEY, JSON.stringify(ek2Payload));
    const h = mountFullHarness(mountedCleanups);
    await waitUntil(() => h.getStore().hydrated);
    expect(h.getBackup().conflictCopies).toHaveLength(1);
    const retryAfterReload = saveDriveConflictCopy(stateA);
    expect(retryAfterReload.saved && retryAfterReload.skipped).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(1);
  });
});
