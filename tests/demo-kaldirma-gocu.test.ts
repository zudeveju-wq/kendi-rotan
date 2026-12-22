// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState, writeStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { bumpExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { LEGACY_DEMO_MIGRATION_TOAST } from "@/components/dashboard/demoDataMode";
import { buildSemanticRestoreSignature, computeSemanticStateFingerprint } from "@/components/backup/redirectRestoreFingerprint";
import { canAutoPushState, runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { runConfirmRemotePreview } from "@/components/backup/driveAutoSyncRemoteActions";
import { clearDriveSyncTracking, clearDriveWriteBrake, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { evaluateDriveSyncFreshness } from "@/components/backup/driveSyncFreshness";
import { resolveDriveWriteMode } from "@/lib/backup/driveBackupModePolicy";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createDefaultPortfolio, DEFAULT_PORTFOLIO_ID } from "@/core/finance";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  uploadBackupToDrive: vi.fn(async () => ({ id: "f-1", modifiedTime: "2026-12-21T19:00:00.000Z" })),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// Eski sürümün (isDemoData: false serileştirmeli) bu sabit durum için ürettiği SHA-256 parmak izi
const LEGACY_V1_FINGERPRINT_HEX =
  "21a4af68aa4806b327dfab749467fcebe54efb11c466e746380120cc118579f2";

function makeLegacyDemoRaw(overrides?: Record<string, unknown>): string {
  return JSON.stringify({
    version: 1,
    deviceId: "11111111-1111-4111-8111-111111111111",
    vaultVersion: 3,
    isDemoData: true,
    displayCurrency: "USD",
    usdTryRate: "36.00",
    portfolios: [createDefaultPortfolio()],
    holdings: [
      { id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1", marketValueTry: "120000", costTry: "120000", portfolioId: DEFAULT_PORTFOLIO_ID },
      { id: "h-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY", quantity: "1000", marketValueTry: "320000", costTry: "250000", portfolioId: DEFAULT_PORTFOLIO_ID },
    ],
    cashflows: [
      { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "85000", currency: "TRY", flowDate: "2026-12-15", isRecurring: true },
    ],
    recurringTemplates: [], customCashflowCategories: [], dividends: [],
    besContracts: [], besPendingContributions: [], termDeposits: [], debts: [],
    includeDebtsInNetWorth: true, netWorthSnapshots: [], quickEntries: [],
    fireSettings: { annualExpense: "500000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    ...overrides,
  });
}

function makeRealState(overrides?: Partial<StoredAppState>): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "22222222-2222-4222-8222-222222222222",
    holdings: [
      { id: "h-real-1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY", quantity: "50", marketValueTry: "45000", costTry: "40000", portfolioId: DEFAULT_PORTFOLIO_ID },
    ],
    cashflows: [],
    ...overrides,
  };
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
  };
}

describe("KR-DEMO-KALDIR-01 · Demo kaldırma, güvenli göç ve yazma korumaları (A-P)", () => {
  const roots: Root[] = [];

  function mountStore(opts?: { onDemoMigrated?: () => void; onUnadoptedWriteBlocked?: () => void }) {
    let api!: ReturnType<typeof usePortfolioStore>;
    function Harness() {
      api = usePortfolioStore(opts);
      return null;
    }
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    roots.push(root);
    act(() => { root.render(React.createElement(Harness)); });
    return { get store() { return api; }, unmount: () => act(() => root.unmount()) };
  }

  beforeEach(() => {
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearDriveWriteBrake();
    vi.clearAllMocks();
  });

  afterEach(() => {
    while (roots.length > 0) {
      try { act(() => roots.pop()?.unmount()); } catch { /* unmounted */ }
    }
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("D: Yeni cihazda (boş depo) boş başlangıç üretir, isDemoData alanı yoktur ve bildirim çıkmaz", () => {
    const def = createDefaultState();
    expect(def.holdings).toEqual([]);
    expect(def.cashflows).toEqual([]);
    expect("isDemoData" in def).toBe(false);

    const onDemoMigrated = vi.fn();
    const m = mountStore({ onDemoMigrated });
    expect(m.store.state.holdings).toEqual([]);
    expect("isDemoData" in m.store.state).toBe(false);
    expect(onDemoMigrated).not.toHaveBeenCalled();
  });

  it("A: Eski isDemoData:true demo cihazı boş duruma göçer, ayarları korur, tek seferlik bildirim üretir ve yenilemede tekrarlamaz", () => {
    window.localStorage.setItem(STORAGE_KEY, makeLegacyDemoRaw());
    const onDemoMigrated1 = vi.fn();
    const m1 = mountStore({ onDemoMigrated: onDemoMigrated1 });

    expect(m1.store.state.holdings).toEqual([]);
    expect(m1.store.state.cashflows).toEqual([]);
    expect("isDemoData" in m1.store.state).toBe(false);
    expect(m1.store.state.deviceId).toBe("11111111-1111-4111-8111-111111111111");
    expect(m1.store.state.displayCurrency).toBe("USD");
    expect(m1.store.state.fireSettings.annualExpense).toBe("500000");
    expect(onDemoMigrated1).toHaveBeenCalledTimes(1);
    expect(LEGACY_DEMO_MIGRATION_TOAST).toBe("Örnek veriler kaldırıldı. Kendi kayıtlarınızı ekleyerek başlayın.");

    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    expect("isDemoData" in persisted).toBe(false);
    expect(persisted.holdings).toEqual([]);
    m1.unmount();

    const onDemoMigrated2 = vi.fn();
    const m2 = mountStore({ onDemoMigrated: onDemoMigrated2 });
    expect(m2.store.state.holdings).toEqual([]);
    expect(onDemoMigrated2).not.toHaveBeenCalled();
  });

  it("B: isDemoData:true ama kişisel kayıt varsa hiçbir kayıt silinmez ve bildirim çıkmaz", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      makeLegacyDemoRaw({
        holdings: [{ id: "h-custom-9", symbol: "SISE.IS", name: "Şişecam", assetClass: "BIST", currency: "TRY", quantity: "100", marketValueTry: "5000", costTry: "4500", portfolioId: DEFAULT_PORTFOLIO_ID }],
      }),
    );
    const onDemoMigrated = vi.fn();
    const m = mountStore({ onDemoMigrated });
    expect(m.store.state.holdings).toHaveLength(1);
    expect(m.store.state.holdings[0].id).toBe("h-custom-9");
    expect("isDemoData" in m.store.state).toBe(false);
    expect(onDemoMigrated).not.toHaveBeenCalled();
  });

  it("C: isDemoData:false (veya yok) ve düzenlenmiş h-1 varsa dokunulmaz (DEMO-KALINTI korunur)", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      makeLegacyDemoRaw({
        isDemoData: false,
        holdings: [{ id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "99", marketValueTry: "99000", costTry: "99000", portfolioId: DEFAULT_PORTFOLIO_ID }],
        cashflows: [],
      }),
    );
    const onDemoMigrated = vi.fn();
    const m = mountStore({ onDemoMigrated });
    expect(m.store.state.holdings).toHaveLength(1);
    expect(m.store.state.holdings[0].quantity).toBe("99");
    expect(onDemoMigrated).not.toHaveBeenCalled();
  });

  it("E: Okunamayan yerel kayıt koruma kilidini açar ve üzerine yazmayı reddeder", () => {
    window.localStorage.setItem(STORAGE_KEY, "{bozuk-json");
    const m = mountStore();
    expect(m.store.storageProtectionLocked).toBe(true);
    const res = writeStoredAppState(makeRealState());
    expect(res.written).toBe(false);
    expect(res.blockedCorruptOverwrite).toBe(true);
  });

  it("F: Boş cihazda Drive otomatik gönderim yapmaz, uzak yedeği ezmez ve freshness remote_newer döner", () => {
    const empty = createDefaultState();
    expect(canAutoPushState(empty)).toBe(false);
    expect(evaluateDriveSyncFreshness({ remoteModifiedAt: "2026-12-21T10:00:00.000Z", hasPersonalData: false })).toBe("remote_newer");
    const decision = resolveDriveWriteMode({
      remoteState: { kind: "empty" },
      localMeta: {},
      hasLocalData: false,
      explicitManual: false,
    });
    expect(decision.action).toBe("block");
    if (decision.action === "block") {
      expect(decision.reason).toBe("empty_or_demo_state");
      expect(decision.message).toContain("Boş veri");
      expect(decision.message.toLowerCase()).not.toContain("demo");
    }
  });

  it("G: Eski yedek zarfındaki isDemoData alanı geri yüklemede yok sayılır, zarf sürümü 2 kalır", async () => {
    const payloadWithDemo = { ...makeRealState(), isDemoData: true } as StoredAppState;
    const env = await createBackupEnvelope(payloadWithDemo);
    expect(env.schemaVersion).toBe(2);

    const m = mountStore();
    let ok = false;
    act(() => { ok = m.store.restoreState(env.payload); });
    expect(ok).toBe(true);
    expect(m.store.state.holdings[0].id).toBe("h-real-1");
    expect("isDemoData" in m.store.state).toBe(false);
    expect("isDemoData" in JSON.parse(window.localStorage.getItem(STORAGE_KEY)!)).toBe(false);
  });

  it("H: Yeni sekmede gerçek kayıt varken eski sekme demo kaydı yazarsa gerçek kayıt korunur", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeRealState()));
    const m = mountStore();
    expect(m.store.state.holdings[0].id).toBe("h-real-1");

    // Eski sürüm sekmesi depoya demo yazar ve öne dönüş tetiklenir
    window.localStorage.setItem(STORAGE_KEY, makeLegacyDemoRaw());
    act(() => { window.dispatchEvent(new Event("pageshow")); });

    expect(m.store.state.holdings[0].id).toBe("h-real-1");
    const repaired = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    expect(repaired.holdings[0].id).toBe("h-real-1");
  });

  it("I: Depoda kişisel kayıt varken boş varsayılan durum yazması reddedilir ve depo baytı değişmez", () => {
    const mem = createMemoryStorage();
    const first = writeStoredAppState(makeRealState(), { storage: mem });
    expect(first.written).toBe(true);
    const beforeRaw = mem.getItem(STORAGE_KEY);

    const attempt = writeStoredAppState(createDefaultState(), { storage: mem });
    expect(attempt.written).toBe(false);
    expect(attempt.blockedEmptyOverwrite).toBe(true);
    expect(mem.getItem(STORAGE_KEY)).toBe(beforeRaw);
  });

  it("J: clearAllData ve restoreState I korumasına takılmaz; temizleme sonrası yenilemede boş kalır", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeRealState()));
    const m1 = mountStore();
    expect(m1.store.state.holdings).toHaveLength(1);
    act(() => { m1.store.clearAllData(); });
    expect(m1.store.state.holdings).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).holdings).toEqual([]);
    m1.unmount();

    const onDemoMigrated = vi.fn();
    const m2 = mountStore({ onDemoMigrated });
    expect(m2.store.state.holdings).toEqual([]);
    expect(onDemoMigrated).not.toHaveBeenCalled();
  });

  it("K: Depoda yalnız düzenlenmiş h-1 varken boş yazma ve depoyu okumadan yazma (requireAdoptedExisting) reddedilir", () => {
    const mem = createMemoryStorage();
    const editedH1 = makeLegacyDemoRaw({
      isDemoData: false,
      holdings: [{ id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "42", marketValueTry: "42000", costTry: "42000", portfolioId: DEFAULT_PORTFOLIO_ID }],
      cashflows: [],
    });
    mem.setItem(STORAGE_KEY, editedH1);

    const emptyAttempt = writeStoredAppState(createDefaultState(), { storage: mem });
    expect(emptyAttempt.written).toBe(false);
    expect(emptyAttempt.blockedEmptyOverwrite).toBe(true);
    expect(mem.getItem(STORAGE_KEY)).toBe(editedH1);

    const unadoptedAttempt = writeStoredAppState(makeRealState(), { storage: mem, requireAdoptedExisting: true });
    expect(unadoptedAttempt.written).toBe(false);
    expect(unadoptedAttempt.blockedUnadoptedOverwrite).toBe(true);
    expect(mem.getItem(STORAGE_KEY)).toBe(editedH1);

    // K3: Hidrasyon tamamlanmadan önce depoda kayıt varken yazma çağrılırsa iptal edilir ve depo benimsenir
    window.localStorage.setItem(STORAGE_KEY, editedH1);
    const onBlocked = vi.fn();
    let apiBeforeHydrate!: ReturnType<typeof usePortfolioStore>;
    let calledOnce = false;
    function PreHydrateHarness() {
      apiBeforeHydrate = usePortfolioStore({ onUnadoptedWriteBlocked: onBlocked });
      if (!calledOnce) {
        calledOnce = true;
        apiBeforeHydrate.addCashflow({ flowType: "INCOME", category: "SALARY", amount: "1000", currency: "TRY", flowDate: "2026-12-21" });
      }
      return null;
    }
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    roots.push(root);
    act(() => { root.render(React.createElement(PreHydrateHarness)); });
    expect(onBlocked).toHaveBeenCalled();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(editedH1);
    expect(apiBeforeHydrate.state.holdings[0].quantity).toBe("42");
  });

  it("L: Göç yazması yazmadan önce ham kaydı yeniden doğrular; başka sekme gerçek kayıt yazdıysa göçten vazgeçer", () => {
    const mem = createMemoryStorage();
    const demoRaw = makeLegacyDemoRaw();
    const realRaw = JSON.stringify(makeRealState());
    mem.setItem(STORAGE_KEY, realRaw);

    const res = writeStoredAppState(createDefaultState(), {
      storage: mem,
      allowEmptyOverwrite: true,
      expectedRaw: demoRaw,
    });
    expect(res.written).toBe(false);
    expect(res.blockedConcurrentChange).toBe(true);
    expect(mem.getItem(STORAGE_KEY)).toBe(realRaw);
  });

  it("M: Geri yükleme önizlemesi beklerken başka sekmeden benimseme olursa restore iptal edilir", async () => {
    const env = await createBackupEnvelope(makeRealState());
    const startSeq = bumpExternalAdoptionSeq();
    bumpExternalAdoptionSeq();

    const onRestore = vi.fn(() => true);
    const showToast = vi.fn();
    runConfirmRemotePreview(
      { source: "drive", envelope: env, summary: { portfolioCount: 1, assetCount: 1, tradeCount: 0, cashflowCount: 0, exportedAt: env.exportedAt }, capturedAdoptionSeq: startSeq },
      { stateRef: { current: createDefaultState() }, onRestoreRef: { current: onRestore }, lastSignatureRef: { current: null }, newerRemoteBackup: null, setNewerRemoteBackup: vi.fn(), setPendingRemotePreview: vi.fn(), setRemoteActionError: vi.fn(), showToast },
    );
    expect(onRestore).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("başka bir sekmede güncellendi"), "info");
  });

  it("O: Göç yazması setItem kotası hatası verirse bildirim çıkmaz, sonraki açılışta yeniden denenir", () => {
    window.localStorage.setItem(STORAGE_KEY, makeLegacyDemoRaw());
    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });

    const onDemoMigrated1 = vi.fn();
    const m1 = mountStore({ onDemoMigrated: onDemoMigrated1 });
    expect(m1.store.state.holdings).toEqual([]);
    expect(onDemoMigrated1).not.toHaveBeenCalled();
    m1.unmount();

    setItemSpy.mockRestore();

    const onDemoMigrated2 = vi.fn();
    const m2 = mountStore({ onDemoMigrated: onDemoMigrated2 });
    expect(m2.store.state.holdings).toEqual([]);
    expect(onDemoMigrated2).toHaveBeenCalledTimes(1);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).holdings).toEqual([]);
  });

  it("P: Yönlendirme parmak izi eski sürümle birebir aynı SHA-256 değerini üretir (isDemoData sabit false)", async () => {
    const state = makeRealState({
      holdings: [],
      cashflows: [
        { id: "cf-p-1", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "1500.00", currency: "TRY", flowDate: "2026-12-05", isRecurring: false, note: "cf-p-1" },
      ],
    });
    expect(JSON.parse(buildSemanticRestoreSignature(state)).isDemoData).toBe(false);
    expect(await computeSemanticStateFingerprint(state)).toBe(LEGACY_V1_FINGERPRINT_HEX);
  });

  it("N: Drive gönderimi hazırlanırken yerel clearAllData çağrılırsa gönderim iptal edilir (staleIgnored)", async () => {
    writeDriveAutoSyncEnabled(true);
    let resolveToken!: (token: string) => void;
    const tokenPromise = new Promise<string>((res) => { resolveToken = res; });
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockImplementationOnce(() => tokenPromise);

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeRealState()));
    const m = mountStore();
    const pushPromise = runDriveAutoPush(m.store.state);
    act(() => { m.store.clearAllData(); });
    resolveToken("late-token");

    const result = await pushPromise;
    expect(result.pushed).toBe(false);
    expect(result.staleIgnored).toBe(true);
    expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();
  });

  it("parseStoredAppState sonucu isDemoData anahtarı taşımaz", () => {
    const parsed = parseStoredAppState(makeLegacyDemoRaw({ isDemoData: false }), createDefaultState());
    expect(parsed).not.toBeNull();
    expect("isDemoData" in parsed!).toBe(false);
  });
});
