// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveConflictCopyList } from "@/components/backup/DriveConflictCopyList";
import { DriveContinuePromptCard } from "@/components/backup/DriveContinuePromptCard";
import { RestorePreviewConfirmCard } from "@/components/backup/RestorePreviewConfirmCard";
import { runDriveSmartPullCheck } from "@/components/backup/driveAutoSyncEngine";
import { clearDriveSyncTracking, updateDriveSyncMeta, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { confirmPendingRestoreAction } from "@/components/backup/driveConfirmRestoreAction";
import { buildConflictCopyPreview, saveDriveConflictCopy } from "@/components/backup/driveConflictCopy";
import { buildGuardedDrivePreview } from "@/components/backup/driveRestoreGuards";
import {
  lockDriveSessionPassphrase,
  unlockDriveSessionPassphrase,
} from "@/components/backup/driveSessionMemory";
import { DriveSyncAttentionBar } from "@/components/dashboard/DriveSyncAttentionBar";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  createBackupEnvelope,
  serializeBackupEnvelope,
  summarizeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";
import {
  addExpense,
  buildForkFixture,
  makeBranchState,
  mountFullHarness,
  resetDriveTestEnv,
  setupFakeDrive,
  waitUntil,
} from "./helpers/driveDalTestHarness";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mountedRoots: Array<{ host: HTMLDivElement; root: Root }> = [];
const mountedCleanups: Array<() => void> = [];

function mountEl(el: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push({ host, root });
  act(() => { root.render(el); });
  return { host, root };
}

function makeL1Device(): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "11111111-1111-4111-8111-111111111111",
    cashflows: [
      { id: "cf-ortak", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "10.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Ortak" },
      { id: "cf-cihaz", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "12.00", currency: "TRY", flowDate: "2026-12-02", isRecurring: false, note: "Yalnız Cihaz" },
      { id: "cf-kira", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "20000.00", currency: "TRY", flowDate: "2026-12-03", isRecurring: false, note: "Kira" },
    ],
  };
}

function makeL1Backup(): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "22222222-2222-4222-8222-222222222222",
    cashflows: [
      { id: "cf-ortak", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "10.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Ortak" },
      { id: "cf-yedek", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "14.00", currency: "TRY", flowDate: "2026-12-04", isRecurring: false, note: "Yalnız Yedek" },
      { id: "cf-kira", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "22000.00", currency: "TRY", flowDate: "2026-12-03", isRecurring: false, note: "Kira" },
    ],
  };
}

beforeEach(resetDriveTestEnv);
afterEach(() => {
  while (mountedCleanups.length > 0) mountedCleanups.pop()?.();
  while (mountedRoots.length > 0) {
    const item = mountedRoots.pop()!;
    act(() => { item.root.unmount(); });
    item.host.remove();
  }
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("KR-DRIVE-FARK-01 — Önizleme, Soru Kartı, Şifreli Kilit, Uyarı ve Canlı Yenileme (L2, L5, L6, L12, L13, L15)", () => {
  it("L2: beş önizleme yolunda aynı fark listesi oluşur; vazgeçince veri bayt bayt aynı ve 0 POST", async () => {
    const device = makeL1Device();
    const backup = makeL1Backup();
    const backupEnv = await createBackupEnvelope(backup);
    const fx = await buildForkFixture();
    const drive = setupFakeDrive([fx.toFile("f_l2_1", "2026-12-20T09:00:00.000Z", backupEnv)]);
    writeDriveAutoSyncEnabled(true);

    const h = mountFullHarness(mountedCleanups, device, { renderCard: true });
    await waitUntil(() => h.getStore().hydrated);
    const rawBefore = window.localStorage.getItem(STORAGE_KEY);

    // 1) Dosya onizleme yolu (gercek file input uzerinden)
    const file = new File([serializeBackupEnvelope(backupEnv)], "l1.json", { type: "application/json" });
    const fileInput = h.host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
    Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
    act(() => { fileInput.dispatchEvent(new Event("change", { bubbles: true })); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    expect(h.host.querySelector('[data-testid="restore-diff-group-added"]')?.textContent).toContain("Yalnız Yedek");
    expect(h.host.querySelector('[data-testid="restore-diff-group-removed"]')?.textContent).toContain("Yalnız Cihaz");
    expect(h.host.querySelector('[data-testid="restore-diff-group-changed"]')?.textContent).toContain("Kira");
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-cancel-btn"]')?.click(); });

    // 2) Cihaz kopyasi onizleme yolu
    saveDriveConflictCopy(backup);
    const copyPreview = await buildConflictCopyPreview(device);
    expect(copyPreview).not.toBeNull();
    const { host: copyHost } = mountEl(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(RestorePreviewConfirmCard, { preview: copyPreview!, currentState: device, onConfirm: vi.fn(), onCancel: vi.fn() })),
    );
    expect(copyHost.querySelector('[data-testid="restore-diff-group-added"]')?.textContent).toContain("Yalnız Yedek");
    expect(copyHost.querySelector('[data-testid="restore-diff-group-removed"]')?.textContent).toContain("Yalnız Cihaz");
    expect(copyHost.querySelector('[data-testid="restore-diff-group-changed"]')?.textContent).toContain("Kira");

    // 3) Drive geri yukleme / surum secimi / yeni yedek onizlemesi
    const drivePreview = buildGuardedDrivePreview({
      envelope: backupEnv, liveState: device, remoteFileId: "f_l2_1",
      remoteModifiedTime: "2026-12-20T09:00:00.000Z", remoteChecksum: backupEnv.checksumSha256, syncedContentFingerprint: null,
    });
    const { host: driveHost } = mountEl(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(RestorePreviewConfirmCard, { preview: drivePreview, currentState: device, onConfirm: vi.fn(), onCancel: vi.fn() })),
    );
    expect(driveHost.querySelector('[data-testid="restore-diff-group-added"]')?.textContent).toContain("Yalnız Yedek");
    expect(driveHost.querySelector('[data-testid="restore-diff-group-removed"]')?.textContent).toContain("Yalnız Cihaz");
    expect(driveHost.querySelector('[data-testid="restore-diff-group-changed"]')?.textContent).toContain("Kira");

    // Vazgecince veri bayt bayt ayni ve 0 POST
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawBefore);
    expect(drive.getPostCount()).toBe(0);
  });

  it("L5: soru kartında üç grup görünür; Drive seçilince kart ne dediyse o olur; cihaz seçilince Drive sürümü durur", async () => {
    const device = makeL1Device();
    const remote = makeL1Backup();
    const baseState = makeBranchState("BASE", "5.00");
    const baseEnv = await createBackupEnvelope(baseState, {
      driveChain: { fileId: "f_base_l5", parentFileId: null, parentChecksumSha256: null },
    });
    const remoteEnv = await createBackupEnvelope(remote, {
      driveChain: { fileId: "f_remote_l5", parentFileId: "f_base_l5", parentChecksumSha256: baseEnv.checksumSha256 },
    });
    const fx = await buildForkFixture();
    setupFakeDrive([
      fx.toFile("f_base_l5", "2026-12-19T10:00:00.000Z", baseEnv),
      fx.toFile("f_remote_l5", "2026-12-20T10:00:00.000Z", remoteEnv),
    ]);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-20T09:50:00.000Z",
      localUpdatedAt: "2026-12-20T09:50:00.000Z",
      lastKnownRemoteFileId: "f_base_l5",
      lastKnownRemoteModifiedAt: "2026-12-19T10:00:00.000Z",
      lastSyncedRemoteChecksum: baseEnv.checksumSha256,
    });

    const h = mountFullHarness(mountedCleanups, device);
    await waitUntil(() => h.getStore().hydrated);
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    await waitUntil(() => h.getSync().pendingContinuePrompt?.remoteFileId === "f_remote_l5");
    const prompt = h.getSync().pendingContinuePrompt!;
    expect(prompt.remoteEnvelope).not.toBeNull();

    // Soru kartinda uc grup ve zorunlu aciklama metni
    const { host: cardHost } = mountEl(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(DriveContinuePromptCard, {
        prompt, currentState: device, autoLoadedUndo: null, busy: false,
        onAcceptRemote: vi.fn(), onAcceptDevice: vi.fn(), onDismissPrompt: vi.fn(), onUndoAutoLoad: vi.fn(), onDismissUndo: vi.fn(),
      })),
    );
    expect(cardHost.textContent).toContain("Yalnız Drive'da");
    expect(cardHost.textContent).toContain("Yalnız bu cihazda");
    expect(cardHost.textContent).toContain("İkisinde farklı");
    expect(cardHost.textContent).toContain("eski sürüm Drive'da durur");

    // Drive secilince kart ne dediyse o olur
    await act(async () => { await h.getSync().acceptConflictRemote?.(); });
    expect(h.getStore().state.cashflows.map((c) => c.id).sort()).toEqual(["cf-kira", "cf-ortak", "cf-yedek"]);
    expect(h.getStore().state.cashflows.find((c) => c.id === "cf-kira")?.amount).toBe("22000.00");
    h.unmount();

    // Cihaz secilince Drive'daki eski surum durur (silinmez, yeni surum eklenir)
    resetDriveTestEnv();
    vi.restoreAllMocks();
    const remoteEnvB = await createBackupEnvelope(remote, {
      driveChain: { fileId: "f_remote_l5b", parentFileId: "f_base_l5", parentChecksumSha256: baseEnv.checksumSha256 },
    });
    const drive2 = setupFakeDrive([
      fx.toFile("f_base_l5", "2026-12-19T10:00:00.000Z", baseEnv),
      fx.toFile("f_remote_l5b", "2026-12-20T10:00:00.000Z", remoteEnvB),
    ]);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-20T09:50:00.000Z",
      localUpdatedAt: "2026-12-20T09:50:00.000Z",
      lastKnownRemoteFileId: "f_base_l5",
      lastKnownRemoteModifiedAt: "2026-12-19T10:00:00.000Z",
      lastSyncedRemoteChecksum: baseEnv.checksumSha256,
    });
    const h2 = mountFullHarness(mountedCleanups, device);
    await waitUntil(() => h2.getStore().hydrated);
    await act(async () => { await h2.getSync().triggerSmartPullCheck(true); });
    await waitUntil(() => h2.getSync().pendingContinuePrompt?.remoteFileId === "f_remote_l5b");
    await act(async () => { await h2.getSync().acceptConflictDevice?.(); });
    expect(drive2.files.has("f_remote_l5b")).toBe(true);
    expect(drive2.getPostCount()).toBe(1);
  });

  it("L6: şifreli yedekte kilitliyken kart yok; açılınca doğru fark; kilit veya hesap değişiminde içerik kalkar", async () => {
    const device = makeL1Device();
    const remote = makeL1Backup();
    const passphrase = "StrongDrivePassword2026!";
    const fastKdf = { memoryKiB: 16384, iterations: 2, parallelism: 1, hashLength: 32 as const };
    const basePkg = await createEncryptedDriveBackup(makeBranchState("B6", "5.00"), passphrase, {
      driveChain: { fileId: "f_base_l6", parentFileId: null, parentChecksumSha256: null },
      kdfParams: fastKdf,
    });
    const encPkg = await createEncryptedDriveBackup(remote, passphrase, {
      driveChain: { fileId: "f_enc_l6", parentFileId: "f_base_l6", parentChecksumSha256: basePkg.integritySha256 },
      kdfParams: fastKdf,
    });
    setupFakeDrive([
      {
        id: "f_base_l6",
        name: "kendi-rotan-yedek-v-f_base_l6.json",
        modifiedTime: "2026-12-19T10:00:00.000Z",
        body: JSON.stringify(basePkg),
      },
      {
        id: "f_enc_l6",
        name: "kendi-rotan-yedek-v-f_enc_l6.json",
        modifiedTime: "2026-12-20T11:00:00.000Z",
        body: JSON.stringify(encPkg),
      },
    ]);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-20T10:50:00.000Z",
      localUpdatedAt: "2026-12-20T10:50:00.000Z",
      lastKnownRemoteFileId: "f_base_l6",
      lastKnownRemoteModifiedAt: "2026-12-19T10:00:00.000Z",
      lastSyncedRemoteChecksum: basePkg.integritySha256,
      e2eeEnabled: true,
    });

    // Kilitliyken soru karti cikmaz
    const h = mountFullHarness(mountedCleanups, device);
    await waitUntil(() => h.getStore().hydrated);
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    expect(h.getSync().pendingContinuePrompt).toBeNull();

    // Parola acilinca soru karti cozulmus envelope ile cikar
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    const pullOutcome = await runDriveSmartPullCheck(h.getStore().state);
    expect(pullOutcome.status).toBe("ask_conflict");
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    await waitUntil(() => h.getSync().pendingContinuePrompt?.remoteFileId === "f_enc_l6");
    expect(h.getSync().pendingContinuePrompt?.remoteEnvelope).not.toBeNull();

    // Kart acikken yeniden kilitlenince cozulmus icerik ekrandan ve bellekten kalkar
    act(() => { lockDriveSessionPassphrase(); });
    await waitUntil(() => h.getSync().pendingContinuePrompt === null);
    expect(h.getSync().pendingContinuePrompt).toBeNull();

    // Hesap degisiminde (syncSessionEpoch artinca) acik Drive onizlemesi de kalkar
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    await waitUntil(() => h.getSync().pendingContinuePrompt?.remoteFileId === "f_enc_l6");
    act(() => { updateDriveSyncMeta({ syncSessionEpoch: 99 }); });
    await waitUntil(() => h.getSync().pendingContinuePrompt === null);
  });

  it("L15: önizleme ve soru kartı açıkken gider eklenince liste yenilenir; eski snapshot ile onay geçmez", async () => {
    const device = makeL1Device();
    const backup = makeL1Backup();
    const backupEnv = await createBackupEnvelope(backup);
    const fx = await buildForkFixture();
    setupFakeDrive([fx.toFile("f_l15", "2026-12-20T10:00:00.000Z", backupEnv)]);
    writeDriveAutoSyncEnabled(true);

    const h = mountFullHarness(mountedCleanups, device, { renderCard: true });
    await waitUntil(() => h.getStore().hydrated);

    const file = new File([serializeBackupEnvelope(backupEnv)], "l15.json", { type: "application/json" });
    const fileInput = h.host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
    Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
    act(() => { fileInput.dispatchEvent(new Event("change", { bubbles: true })); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);

    // Eski snapshot'i da ayrica yakala
    act(() => h.getBackup().handleFileSelected(file));
    await waitUntil(() => h.getBackup().pendingRestore?.source === "file");
    const stalePreview = h.getBackup().pendingRestore!;

    // Onizleme acikken cihaza yeni gider eklenir
    addExpense(h, "77.00", "YeniEk77");
    await waitUntil(() =>
      (h.host.querySelector('[data-testid="restore-diff-group-removed"]')?.textContent ?? "").includes("YeniEk77"),
    );

    // Eski (yenilenmemis) preview nesnesiyle onay verilmeye calisilirsa RED edilir
    const onRestoreMock = vi.fn();
    const setErrMock = vi.fn();
    confirmPendingRestoreAction(stalePreview, {
      onRestoreRef: { current: onRestoreMock },
      autoSyncRef: { current: h.getSync() },
      setPendingRestore: vi.fn(),
      setErrorMsg: setErrMock,
      setLastDriveBackupAt: vi.fn(),
      showToast: vi.fn(),
      updateLocalMeta: vi.fn(),
    });
    expect(onRestoreMock).not.toHaveBeenCalled();
    expect(setErrMock).toHaveBeenCalled();
  });

  it("L12 + L13 + Madde 8: gizlilik modu ****, 200 satırda ilk 5 + Tümünü göster, kopya metni ve üst uyarı", async () => {
    const device = createDefaultState();
    const manyCashflows = Array.from({ length: 200 }, (_, i) => ({
      id: `cf-m-${i + 1}`,
      flowType: "VARIABLE_EXPENSE" as const,
      category: "FOOD",
      amount: `${100 + i}.00`,
      currency: "TRY" as const,
      flowDate: "2026-12-15",
      isRecurring: false,
      note: `Kalem ${i + 1}`,
    }));
    const env200 = await createBackupEnvelope({ ...device, cashflows: manyCashflows });
    const preview = {
      source: "file" as const,
      fileName: "200.json",
      envelope: env200,
      summary: summarizeBackupEnvelope(env200),
    };

    const { host: privHost } = mountEl(
      createElement(PrivacyProvider, { defaultPrivate: true }, createElement(RestorePreviewConfirmCard, { preview, currentState: device, onConfirm: vi.fn(), onCancel: vi.fn() })),
    );
    expect(privHost.querySelectorAll('[data-testid="restore-diff-row"]')).toHaveLength(5);
    expect(privHost.textContent).toContain("****");
    expect(privHost.textContent).not.toContain("100,00");
    const toggleBtn = privHost.querySelector<HTMLButtonElement>('[data-testid="restore-diff-toggle-added"]')!;
    expect(toggleBtn.textContent).toContain("Tümünü göster (200)");
    act(() => { toggleBtn.click(); });
    expect(privHost.querySelectorAll('[data-testid="restore-diff-row"]')).toHaveLength(200);

    // Madde 8: kopya satiri aciklamasi
    const { host: copyListHost } = mountEl(
      createElement(DriveConflictCopyList, {
        conflictCopies: [
          { id: "c1", savedAt: "2026-12-20T10:00:00.000Z", reason: "conflict_remote_load", state: makeBranchState("A", "50.00") },
        ],
        disabled: false,
        onPreview: vi.fn(),
      }),
    );
    expect(copyListHost.textContent).toContain("Drive'daki sürüm yüklenmeden önce");
    expect(copyListHost.textContent).toContain("Son 3 kopya yalnız bu cihazda saklanır; yer dolarsa eskiler önce silinir");

    // L13: soru acik ve son yedek hatali -> yalniz soruya yonlendirme; kapaninca hata uyarisi doner
    const errMeta = {
      dirtyAt: "2026-12-20T10:00:00.000Z",
      localUpdatedAt: "2026-12-20T10:00:00.000Z",
      lastAutoSyncAt: null,
      lastKnownRemoteModifiedAt: null,
      lastSyncErrorAt: "2026-12-20T10:01:00.000Z",
      sessionNeedsRefresh: false,
    };
    const { host: barHost, root: barRoot } = mountEl(
      createElement(DriveSyncAttentionBar, { autoSyncEnabled: true, isAutoSyncing: false, syncMeta: errMeta, hasOpenContinuePrompt: true, onOpenBackupSettings: vi.fn() }),
    );
    expect(barHost.textContent).not.toContain("Son Google Drive yedeklemesi tamamlanamadı");
    expect(barHost.textContent).toContain("Seçim Kartına Git");

    act(() => {
      barRoot.render(createElement(DriveSyncAttentionBar, { autoSyncEnabled: true, isAutoSyncing: false, syncMeta: errMeta, hasOpenContinuePrompt: false, onOpenBackupSettings: vi.fn() }));
    });
    expect(barHost.textContent).toContain("Son Google Drive yedeklemesi tamamlanamadı");
  });
});
