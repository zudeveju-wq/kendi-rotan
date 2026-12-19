/** @vitest-environment happy-dom */
import React, { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChartRangeMinMaxBar, computeChartPeriodRange } from "@/components/charts/ChartRangeMinMaxBar";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/dashboardInsights";
import {
  createDefaultState,
  DEFAULT_BES_SETTINGS,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import {
  readPreRestoreEmergencySnapshot,
  savePreRestoreEmergencySnapshot,
} from "@/components/dashboard/portfolioStoreStorage";
import { restoreUndo } from "@/components/dashboard/recordLifecycle";
import { sanitizeBesSettings } from "@/components/dashboard/recordSanitizers";
import { findDuplicateManualTrade } from "@/components/dashboard/recordTrade";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { useCustomPortfolioActions } from "@/components/dashboard/useCustomPortfolioActions";
import {
  clearDriveSyncTracking,
  clearDriveWriteBrake,
  isDriveWriteBrakeActive,
  PORTFOLIO_DELETE_UNDO_WINDOW_MS,
  readDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { runDriveAutoPush, runDriveSmartPullCheck } from "@/components/backup/driveAutoSyncEngine";
import { readLastDriveBackupAt } from "@/components/backup/backupUiHelpers";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { visibleBesContractFunds } from "@/components/portfolio/BesContractCard";
import { BesContractDetailSheet } from "@/components/portfolio/BesContractDetailSheet";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PortfolioBesGrossBanner } from "@/components/portfolio/PortfolioBesGrossBanner";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { TradeEntrySingleForm } from "@/components/portfolio/TradeEntrySingleForm";
import { isHoldingPriceStale24h, STALE_PRICE_LABEL } from "@/components/portfolio/portfolioPresentation";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  BES_2026_ANNUAL_STATE_MATCH_CAP,
  BES_2026_MONTHLY_GROSS_MIN_WAGE,
  BES_STATE_MATCH_RATE,
  buildFireProgressSeries,
  calculateBesContribution,
  calculateBesNetWorthBreakdown,
  calculateFinancialXRay,
  consolidateHoldingsBySymbol,
  createCashflowEntry,
  createRecurringTemplate,
  groupPortfolioHoldings,
  inferAutoFixedCashflowPreset,
  lockActiveChartSeries,
  resolveFireTimelineYears,
  type BesContract,
  type CustomPortfolio,
  type OhlcPoint,
} from "@/core/finance";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  trySilentAccessToken: vi.fn(),
  uploadBackupToDrive: vi.fn(),
  getDriveBackupMetadata: vi.fn(),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) {
      super(msg);
      this.code = code;
    }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Array<{ root: Root; host: HTMLDivElement }> = [];
function mount(element: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement(PrivacyProvider, { defaultPrivate: false }, element)));
  roots.push({ root, host });
  return { host, root };
}

beforeEach(() => {
  window.localStorage.clear();
  clearDriveSyncTracking();
  clearDriveWriteBrake();
  vi.clearAllMocks();
});

afterEach(() => {
  while (roots.length > 0) {
    const item = roots.pop()!;
    act(() => item.root.unmount());
    item.host.remove();
  }
});

describe("Paket B1 — 1. Grafik Tek Seri Kilidi", () => {
  it("grafik verisi, Donem % ve En Dusuk / En Yuksek ayni kanonik aktif seriden uretilir", () => {
    const unsortedPoints: OhlcPoint[] = [
      { time: "2026-11-15", open: 110, high: 125, low: 105, close: 120, value: 120 },
      { time: "2026-11-01", open: 100, high: 102, low: 95, close: 100, value: 100 },
      { time: "2026-11-10", open: 90, high: 94, low: 88, close: 90, value: 90 },
      { time: "2026-11-10", open: 92, high: 98, low: 89, close: 95, value: 95 },
    ];
    const lockedArea = lockActiveChartSeries(unsortedPoints, "area");
    expect(lockedArea.points.map((p) => p.time)).toEqual(["2026-11-01", "2026-11-10", "2026-11-15"]);
    expect(lockedArea.periodChangePct).toBe("20.00");
    expect(lockedArea.minValue).toBe("95.00");
    expect(lockedArea.maxValue).toBe("120.00");
    expect(computeChartPeriodRange(unsortedPoints, "area")).toEqual({ min: "95.00", max: "120.00" });

    const { host } = mount(createElement(ChartRangeMinMaxBar, { points: unsortedPoints, currency: "TRY", viewMode: "area" }));
    expect(host.querySelector('[data-testid="chart-period-min"]')?.textContent).toContain("95,00");
    expect(host.querySelector('[data-testid="chart-period-max"]')?.textContent).toContain("120,00");
  });
});

describe("Paket B1 — 2. 2026 BES Mevzuati ve %0 Fon Gizleme", () => {
  it("2026 asgari ucret (33.030/ay, 396.360/yil) ve %20 / 79.272 TL tavani + manuel override koruma", () => {
    expect(BES_2026_MONTHLY_GROSS_MIN_WAGE).toBe("33030.00");
    expect(BES_2026_ANNUAL_GROSS_MIN_WAGE).toBe("396360.00");
    expect(BES_STATE_MATCH_RATE).toBe("0.20");
    expect(BES_2026_ANNUAL_STATE_MATCH_CAP).toBe("79272.00");
    expect(DEFAULT_BES_SETTINGS.annualGrossMinimumWage).toBe("396360.00");

    const calc = calculateBesContribution({ contributionAmount: "500000" });
    expect(calc.stateMatchRatePct).toBe("20.00");
    expect(calc.annualStateMatchCap).toBe("79272.00");
    expect(calc.eligibleStateMatch).toBe("79272.00");
    expect(calc.cappedOutStateMatch).toBe("20728.00");

    expect(sanitizeBesSettings({ annualGrossMinimumWage: "450000" }).annualGrossMinimumWage).toBe("450000.00");
    expect(sanitizeBesSettings({}).annualGrossMinimumWage).toBe("396360.00");
  });

  it("agirligi 0 olan BES fonlarini (orn. LKT %0) gorunumden gizler", () => {
    const contract: BesContract = {
      id: "bes-1", provider: "AgeSA", label: "Emeklilik", startDate: "2022-01-01",
      funds: [
        { symbol: "AET", weightPercent: "60.00" },
        { symbol: "LKT", weightPercent: "0.00" },
        { symbol: "AEA", weightPercent: "40.00" },
      ],
      stateContributionMode: "FUND_UNIT", stateSymbol: "AGK",
      recurringPlan: { enabled: false, paused: false, amountTry: "0.00", dayOfMonth: 1, paymentMethod: "BANK_ACCOUNT", settlementDays: 2, processedMonths: [] },
    };
    expect(visibleBesContractFunds(contract.funds).map((f) => f.symbol)).toEqual(["AET", "AEA"]);
    mount(createElement(BesContractDetailSheet, {
      contract, asOfDate: "2026-12-10",
      balances: { participantTry: "100000", stateTry: "20000", totalTry: "120000" },
      pendingItems: [], onClose: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onTogglePause: vi.fn(),
      onOpenOpening: vi.fn(), onOpenExtra: vi.fn(), onOpenAllocation: vi.fn(), onSettlePending: vi.fn(),
    }));
    const detail = document.body.querySelector('[data-testid="bes-contract-detail-sheet"]');
    expect(detail?.textContent).toContain("AET %60");
    expect(detail?.textContent).toContain("AEA %40");
    expect(detail?.textContent).not.toContain("LKT");
  });
});

describe("Paket B1 — 3. Hedef Projeksiyonu Gercek Hedef Yilina Uzama", () => {
  it("14 Yil 5 Ay (173 ay) icin 12 yilda kesmez, en az 15. yila uzar ve 50 yilda sinirlar", () => {
    expect(resolveFireTimelineYears(173)).toBe(15);
    expect(resolveFireTimelineYears(900)).toBe(50);

    const series = buildFireProgressSeries({
      annualExpense: "420000", currentPortfolio: "500000",
      monthlyContribution: "38000", expectedRealReturn: "0.05", withdrawalRate: "0.04",
    });
    expect(series.points.length).toBeGreaterThan(13);
    expect(Number(series.points[series.points.length - 1]!.value)).toBeGreaterThanOrEqual(10500000);
  });
});

describe("Paket B1 — 4. Net vs Brut (BES) Seffaf Etiketleri", () => {
  it("hak edilmemis BES katkisi varken Ozet ve Varliklarim etiketleri farki acikca gosterir", () => {
    const breakdown = calculateBesNetWorthBreakdown(
      [
        { id: "h1", symbol: "AET", name: "BES Fon", assetClass: "FUND", subType: "EMEKLILIK", marketValueTry: "100000", costTry: "80000" },
        { id: "h2", symbol: "AGK", name: "Katki EYF", assetClass: "FUND", subType: "EMEKLILIK", marketValueTry: "20000", isBesStateContribution: true },
      ],
      { tenureYears: "2", isRetired: false },
    );
    const xray = calculateFinancialXRay({
      totalPortfolioTry: breakdown.netVestedPortfolioTry, totalCostTry: "80000",
      usdTryRate: "36.00", annualInflationPct: "44.00",
      fireTargetTry: "1000000", fireProgressPct: "10.00", fireYearsPart: 10, fireMonthsPart: 0,
    });
    const { host: xrayHost } = mount(createElement(FinancialXRayCard, {
      xray, besBreakdown: breakdown, displayCurrency: "TRY", usdTryRate: "36.00",
    }));
    expect(xrayHost.textContent).toContain("Hak edilmemiş BES katkısı hariç");
    expect(xrayHost.textContent).toContain("20.000,00");

    const { host: pfHost } = mount(createElement(PortfolioBesGrossBanner, { besBreakdown: breakdown }));
    expect(pfHost.textContent).toContain("Brüt Toplam (hak edilmemiş BES katkısı dahil)");
    expect(pfHost.textContent).toContain("120.000,00");
    expect(pfHost.textContent).toContain("20.000,00");
  });
});

describe("Paket B1 — 5. Otomatik Sabit Kategori ve Kasa Ozetinde Duzenli Sablonlar", () => {
  it("Maas/Kira Geliri -> Sabit Gelir, Kira/Kredi-Taksit -> Sabit Gider otomatik esler", () => {
    expect(inferAutoFixedCashflowPreset("SALARY")).toEqual({ flowType: "FIXED_INCOME", isRecurring: true });
    expect(inferAutoFixedCashflowPreset("RENTAL")).toEqual({ flowType: "FIXED_INCOME", isRecurring: true });
    expect(inferAutoFixedCashflowPreset("HOUSING")).toEqual({ flowType: "FIXED_EXPENSE", isRecurring: true });
    expect(inferAutoFixedCashflowPreset("LOAN_INSTALLMENT")).toEqual({ flowType: "FIXED_EXPENSE", isRecurring: true });
    expect(inferAutoFixedCashflowPreset("FOOD")).toBeNull();

    const onAddCashflow = vi.fn();
    mount(createElement(CashflowAddSheet, {
      defaultDate: "2026-12-10", initialFlowType: "VARIABLE_EXPENSE",
      onClose: vi.fn(), onAddCashflow,
    }));
    const kiraBtn = document.body.querySelector('[data-testid="cashflow-tag-kira"]') as HTMLButtonElement;
    act(() => kiraBtn.click());
    const typeSelect = document.body.querySelector('[data-testid="cashflow-type-select"]') as HTMLSelectElement;
    expect(typeSelect.value).toBe("FIXED_EXPENSE");
    const submitBtn = document.body.querySelector('[data-testid="cashflow-submit-btn"]') as HTMLButtonElement;
    act(() => submitBtn.click());
    expect(onAddCashflow).toHaveBeenCalledWith(expect.objectContaining({
      flowType: "FIXED_EXPENSE", category: "HOUSING", isRecurring: true,
    }));
  });

  it("aktif ay kasa ozetinde sonraki aydaki bagimsiz kaydi yutmadan duzenli sablonlari hesaplar", () => {
    const manual = [
      createCashflowEntry({ id: "m1", flowType: "FIXED_INCOME", category: "SALARY", amount: "80000", currency: "TRY", flowDate: "2026-12-05", isRecurring: true }),
    ];
    const templates = [
      createRecurringTemplate({ id: "t1", title: "Maaş", flowType: "FIXED_INCOME", category: "SALARY", amount: "80000", currency: "TRY", dayOfMonth: 5, startMonth: "2026-01" }),
      createRecurringTemplate({ id: "t2", title: "Kira", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "25000", currency: "TRY", dayOfMonth: 10, startMonth: "2026-01" }),
    ];
    const summary = summarizeActiveMonthCashflow(manual, templates, "2026-12");
    expect(summary.manualEntryCount).toBe(1);
    expect(summary.recurringTemplateCount).toBe(2);
    expect(summary.totalEntryCount).toBe(3);
    expect(summary.totalIncome).toBe("160000.00");
    expect(summary.netCashflow).toBe("135000.00");
    expect(summary.recurringTemplateNetImpactTry).toBe("55000.00");
  });
});

describe("Paket B1 — 6. Koruma Zirhlari, Drive Yaris ve Konsolidasyon", () => {
  it("portfoy silme/bosaltma acil kurtarma noktasi + 15sn Undo + Drive yazma freni saglar", async () => {
    const baseDef = createDefaultState();
    const base: StoredAppState = {
      ...baseDef,
      isDemoData: false,
      holdings: [{ ...baseDef.holdings[0]!, id: "h-user-1", symbol: "THYAO.IS" }],
    };
    const stateRef = { current: base };
    let registeredUndo: Parameters<typeof restoreUndo>[1] | null = null;
    const setState = vi.fn((updater: React.SetStateAction<StoredAppState>) => {
      stateRef.current = typeof updater === "function" ? updater(stateRef.current) : updater;
    });

    function Harness() {
      const actions = useCustomPortfolioActions(stateRef, setState, base.portfolios, (u) => {
        registeredUndo = u;
      });
      return createElement("button", {
        type: "button",
        "data-testid": "trigger-clear",
        onClick: () => actions.clearPortfolio(base.portfolios![0]!.id),
      });
    }

    const { host } = mount(createElement(Harness));
    act(() => (host.querySelector('[data-testid="trigger-clear"]') as HTMLButtonElement).click());

    expect(stateRef.current.holdings).toHaveLength(0);
    expect(readPreRestoreEmergencySnapshot()?.state.holdings).toHaveLength(base.holdings.length);
    expect(isDriveWriteBrakeActive()).toBe(true);
    expect(registeredUndo).not.toBeNull();
    const undoEntry = registeredUndo!;
    expect(undoEntry.kind).toBe("portfolioAction");
    if (undoEntry.kind === "portfolioAction") {
      expect(undoEntry.expiresInMs).toBe(PORTFOLIO_DELETE_UNDO_WINDOW_MS);
    }

    writeDriveAutoSyncEnabled(true);
    const blockedPush = await runDriveAutoPush(stateRef.current, "tok");
    expect(blockedPush.pushed).toBe(false);

    const restored = restoreUndo(stateRef.current, registeredUndo!);
    expect(restored.holdings).toHaveLength(base.holdings.length);
    savePreRestoreEmergencySnapshot(restored);
  });

  it("Drive Baglantiyi Kes yarisi: ucusan istek dondugunde lastDriveBackupAt/lastAutoSyncAt hortlatmaz", async () => {
    writeDriveAutoSyncEnabled(true);
    const state = { ...createDefaultState(), isDemoData: false };
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockResolvedValue("tok-1");
    vi.mocked(googleDriveBackup.uploadBackupToDrive).mockImplementation(async () => {
      writeDriveAutoSyncEnabled(false);
      return { id: "f1", name: "backup.json", modifiedTime: "2026-12-10T12:00:00.000Z" };
    });

    const pushRes = await runDriveAutoPush(state, undefined, { passphrase: "BaglantiKesParola2026!" });
    expect(pushRes.pushed).toBe(false);
    expect(readLastDriveBackupAt()).toBeNull();
    expect(readDriveSyncMeta().lastAutoSyncAt).toBeNull();

    writeDriveAutoSyncEnabled(true);
    vi.mocked(googleDriveBackup.getDriveBackupMetadata).mockImplementation(async () => {
      writeDriveAutoSyncEnabled(false);
      return { id: "f1", name: "backup.json", modifiedTime: "2026-12-10T12:00:00.000Z" };
    });
    const pullRes = await runDriveSmartPullCheck(state);
    expect(pullRes.status).toBe("skipped");
  });

  it("Tumu modunda ayni sembol konsolidasyonu + detayda portfoy kirilimi, mukerrer uyari ve >24s eski fiyat etiketi", () => {
    const portfolios: CustomPortfolio[] = [
      { id: "pf-binance", name: "BinanceTR", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "pf-cold", name: "Soğuk Cüzdan", createdAt: "2026-01-02T00:00:00.000Z" },
    ];
    const oldTs = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
    const holdings: HoldingRecord[] = [
      {
        id: "h-arb-1", symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO", currency: "USD",
        quantity: "100", marketValueTry: "4000.00", costTry: "3000.00", portfolioId: "pf-binance",
        priceAsOf: oldTs,
        trades: [{ id: "tr-1", side: "buy", tradeDate: "2026-12-01", quantity: "100", unitPrice: "0.80", feeAmount: "0", currency: "USD", fxAtTradeDate: "37.50", costTry: "3000.00", costUsdHistorical: "80.00" }],
      },
      {
        id: "h-arb-2", symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO", currency: "USD",
        quantity: "50", marketValueTry: "2000.00", costTry: "1800.00", portfolioId: "pf-cold",
        priceAsOf: oldTs,
      },
    ];

    const consolidated = consolidateHoldingsBySymbol(holdings);
    expect(consolidated).toHaveLength(1);
    expect(consolidated[0]!.quantity).toBe("150");
    expect(consolidated[0]!.marketValueTry).toBe("6000.00");
    expect(consolidated[0]!.averageCostTry).toBe("32.0000");
    expect(consolidated[0]!.constituentHoldings).toHaveLength(2);

    expect(isHoldingPriceStale24h(holdings[0]!)).toBe(true);
    const groups = groupPortfolioHoldings(holdings, { consolidateBySymbol: true });
    const { host: listHost } = mount(createElement(PortfolioCategoryGroup, {
      group: groups[0]!, isExpanded: true, onToggle: vi.fn(), onSelectDetail: vi.fn(), portfolios,
    }));
    expect(listHost.textContent).toContain("2 portföy");
    expect(listHost.textContent).toContain(STALE_PRICE_LABEL);

    mount(createElement(HoldingDetailSheet, {
      holding: consolidated[0]!, usdTryRate: "36.00", onClose: vi.fn(),
      portfolios, portfolioBreakdown: consolidated[0]!.constituentHoldings,
    }));
    expect(document.body.querySelector('[data-testid="detail-portfolio-breakdown"]')?.textContent).toContain("BinanceTR");
    expect(document.body.querySelector('[data-testid="detail-portfolio-breakdown"]')?.textContent).toContain("Soğuk Cüzdan");

    expect(findDuplicateManualTrade(holdings, {
      symbol: "ARBUSDT", assetClass: "CRYPTO", side: "buy", quantity: "100", unitPrice: "0.80", tradeDate: "2026-12-01",
    })).not.toBeNull();

    const onSubmitTrade = vi.fn();
    const { host: formHost } = mount(createElement(TradeEntrySingleForm, {
      holdings, usdTryRate: "37.50", presetHolding: holdings[0]!, onClose: vi.fn(), onSubmitTrade,
    }));
    const setVal = (sel: string, val: string) => {
      const el = formHost.querySelector(sel) as HTMLInputElement;
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
        setter.call(el, val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    setVal('[data-testid="trade-entry-date"]', "2026-12-01");
    setVal('[data-testid="trade-entry-qty"]', "100");
    setVal('[data-testid="trade-entry-price"]', "0.80");
    act(() => (formHost.querySelector('[data-testid="trade-entry-submit"]') as HTMLButtonElement).click());
    expect(onSubmitTrade).not.toHaveBeenCalled();
    expect(formHost.querySelector('[data-testid="trade-duplicate-warning"]')?.textContent).toContain("Yine de Kaydet");
    act(() => (formHost.querySelector('[data-testid="trade-duplicate-confirm-btn"]') as HTMLButtonElement).click());
    expect(onSubmitTrade).toHaveBeenCalledTimes(1);
  });
});
