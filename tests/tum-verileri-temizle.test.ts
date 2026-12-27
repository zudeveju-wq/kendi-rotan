// @vitest-environment happy-dom
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { hasManualBackupableRecords } from "@/components/backup/driveClearHold";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { DriveSyncAttentionBar } from "@/components/dashboard/DriveSyncAttentionBar";
import { createDefaultPortfolio } from "@/core/finance";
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

const BASE_ID = "temizle_v1";
const cleanups: Array<() => void> = [];

/** Cihaz ve Drive ayni surumde: 1 kayit, FIRE 600000, istege bagli silme kaydi. */
async function startSyncedDevice(options?: { tombstone?: boolean }) {
  const state: StoredAppState = {
    ...makeBranchState("temizle", "321.00"),
    fireSettings: { ...createDefaultState().fireSettings, annualExpense: "600000" },
    ...(options?.tombstone
      ? { deletedRecords: { "holding:h-eski": "2026-12-19T09:00:00.000Z" } }
      : {}),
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

const attentionBar = (hasManualBackupRecords = true) =>
  renderToStaticMarkup(
    createElement(DriveSyncAttentionBar, {
      autoSyncEnabled: true,
      isAutoSyncing: false,
      syncMeta: readDriveSyncMeta(),
      hasManualBackupRecords,
      onOpenBackupSettings: () => {},
    }),
  );

async function push(h: ReturnType<typeof mountFullHarness>) {
  let result!: Awaited<ReturnType<typeof runDriveAutoPush>>;
  await act(async () => {
    result = await runDriveAutoPush(h.getStore().state, "ya29.temizle");
  });
  return result;
}

describe("Tüm Verileri Temizle: kapsam ve yalnız bu cihaz", () => {
  beforeEach(() => resetDriveTestEnv());
  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    vi.restoreAllMocks();
  });

  it("FIRE ve BES ayarlarını varsayılana döndürür; cihaz kimliğini, kuru, para birimini ve silme kayıtlarını korur", () => {
    const deletedRecords = { "holding:h-eski": "2026-12-19T09:00:00.000Z" };
    const h = mountFullHarness(cleanups, {
      ...makeBranchState("kapsam", "10.00"),
      deviceId: "55555555-5555-4555-8555-555555555555",
      displayCurrency: "USD",
      usdTryRate: "41.50",
      deletedRecords,
      includeDebtsInNetWorth: false,
      portfolios: [createDefaultPortfolio(), { ...createDefaultPortfolio(), id: "pf-ozel", name: "Özel" }],
      besSettings: { ...createDefaultState().besSettings!, tenureYears: "11", isRetired: true },
      fireSettings: { annualExpense: "750000", withdrawalRate: "0.03", expectedRealReturn: "0.02" },
    });
    act(() => h.getStore().clearAllData());

    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    for (const next of [h.getStore().state, persisted]) {
      expect(next.fireSettings).toEqual({
        annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05",
      });
      expect(next.besSettings?.tenureYears).toBe("4");
      expect(next.besSettings?.isRetired).toBe(false);
      expect(next.includeDebtsInNetWorth).toBe(true);
      expect(next.portfolios).toHaveLength(1);
      expect(next.cashflows).toEqual([]);
      expect(next.deviceId).toBe("55555555-5555-4555-8555-555555555555");
      expect(next.displayCurrency).toBe("USD");
      expect(next.usdTryRate).toBe("41.50");
      expect(next.deletedRecords).toEqual(deletedRecords);
    }
  });

  it.each([
    ["silme kaydı yok, FIRE değişir", false, "fire"],
    ["silme kaydı var, hiçbir şey değişmez", true, "none"],
    ["silme kaydı var, FIRE değişir", true, "fire"],
    ["temizlemeden sonra yeni gider eklenir", false, "expense"],
  ] as const)("%s: Drive'a kendiliğinden gönderim olmaz", async (_name, tombstone, change) => {
    const { drive, h } = await startSyncedDevice({ tombstone });
    act(() => h.getStore().clearAllData());
    if (change === "fire") act(() => h.getStore().updateFireSettings({ annualExpense: "750000" }));
    if (change === "expense") addExpense(h, "5.00", "Temizlik sonrası");

    expect((await push(h)).pushed).toBe(false);
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });

    expect(drive.getPostCount()).toBe(0);
    expect([...drive.files.keys()]).toEqual([BASE_ID]);
    // Yedeklenmemiş değişiklik "yedeklendi" sayılmaz; yalnız temizleme ise bekleyen iş üretmez
    if (change === "none") expect(readDriveSyncMeta().dirtyAt).toBeNull();
    else expect(readDriveSyncMeta().dirtyAt).not.toBeNull();
    if (change === "expense") expect(h.getStore().state.cashflows).toHaveLength(1);
    if (change !== "expense") expect(h.getStore().state.cashflows).toHaveLength(0);
  });

  it("kullanıcı Şimdi Yedekle deyince gönderilir, sonraki kayıt yeniden otomatik yedeklenir", async () => {
    const { drive, h } = await startSyncedDevice();
    act(() => h.getStore().clearAllData());
    addExpense(h, "5.00", "Yeni başlangıç");
    expect((await push(h)).pushed).toBe(false);
    expect(attentionBar()).toContain('data-attention-state="cleared"');

    await act(async () => { h.getBackup().handleDriveBackup(); });
    await waitUntil(() => drive.getPostCount() === 1 && !h.getBackup().isBusy);
    expect(drive.files.has(BASE_ID)).toBe(true);
    expect(attentionBar()).toBe("");

    addExpense(h, "6.00", "Sonraki kayıt");
    expect((await push(h)).pushed).toBe(true);
    expect(drive.getPostCount()).toBe(2);
  });

  it("temizleme yapılmadan son kayıt silinirse otomatik yedek bugünkü gibi çalışır", async () => {
    const { drive, h } = await startSyncedDevice();
    act(() => h.getStore().removeCashflow("cf-temizle"));
    window.localStorage.removeItem("kendi_rotan_drive_write_brake_until_ms");
    expect((await push(h)).pushed).toBe(true);
    expect(drive.getPostCount()).toBe(1);
  });

  it("Drive tabanı olmayan cihazda yeni kayıt temizleme işaretini kaldırır", async () => {
    const h = mountFullHarness(cleanups, makeBranchState("tabansiz", "10.00"));
    act(() => h.getStore().clearAllData());
    expect(readDriveSyncMeta().clearedLocalDataAt).not.toBeNull();
    addExpense(h, "5.00", "Yeni");
    await waitUntil(() => readDriveSyncMeta().clearedLocalDataAt === null);
  });

  it("J6: kayıtlı Drive sürümü olmayan temizlenmiş cihazda Drive doluysa 0 gönderim, Drive boşsa ilk yedek gider", async () => {
    const remoteState = makeBranchState("uzak-j6", "444.00");
    const env = await createBackupEnvelope(remoteState, {
      driveChain: { fileId: "j6_remote_1", parentFileId: null, parentChecksumSha256: null },
    });
    const driveFull = setupFakeDrive([
      {
        id: "j6_remote_1",
        name: "kendi-rotan-yedek-v-j6_remote_1.json",
        modifiedTime: "2026-12-20T09:00:00.000Z",
        body: serializeBackupEnvelope(env),
      },
    ]);
    writeDriveAutoSyncEnabled(true);
    const hFull = mountFullHarness(cleanups, makeBranchState("j6-a", "25.00"));
    await waitUntil(() => hFull.getStore().hydrated && !hFull.getSync().isAutoSyncing);
    act(() => hFull.getStore().clearAllData());
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBeNull();

    // (a) FIRE değişir
    act(() => hFull.getStore().updateFireSettings({ annualExpense: "810000" }));
    expect((await push(hFull)).pushed).toBe(false);
    // (b) gider eklenir
    addExpense(hFull, "19.00", "J6 gider");
    await waitUntil(() => readDriveSyncMeta().clearedLocalDataAt === null);
    expect((await push(hFull)).pushed).toBe(false);
    expect(driveFull.getPostCount()).toBe(0);
    expect([...driveFull.files.keys()]).toEqual(["j6_remote_1"]);

    // (c) Drive boş, gider eklenir → ilk yedek gider
    hFull.unmount();
    vi.restoreAllMocks();
    resetDriveTestEnv();
    const driveEmpty = setupFakeDrive([]);
    writeDriveAutoSyncEnabled(true);
    const hEmpty = mountFullHarness(cleanups, makeBranchState("j6-c", "30.00"));
    await waitUntil(() => hEmpty.getStore().hydrated && !hEmpty.getSync().isAutoSyncing);
    act(() => hEmpty.getStore().clearAllData());
    addExpense(hEmpty, "22.00", "J6 ilk yedek");
    await waitUntil(() => readDriveSyncMeta().clearedLocalDataAt === null);
    expect((await push(hEmpty)).pushed).toBe(true);
    expect(driveEmpty.getPostCount()).toBe(1);
  });

  it("J10: temizlenmiş cihazda yalnız FIRE değişince elle yedek reddedilir, üst çubuk önce kayıt eklemeyi söyler; gider eklenince gönderir", async () => {
    const { drive, h } = await startSyncedDevice();
    act(() => h.getStore().clearAllData());
    act(() => h.getStore().updateFireSettings({ annualExpense: "900000" }));
    expect(hasManualBackupableRecords(h.getStore().state)).toBe(false);

    const barBefore = attentionBar(hasManualBackupableRecords(h.getStore().state));
    expect(barBefore).toContain('data-attention-state="cleared"');
    expect(barBefore).toContain("önce bir kayıt ekleyin");
    expect(barBefore).toContain("Google Drive&#x27;a Yedekle");

    await act(async () => { h.getBackup().handleDriveBackup(); });
    await waitUntil(() => !h.getBackup().isBusy && Boolean(h.getBackup().errorMsg));
    expect(drive.getPostCount()).toBe(0);
    expect(readDriveSyncMeta().clearedLocalDataAt).not.toBeNull();

    const barAfterReject = attentionBar(hasManualBackupableRecords(h.getStore().state));
    expect(barAfterReject).toContain('data-attention-state="cleared"');
    expect(barAfterReject).toContain("önce bir kayıt ekleyin");

    addExpense(h, "33.00", "J10 gider");
    expect(hasManualBackupableRecords(h.getStore().state)).toBe(true);
    const barWithRecord = attentionBar(hasManualBackupableRecords(h.getStore().state));
    expect(barWithRecord).toContain("Google Drive&#x27;a Yedekle");
    expect(barWithRecord).not.toContain("önce bir kayıt ekleyin");

    await act(async () => { h.getBackup().handleDriveBackup(); });
    await waitUntil(() => drive.getPostCount() === 1 && !h.getBackup().isBusy);
    expect(readDriveSyncMeta().clearedLocalDataAt).toBeNull();
  });
});
