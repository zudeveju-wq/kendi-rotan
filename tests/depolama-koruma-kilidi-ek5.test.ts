// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canAutoPushState, runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { clearDriveSyncTracking, clearDriveWriteBrake, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { writeStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { validateRecurringTemplateLinks } from "@/core/finance";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  generateDriveBackupFileId: vi.fn(async () => "gen-file-id-1"),
  uploadBackupToDrive: vi.fn(async () => ({ id: "f1", modifiedTime: "2026-12-19T12:00:00.000Z" })),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function buildCorruptRaw(kind: "isRecurring" | "recPrefix" = "isRecurring") {
  const base = createDefaultState();
  const badCashflow =
    kind === "recPrefix"
      ? { id: "rec:manual-bozuk-1", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "18000.00", currency: "TRY", flowDate: "2026-12-05", isRecurring: false }
      : { id: "cf-gider-bozuk-1", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "18000.00", currency: "TRY", flowDate: "2026-12-05", isRecurring: "false" };
  const parsedObj = {
    ...base, version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00", holdings: [], recurringTemplates: [],
    cashflows: [{ id: "cf-maas-1", flowType: "INCOME", category: "SALARY", amount: "45000.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false }, badCashflow],
  };
  return { raw: JSON.stringify(parsedObj), parsedObj };
}

function buildValidRealState(note = "Gecerli Maas"): StoredAppState {
  const base = createDefaultState();
  return {
    ...base, version: 1, isDemoData: false, deviceId: "22222222-2222-4222-8222-222222222222", usdTryRate: "35.00", holdings: [], recurringTemplates: [],
    cashflows: [{ id: "cf-valid-maas", flowType: "INCOME", category: "SALARY", amount: "45000.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note }],
  };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

describe("KR-FIN-AY-01-EK5 · Kilit Sertleştirme ve Geri Okuma Testleri (T21–T25)", () => {
  const roots: Root[] = [];

  function mountDashboardStore(options?: { withDrive?: boolean }) {
    let latestStore!: ReturnType<typeof usePortfolioStore>;
    let latestFeedback!: ReturnType<typeof useDashboardFeedbackActions>;
    let latestDrive: ReturnType<typeof useDriveAutoSync> | null = null;
    const toasts: Array<{ message: string; tone?: string }> = [];

    function Harness() {
      const store = usePortfolioStore();
      const showToast = React.useCallback((message: string, tone?: string) => { toasts.push({ message, tone }); }, []);
      const feedback = useDashboardFeedbackActions(store, showToast);
      const drive = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked, onRestoreState: feedback.restoreState, active: Boolean(options?.withDrive),
      });
      latestStore = store; latestFeedback = feedback; latestDrive = drive;
      return null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => { root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness))); });
    return { get store() { return latestStore; }, get feedback() { return latestFeedback; }, get drive() { return latestDrive; }, toasts };
  }

  beforeEach(() => {
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearDriveWriteBrake();
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ ok: true, usdTryRate: "38.50", eurTryRate: "41.20", updatedAt: "2026-12-19T12:00:00.000Z", prices: {} }),
    }));
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) { await act(async () => { root.unmount(); }); }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("T21 (F14): kilitliyken demo sorusunda temizle-ve-başla ham kaydı ezmez ve kilidi açar; Araçlar Tümünü temizle kilidi kaldırır", async () => {
    const { raw } = buildCorruptRaw("isRecurring");
    window.localStorage.setItem(STORAGE_KEY, raw);

    const mounted = mountDashboardStore();
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(true);
    expect(mounted.store.isDemoData).toBe(true);

    act(() => {
      mounted.feedback.addCashflow({
        flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "1250.00", currency: "TRY", flowDate: "2026-12-10", note: "Demo Sonrasi Gider",
      });
    });
    expect(mounted.feedback.demoConfirmOpen).toBe(true);

    act(() => { mounted.feedback.confirmCleanStart(); });
    await flushMicrotasks();

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw);
    expect(mounted.store.storageProtectionLocked).toBe(true);
    expect(mounted.store.state.cashflows.some((c) => c.note === "Demo Sonrasi Gider")).toBe(true);

    act(() => { mounted.store.clearAllData(); });
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).not.toBe(raw);
  });

  it("T22 (F15): açık oturumda depo başka sekmeden okunamayan kayda çevrilirse kilit açılır ve sonraki yazma ham kaydı değiştirmez", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildValidRealState()));

    const mounted = mountDashboardStore();
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(false);

    const { raw: corruptRaw } = buildCorruptRaw("isRecurring");
    window.localStorage.setItem(STORAGE_KEY, corruptRaw);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: corruptRaw })); });
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(true);

    act(() => {
      mounted.store.addCashflow({
        flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "750.00", currency: "TRY", flowDate: "2026-12-14", note: "Oturum Ortasi Gider",
      });
    });
    await flushMicrotasks();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(corruptRaw);
    expect(mounted.store.storageProtectionLocked).toBe(true);
  });

  it("T23 (F16): boşluklu kimlikli çelişkili yedek ve okunamayacak yazma reddedilir; geçerli yedek geri okumadan geçer", async () => {
    const { raw: corruptRaw } = buildCorruptRaw("isRecurring");
    window.localStorage.setItem(STORAGE_KEY, corruptRaw);

    const mounted = mountDashboardStore();
    await flushMicrotasks();
    expect(mounted.store.storageProtectionLocked).toBe(true);

    const trickyBackup: Partial<StoredAppState> = {
      ...buildValidRealState(),
      cashflows: [{ id: " cf-a ", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "15000.00", currency: "TRY", flowDate: "2026-02-10", isRecurring: true }],
      recurringTemplates: [{
        id: "tpl-a", title: "Kira", flowType: "FIXED_EXPENSE", category: "HOUSING", currency: "TRY", dayOfMonth: 10,
        startMonth: "2026-01", endMonth: null, note: "", revisions: [{ effectiveFromMonth: "2026-01", amount: "15000.00" }],
        active: true, firstOccurrenceCashflowId: "cf-a",
      }],
    };

    let restored = true;
    act(() => { restored = mounted.feedback.restoreState(trickyBackup); });
    await flushMicrotasks();

    expect(restored).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(corruptRaw);
    expect(mounted.store.storageProtectionLocked).toBe(true);
    expect(mounted.toasts.at(-1)?.message).toMatch(/çelişkili|uyuşmuyor|doğrulanamad/i);

    // Değişmez ilke 1: writeStoredAppState kendi okuyamadığı metni yazmaz
    const unreadableState: StoredAppState = {
      ...buildValidRealState(),
      cashflows: [{ id: "cf-mismatch", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "15000.00", currency: "TRY", flowDate: "2026-02-10", isRecurring: true }],
      recurringTemplates: [{
        id: "tpl-mismatch", title: "Kira", flowType: "FIXED_EXPENSE", category: "HOUSING", currency: "TRY", dayOfMonth: 10,
        startMonth: "2026-01", endMonth: null, note: "", revisions: [{ effectiveFromMonth: "2026-01", amount: "15000.00" }],
        active: true, firstOccurrenceCashflowId: "cf-mismatch",
      }],
    };
    const writeAttempt = writeStoredAppState(unreadableState, { allowCorruptOverwrite: true });
    expect(writeAttempt.written).toBe(false);
    expect(writeAttempt.blockedUnreadableWrite).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(corruptRaw);

    let validRestored = false;
    act(() => { validRestored = mounted.feedback.restoreState(buildValidRealState("Temiz Yedek")); });
    await flushMicrotasks();
    expect(validRestored).toBe(true);
    expect(mounted.store.storageProtectionLocked).toBe(false);
    expect(mounted.store.state.cashflows.some((c) => c.note === "Temiz Yedek")).toBe(true);
  });

  it("T24 (F17): B sekmesi geçerli yedek yüklese de kilitli A sekmesi Drive'a gönderim yapmaz; kaydı benimseyince kilit kalkar ve bellek B'ye eşitlenir", async () => {
    const { raw: corruptRaw } = buildCorruptRaw("isRecurring");
    window.localStorage.setItem(STORAGE_KEY, corruptRaw);
    writeDriveAutoSyncEnabled(true);

    const tabA = mountDashboardStore({ withDrive: true });
    const tabB = mountDashboardStore();
    await flushMicrotasks();
    expect(tabA.store.storageProtectionLocked).toBe(true);
    expect(tabB.store.storageProtectionLocked).toBe(true);

    act(() => {
      tabA.store.addCashflow({
        flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "999.00", currency: "TRY", flowDate: "2026-12-15", note: "A Sekmesi Gecici Gider",
      });
    });
    await flushMicrotasks();
    expect(tabA.store.state.cashflows.some((c) => c.note === "A Sekmesi Gecici Gider")).toBe(true);

    let restoredByB = false;
    act(() => { restoredByB = tabB.store.restoreState(buildValidRealState("B Sekmesi Yedek")); });
    await flushMicrotasks();
    expect(restoredByB).toBe(true);
    expect(tabB.store.storageProtectionLocked).toBe(false);

    // Depo artık okunabilir olsa da A kilitlidir ve Drive'a gönderim YAPAMAZ
    expect(tabA.store.storageProtectionLocked).toBe(true);
    expect(canAutoPushState(tabA.store.state, { storageProtectionLocked: tabA.store.storageProtectionLocked })).toBe(false);
    const blockedPush = await runDriveAutoPush(tabA.store.state, "mock-token", { storageProtectionLocked: tabA.store.storageProtectionLocked });
    expect(blockedPush.pushed).toBe(false);
    expect(blockedPush.pausedReason).toBe("storage_protection_locked");
    let flushedByHook = true;
    await act(async () => { flushedByHook = await tabA.drive!.flushPendingPushNow("mock-token"); });
    expect(flushedByHook).toBe(false);
    expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();

    // A okunabilir dış kaydı benimseyince kilit kalkar ve belleği B'ye eşitlenir
    const validRawFromB = window.localStorage.getItem(STORAGE_KEY) as string;
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: validRawFromB })); });
    await flushMicrotasks();

    expect(tabA.store.storageProtectionLocked).toBe(false);
    expect(tabA.store.state.cashflows.some((c) => c.note === "B Sekmesi Yedek")).toBe(true);
    expect(tabA.store.state.cashflows.some((c) => c.note === "A Sekmesi Gecici Gider")).toBe(false);
  });

  it("T25 (Grok borcu): manuel rec: önekli bozuk kayıt açılışta birebir korunur, kilit açılır ve ret nedeni rec: önekidir", async () => {
    const { raw, parsedObj } = buildCorruptRaw("recPrefix");
    const validation = validateRecurringTemplateLinks(parsedObj.recurringTemplates, parsedObj.cashflows);
    expect(validation.ok).toBe(false);
    if (!validation.ok) expect(validation.reason).toContain("rec:");

    window.localStorage.setItem(STORAGE_KEY, raw);
    const mounted = mountDashboardStore();
    await flushMicrotasks();

    expect(mounted.store.hydrated).toBe(true);
    expect(mounted.store.pricesReady).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw);
    expect(mounted.store.storageProtectionLocked).toBe(true);
  });
});
