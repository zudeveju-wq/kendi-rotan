// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { clearDriveSyncTracking, clearDriveWriteBrake, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { runManualDriveBackupWithToken, runManualDriveRestoreWithToken } from "@/components/backup/driveManualBackupActions";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";

const EXPECTED_LOCKED_BACKUP_MSG =
  "Kayıtlı verileriniz okunamadığı için yedek alınamıyor; önce bir yedeği geri yükleyin.";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  loadGoogleIdentityScript: vi.fn(async () => undefined),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  authorizeGoogleDrive: vi.fn(async () => ({ status: "token", accessToken: "mock-token" })),
  generateDriveBackupFileId: vi.fn(async () => "gen-file-id-ek6"),
  uploadBackupToDrive: vi.fn(async () => ({ id: "f-ek6", modifiedTime: "2026-12-19T18:00:00.000Z" })),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  downloadBackupFromDrive: vi.fn(),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

vi.mock("@/lib/backup/fileBackup", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/backup/fileBackup")>();
  return {
    ...actual,
    exportBackupToFile: vi.fn(async () => ({ status: "downloaded" as const, fileName: "yedek.json" })),
  };
});

import * as fileBackup from "@/lib/backup/fileBackup";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function buildCorruptRaw() {
  const base = createDefaultState();
  const parsedObj = {
    ...base, version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
    holdings: [], recurringTemplates: [],
    cashflows: [
      { id: "cf-bozuk-1", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "18000.00", currency: "TRY", flowDate: "2026-12-05", isRecurring: "false" },
    ],
  };
  return JSON.stringify(parsedObj);
}

function buildValidRealState(note = "Gecerli Kayit B"): StoredAppState {
  const base = createDefaultState();
  return {
    ...base, version: 1, isDemoData: false, deviceId: "22222222-2222-4222-8222-222222222222", usdTryRate: "35.00",
    holdings: [], recurringTemplates: [],
    cashflows: [{ id: "cf-valid-b", flowType: "INCOME", category: "SALARY", amount: "60000.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note }],
  };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

describe("KR-FIN-AY-01-EK6 · Sekmeler Arası Güvenlik, Çakışan Kimlik ve Kilitli Yedek Testleri (T26–T30)", () => {
  const roots: Root[] = [];

  function mountHarness(options?: { withBackupCard?: boolean }) {
    let latestStore!: ReturnType<typeof usePortfolioStore>;
    let latestFeedback!: ReturnType<typeof useDashboardFeedbackActions>;
    let latestBackup: ReturnType<typeof useDriveAndFileBackup> | null = null;
    const toasts: Array<{ message: string; tone?: string }> = [];

    function Harness() {
      const store = usePortfolioStore();
      const showToast = React.useCallback((message: string, tone?: string) => { toasts.push({ message, tone }); }, []);
      const feedback = useDashboardFeedbackActions(store, showToast);
      const drive = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked, onRestoreState: feedback.restoreState, active: false,
      });
      const backup = useDriveAndFileBackup(store.state, feedback.restoreState, drive, store.storageProtectionLocked);
      latestStore = store; latestFeedback = feedback; latestBackup = backup;
      return options?.withBackupCard
        ? React.createElement(DriveAndFileBackupCard, {
            state: store.state, onRestoreState: feedback.restoreState,
            driveAutoSync: drive, storageProtectionLocked: store.storageProtectionLocked,
          })
        : null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => { root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness))); });
    return { host, get store() { return latestStore; }, get feedback() { return latestFeedback; }, get backup() { return latestBackup!; }, toasts };
  }

  beforeEach(() => {
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearDriveWriteBrake();
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ ok: true, usdTryRate: "38.50", eurTryRate: "41.20", updatedAt: "2026-12-19T18:00:00.000Z", prices: {} }),
    }));
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) { await act(async () => { root.unmount(); }); }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("T26 (F18): A'da bekleyen demo sorusu B'nin geçerli yedeği benimsenince iptal olur ve onaylansa bile B'nin verisini silmez", async () => {
    const tabA = mountHarness();
    const tabB = mountHarness();
    await flushMicrotasks();
    expect(tabA.store.isDemoData).toBe(true);

    act(() => {
      tabA.feedback.addCashflow({
        flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "450.00", currency: "TRY", flowDate: "2026-12-12", note: "A Demo Bekleyen",
      });
    });
    expect(tabA.feedback.demoConfirmOpen).toBe(true);
    const staleConfirmCleanStart = tabA.feedback.confirmCleanStart;

    let restoredB = false;
    act(() => { restoredB = tabB.store.restoreState(buildValidRealState("B Gercek Maas")); });
    await flushMicrotasks();
    expect(restoredB).toBe(true);
    const rawFromB = window.localStorage.getItem(STORAGE_KEY) as string;

    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: rawFromB })); });
    await flushMicrotasks();

    expect(tabA.store.isDemoData).toBe(false);
    expect(tabA.feedback.demoConfirmOpen).toBe(false);

    // Eski referansla bile "temizle" tetiklense B'nin gerçek kaydı silinmez ve Türkçe bilgi gösterilir
    act(() => { staleConfirmCleanStart(); });
    await flushMicrotasks();

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawFromB);
    expect(tabA.store.state.cashflows).toHaveLength(1);
    expect(tabA.store.state.cashflows[0]?.note).toBe("B Gercek Maas");
    expect(tabA.toasts.some((t) => t.message === "Veriler başka bir sekmede güncellendi; işlem iptal edildi.")).toBe(true);
  });

  it("T27 (F20): A'da portföy silme geri alma kaydı varken B'nin kaydı benimsenince geri alma sıfırlanır", async () => {
    const initialA = buildValidRealState("A Baslangic");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initialA));

    const tabA = mountHarness();
    const tabB = mountHarness();
    await flushMicrotasks();

    let createdId = "";
    act(() => { createdId = tabA.store.createPortfolio("Silinecek Portfoy").id; });
    await flushMicrotasks();
    act(() => { tabA.store.deletePortfolio(createdId, undefined, { deleteHoldings: true }); });
    await flushMicrotasks();
    expect(tabA.store.lastUndo).not.toBeNull();
    expect(tabA.store.lastUndo?.kind).toBe("portfolioAction");

    const stateB = buildValidRealState("B Yeni Gercek Kayit");
    act(() => { tabB.store.restoreState(stateB); });
    await flushMicrotasks();
    const rawFromB = window.localStorage.getItem(STORAGE_KEY) as string;

    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: rawFromB })); });
    await flushMicrotasks();

    expect(tabA.store.lastUndo).toBeNull();
    act(() => { tabA.store.undoLastDelete(); });
    await flushMicrotasks();

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawFromB);
    expect(tabA.store.state.cashflows[0]?.note).toBe("B Yeni Gercek Kayit");
    expect((tabA.store.state.portfolios ?? []).some((p) => p.name === "Silinecek Portfoy")).toBe(false);
  });

  it("T28 (F21): kırpılınca çakışan kimlikli yedek reddedilir, mevcut veri ve kilit korunur; tek boşluklu kimlik kabul edilir", async () => {
    const corruptRaw = buildCorruptRaw();
    window.localStorage.setItem(STORAGE_KEY, corruptRaw);

    const mounted = mountHarness();
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(true);

    const collidingBackup: Partial<StoredAppState> = {
      ...buildValidRealState(),
      cashflows: [
        { id: " cf-a ", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "15000.00", currency: "TRY", flowDate: "2026-02-10", isRecurring: false },
        { id: "cf-a", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "14000.00", currency: "TRY", flowDate: "2026-01-10", isRecurring: false },
      ],
    };

    let restoredColliding = true;
    act(() => { restoredColliding = mounted.feedback.restoreState(collidingBackup); });
    await flushMicrotasks();

    expect(restoredColliding).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(corruptRaw);
    expect(mounted.store.storageProtectionLocked).toBe(true);
    expect(mounted.toasts.at(-1)?.message).toContain("çakışıyor");

    // Çakışmasız, boşluklu tek kimlik kabul edilir
    const paddedSoloBackup: Partial<StoredAppState> = {
      ...buildValidRealState(),
      cashflows: [
        { id: " cf-tekil ", flowType: "INCOME", category: "SALARY", amount: "52000.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Tekil Bosluklu" },
      ],
    };
    let restoredSolo = false;
    act(() => { restoredSolo = mounted.feedback.restoreState(paddedSoloBackup); });
    await flushMicrotasks();

    expect(restoredSolo).toBe(true);
    expect(mounted.store.storageProtectionLocked).toBe(false);
    expect(mounted.store.state.cashflows.some((c) => c.note === "Tekil Bosluklu")).toBe(true);
  });

  it("T29 (F19): gönderim hazırlığı beklerken kilit açılırsa uploadBackupToDrive çağrılmaz ve pausedReason storage_protection_locked olur", async () => {
    const validState = buildValidRealState("Drive Push Test");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(validState));
    writeDriveAutoSyncEnabled(true);

    let lockedNow = false;
    let resolveInspect!: (value: { kind: "empty" }) => void;
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockImplementationOnce(
      () => new Promise((resolve) => { resolveInspect = resolve; }),
    );

    const pushPromise = runDriveAutoPush(validState, "mock-token", {
      storageProtectionLocked: false,
      isStorageProtectionLocked: () => lockedNow,
    });
    await flushMicrotasks(4);

    // Hazırlık sürerken kilit açılır
    lockedNow = true;
    resolveInspect({ kind: "empty" });
    const result = await pushPromise;

    expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();
    expect(result.pushed).toBe(false);
    expect(result.pausedReason).toBe("storage_protection_locked");
  });

  it("T30 (F22): kilitliyken elle Drive yedeği ve dosyaya dışa aktarma engellenir; Drive ve dosyadan geri yükleme çalışır", async () => {
    const corruptRaw = buildCorruptRaw();
    window.localStorage.setItem(STORAGE_KEY, corruptRaw);

    const mounted = mountHarness({ withBackupCard: true });
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(true);

    // Kilitliyken belleğe gider eklenince isDemoData: false olur ama kilit devam eder
    act(() => {
      mounted.store.addCashflow({
        flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "320.00", currency: "TRY", flowDate: "2026-12-19", note: "Kilitli Bellek Gideri",
      });
    });
    await flushMicrotasks();
    expect(mounted.store.isDemoData).toBe(false);
    expect(mounted.store.storageProtectionLocked).toBe(true);

    // UI düğmeleri devre dışı ve Türkçe neden görünür; geri yükleme düğmeleri açık
    const driveBackupBtn = mounted.host.querySelector('[data-testid="drive-backup-btn"]') as HTMLButtonElement;
    const fileExportBtn = mounted.host.querySelector('[data-testid="file-backup-export-btn"]') as HTMLButtonElement;
    const driveRestoreBtn = mounted.host.querySelector('[data-testid="drive-restore-btn"]') as HTMLButtonElement;
    const fileImportBtn = mounted.host.querySelector('[data-testid="file-backup-import-btn"]') as HTMLButtonElement;
    expect(driveBackupBtn.disabled).toBe(true);
    expect(fileExportBtn.disabled).toBe(true);
    expect(driveRestoreBtn.disabled).toBe(false);
    expect(fileImportBtn.disabled).toBe(false);
    expect(mounted.host.textContent).toContain(EXPECTED_LOCKED_BACKUP_MSG);

    // Fail-closed: eylem fonksiyonları doğrudan çağrılsa da yedek yükleme/indirme yapmaz
    const directErrors: string[] = [];
    const buildDeps = (state: StoredAppState) => ({
      stateRef: { current: state }, onRestoreRef: { current: mounted.feedback.restoreState },
      autoSyncRef: { current: mounted.backup.autoSync }, isStorageProtectionLocked: () => mounted.store.storageProtectionLocked,
      resolveEffectivePassphrase: () => "", setBusyAction: vi.fn(),
      setErrorMsg: (m: string | null) => { if (m) directErrors.push(m); },
      setPendingRestore: vi.fn(), setLastDriveBackupAt: vi.fn(), setPassphraseOpen: vi.fn(),
      setConflictBranches: vi.fn(), setPreviousVersions: vi.fn(), showToast: vi.fn(),
    });
    await act(async () => {
      await runManualDriveBackupWithToken("mock-token", buildDeps(mounted.store.state));
      mounted.backup.handleFileExport();
    });
    await flushMicrotasks();

    expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();
    expect(fileBackup.exportBackupToFile).not.toHaveBeenCalled();
    expect(directErrors).toContain(EXPECTED_LOCKED_BACKUP_MSG);
    expect(mounted.backup.errorMsg).toBe(EXPECTED_LOCKED_BACKUP_MSG);

    // Kilitliyken Drive'dan geri yükleme çalışır
    const driveValidState = buildValidRealState("Drive Yedek Kurtarma");
    const driveEnvelope = await createBackupEnvelope(driveValidState);
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValueOnce({
      kind: "plaintext_v1",
      metadata: { id: "remote-1", name: "kendi-rotan-backup.json", modifiedTime: "2026-12-19T17:00:00.000Z" },
      checksumSha256: driveEnvelope.checksumSha256,
      previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValueOnce(driveEnvelope);

    await act(async () => {
      await runManualDriveRestoreWithToken("mock-token", buildDeps(createDefaultState()));
    });
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(false);
    expect(mounted.store.state.cashflows.some((c) => c.note === "Drive Yedek Kurtarma")).toBe(true);

    // Yeniden kilitleyip dosyadan geri yüklemenin de çalıştığını doğrula
    window.localStorage.setItem(STORAGE_KEY, corruptRaw);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: corruptRaw })); });
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(true);

    const fileValidState = buildValidRealState("Dosya Yedek Kurtarma");
    const fileEnvelope = await createBackupEnvelope(fileValidState);
    const jsonText = serializeBackupEnvelope(fileEnvelope);
    const mockFile = { name: "yedek.json", size: jsonText.length, text: async () => jsonText } as unknown as File;

    act(() => { mounted.backup.handleFileSelected(mockFile); });
    await vi.waitFor(() => { expect(mounted.backup.pendingRestore).not.toBeNull(); });
    act(() => { mounted.backup.handleConfirmRestore(); });
    await flushMicrotasks();

    expect(mounted.store.storageProtectionLocked).toBe(false);
    expect(mounted.store.state.cashflows.some((c) => c.note === "Dosya Yedek Kurtarma")).toBe(true);
  });
});
