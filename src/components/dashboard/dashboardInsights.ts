import {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  calculateBesNetWorthBreakdown,
  calculateIpoCeilingScenarios,
  calculateRealPortfolioReturn,
  createBesContributionRecord,
  createDividendRecord,
  isBesHolding,
  isIncomeFlowType,
  materializeRecurringForMonth,
  mergeManualAndRecurringCashflows,
  summarizeBesPortfolio,
  summarizeCashflows,
  summarizeDividends,
  toDecimal,
  type AssetHolding,
  type BesContract,
  type BesContributionRecord,
  type BesNetWorthBreakdown,
  type BesPortfolioSummary,
  type CashflowEntry,
  type DividendRecord,
  type DividendRecordInput,
  type DividendSummary,
  type IpoCeilingResult,
  type PortfolioAllocationSummary,
  type RealPortfolioReturnResult,
  type RecurringCashflowTemplate,
} from "@/core/finance";
import { tr } from "@/content/tr";
import { DEFAULT_BES_SETTINGS, getTodayIsoDate, type BesSettings } from "./portfolioStoreDefaults";

export interface ActiveMonthCashflowSummary {
  activeMonth: string;
  netCashflow: string;
  savingsRatePct: string;
  totalIncome: string;
  monthlySavingsTry: string;
  manualEntryCount?: number;
  recurringTemplateCount?: number;
  totalEntryCount?: number;
  recurringTemplateNetImpactTry?: string;
}

export interface DashboardInsightsResult {
  isLiveData: boolean;
  dividendSummary: DividendSummary;
  besSummary: BesPortfolioSummary;
  besBreakdown: BesNetWorthBreakdown | null;
  realReturn: RealPortfolioReturnResult;
  ipoScenario: IpoCeilingResult;
  activeMonthCashflow: ActiveMonthCashflowSummary;
}

export interface LiveDashboardInsightsInput {
  annualExpense: string;
  holdings: ReadonlyArray<
    AssetHolding & { isBesStateContribution?: boolean; tradeDate?: string; besContractId?: string }
  >;
  cashflows: ReadonlyArray<CashflowEntry>;
  recurringTemplates?: ReadonlyArray<RecurringCashflowTemplate>;
  dividends?: ReadonlyArray<DividendRecordInput>;
  besSettings?: BesSettings;
  besContracts?: readonly BesContract[];
  asOfDate?: string;
  activeMonth?: string;
  annualInflationPct?: string;
}

function cashflowGroupKey(entry: Pick<CashflowEntry, "flowType" | "category" | "currency">): string {
  return `${isIncomeFlowType(entry.flowType) ? "IN" : "OUT"}|${entry.category}|${entry.currency}`;
}

function notesMatch(manualRaw?: string, tplRaw?: string): boolean {
  const m = (manualRaw ?? "").trim().toLocaleLowerCase("tr-TR");
  const t = (tplRaw ?? "").trim().toLocaleLowerCase("tr-TR");
  return Boolean(m && t && (m === t || t.split(" — ").some((p) => p.trim() === m)));
}

/**
 * FIRE & Bütçe aktif ayı ile aynı özet: tekil kayıtlar + o ay için henüz manuel işlenmemiş
 * aktif tekrarlayan şablonlar (çift sayım yapmadan) birlikte hesaplanır.
 */
export function summarizeActiveMonthCashflow(
  cashflows: ReadonlyArray<CashflowEntry>,
  recurringTemplates: ReadonlyArray<RecurringCashflowTemplate> = [],
  activeMonth = getTodayIsoDate().slice(0, 7),
): ActiveMonthCashflowSummary {
  const manualMonthEntries = cashflows.filter((entry) => entry.flowDate.startsWith(activeMonth));
  const materialized = recurringTemplates.length > 0
    ? materializeRecurringForMonth(recurringTemplates, activeMonth)
    : [];
  const usedManual = new Set<number>();
  const matchedTpl = new Set<number>();

  materialized.forEach((item, tIdx) => {
    const byId = manualMonthEntries.findIndex((m, idx) => !usedManual.has(idx) && m.id === item.id);
    if (byId >= 0) { usedManual.add(byId); matchedTpl.add(tIdx); return; }
    const grp = cashflowGroupKey(item);
    const amt = toDecimal(item.amount).toFixed(2);
    const exact = manualMonthEntries.findIndex((m, idx) => !usedManual.has(idx) && cashflowGroupKey(m) === grp && toDecimal(m.amount).toFixed(2) === amt);
    if (exact >= 0) { usedManual.add(exact); matchedTpl.add(tIdx); }
  });

  materialized.forEach((item, tIdx) => {
    if (matchedTpl.has(tIdx)) return;
    const grp = cashflowGroupKey(item);
    const tAmt = toDecimal(item.amount);
    const fuzzy = manualMonthEntries.findIndex((m, idx) => !usedManual.has(idx) && cashflowGroupKey(m) === grp && (toDecimal(m.amount).minus(tAmt).abs().lte("1.00") || notesMatch(m.note, item.note)));
    if (fuzzy >= 0) { usedManual.add(fuzzy); matchedTpl.add(tIdx); }
  });

  const appliedTemplates: CashflowEntry[] = [];
  let templateNetImpact = toDecimal("0");
  materialized.forEach((item, tIdx) => {
    if (matchedTpl.has(tIdx)) return;
    appliedTemplates.push(item);
    if (item.currency === "TRY") {
      const amt = toDecimal(item.amount);
      templateNetImpact = isIncomeFlowType(item.flowType) ? templateNetImpact.plus(amt) : templateNetImpact.minus(amt);
    }
  });

  const monthEntries = [...manualMonthEntries, ...appliedTemplates];
  const summary = summarizeCashflows(monthEntries, { currency: "TRY" });
  const net = toDecimal(summary.netCashflow);
  return {
    activeMonth,
    netCashflow: summary.netCashflow,
    savingsRatePct: summary.savingsRatePct,
    totalIncome: summary.totalIncome,
    monthlySavingsTry: net.gt(0) ? net.toFixed(2) : "0.00",
    manualEntryCount: manualMonthEntries.length,
    recurringTemplateCount: appliedTemplates.length,
    totalEntryCount: monthEntries.length,
    recurringTemplateNetImpactTry: templateNetImpact.toFixed(2),
  };
}

const ZERO_REAL_RETURN: RealPortfolioReturnResult = {
  initialValueTry: "0.00",
  endingNominalValueTry: "0.00",
  inflationPct: "44.0000",
  nominalGainTry: "0.00",
  nominalReturnPct: "0.0000",
  realReturnPct: "0.0000",
  realEndingValueTry: "0.00",
  realGainTry: "0.00",
  purchasingPowerErosionTry: "0.00",
  beatInflation: false,
};

/**
 * Ornek simulasyon verisi uretir (gercek kasa baglantisi olmadan cagrilan testler icin).
 */
export function buildDashboardInsights(annualExpense: string): DashboardInsightsResult {
  return {
    isLiveData: false,
    besBreakdown: null,
    dividendSummary: summarizeDividends(
      [
        createDividendRecord({
          id: "div-1",
          symbol: "THYAO.IS",
          payDate: "2026-04-15",
          grossAmount: "15000",
          withholdingTax: "1500",
          currency: "TRY",
        }),
      ],
      { portfolioCostTry: "250000", annualExpenseTargetTry: annualExpense },
    ),
    besSummary: summarizeBesPortfolio(
      [
        createBesContributionRecord({
          id: "bes-1",
          contributionDate: "2026-01-10",
          amount: "50000",
        }),
      ],
      { defaultAnnualGrossMinimumWage: BES_2026_ANNUAL_GROSS_MIN_WAGE, tenureYears: "4" },
    ),
    realReturn: calculateRealPortfolioReturn({
      initialValueTry: "1000000",
      endingNominalValueTry: "1550000",
      inflationPct: "44.00",
    }),
    ipoScenario: calculateIpoCeilingScenarios({
      symbol: "KENDI",
      lotCount: "10",
      ipoPrice: "50.00",
      ceilingDays: 5,
    }),
    activeMonthCashflow: summarizeActiveMonthCashflow([]),
  };
}

/**
 * Turkiye Piyasa Ozetini kullanicinin gercek kasa verilerine (varliklar, temettu, BEFAS/BES) baglar.
 */
export function buildLiveDashboardInsights(
  input: LiveDashboardInsightsInput,
): DashboardInsightsResult {
  const besSettings = input.besSettings ?? DEFAULT_BES_SETTINGS;
  const inflationPct = input.annualInflationPct ?? "44.00";
  const todayIso = getTodayIsoDate();

  const totalCostDec = input.holdings.reduce(
    (acc, h) => acc.plus(toDecimal(h.costTry)),
    toDecimal("0"),
  );
  const activeMonthCashflow = summarizeActiveMonthCashflow(
    input.cashflows,
    input.recurringTemplates ?? [],
    input.activeMonth ?? todayIso.slice(0, 7),
  );
  const besBreakdown = calculateBesNetWorthBreakdown(input.holdings, {
    tenureYears: besSettings.tenureYears,
    isRetired: besSettings.isRetired,
    besContracts: input.besContracts,
    asOfDate: input.asOfDate ?? todayIso,
  });
  const dividendFlows =
    (input.recurringTemplates?.length ?? 0) > 0
      ? mergeManualAndRecurringCashflows(
          input.cashflows,
          input.recurringTemplates ?? [],
          Array.from(
            new Set([
              todayIso.slice(0, 7),
              ...input.cashflows.map((entry) => entry.flowDate.slice(0, 7)),
            ]),
          ),
        )
      : input.cashflows;

  // 1. Gercek temettu kayitlari: acik temettu kayitlari + nakit akisindaki DIVIDEND gelirleri
  const dividendRecords: DividendRecord[] = [];
  for (const raw of input.dividends ?? []) {
    try {
      dividendRecords.push(createDividendRecord(raw));
    } catch {
      // Gecersiz kayit atlanir
    }
  }
  for (const cf of dividendFlows) {
    if (isIncomeFlowType(cf.flowType) && cf.category === "DIVIDEND") {
      try {
        dividendRecords.push(
          createDividendRecord({
            id: `cfdiv-${cf.id}`,
            symbol: cf.note ? cf.note.slice(0, 18).toUpperCase() : "TEMETTU",
            payDate: cf.flowDate,
            grossAmount: cf.amount,
            withholdingTax: "0",
            currency: cf.currency,
            fxRateTry: cf.currency === "TRY" ? "1" : undefined,
            notes: cf.note,
          }),
        );
      } catch {
        // Dovizli kursuz nakit akisi atlanir
      }
    }
  }

  const safeExpense = (() => {
    try {
      const dec = toDecimal(input.annualExpense);
      return dec.gt(0) ? dec.toFixed(2) : undefined;
    } catch {
      return undefined;
    }
  })();

  const dividendSummary = summarizeDividends(dividendRecords, {
    monthsInPeriod: 12,
    ...(totalCostDec.gt(0) ? { portfolioCostTry: totalCostDec.toFixed(2) } : {}),
    ...(toDecimal(besBreakdown.netVestedPortfolioTry).gt(0)
      ? { portfolioMarketValueTry: besBreakdown.netVestedPortfolioTry }
      : {}),
    ...(safeExpense ? { annualExpenseTargetTry: safeExpense } : {}),
  });

  // 2. Gercek BES / BEFAS ozeti (katilimci fon maliyetlerinden + devlet katkisi fonlarindan)
  const besContributions: BesContributionRecord[] = [];
  for (const h of input.holdings) {
    if (isBesHolding(h) && !besBreakdown.stateContributionHoldings.some((s) => s.id === h.id)) {
      const costDec = toDecimal(h.costTry);
      if (costDec.gt(0)) {
        try {
          besContributions.push(
            createBesContributionRecord({
              id: `besh-${h.id}`,
              contributionDate: h.tradeDate ?? todayIso,
              amount: costDec.toFixed(2),
            }),
          );
        } catch {
          // Gecersiz tarih atlanir
        }
      }
    }
  }

  const totalBesMarketTry = toDecimal(besBreakdown.besPersonalFundsTry)
    .plus(toDecimal(besBreakdown.stateContributionGrossTry))
    .toFixed(2);

  const besSummary = summarizeBesPortfolio(besContributions, {
    defaultAnnualGrossMinimumWage: besSettings.annualGrossMinimumWage,
    tenureYears: besSettings.tenureYears,
    isRetired: besSettings.isRetired,
    currentPortfolioValueTry: totalBesMarketTry,
  });

  // 3. Gercek TUFE Reel Getiri (kasa toplam maliyeti vs net hak edilmis portfoy degeri)
  const netMarketDec = toDecimal(besBreakdown.netVestedPortfolioTry);
  const realReturn =
    totalCostDec.gt(0)
      ? calculateRealPortfolioReturn({
          initialValueTry: totalCostDec.toFixed(2),
          endingNominalValueTry: netMarketDec.toFixed(2),
          inflationPct,
        })
      : { ...ZERO_REAL_RETURN, inflationPct: `${inflationPct}00`.slice(0, 7) };

  const ipoScenario = calculateIpoCeilingScenarios({
    symbol: "KENDI",
    lotCount: "10",
    ipoPrice: "50.00",
    ceilingDays: 5,
  });

  return {
    isLiveData: true,
    dividendSummary,
    besSummary,
    besBreakdown,
    realReturn,
    ipoScenario,
    activeMonthCashflow,
  };
}

export interface HumanOverviewSummaryInput {
  allocation: PortfolioAllocationSummary;
  netWorthTry: string;
  totalCostTry: string;
  monthlyNetCashflowTry?: string;
}

/**
 * Teknik oran yığını yerine sade, insan diliyle 1-2 kısa özet cümlesi üretir.
 * Tüm karşılaştırma ve yüzde yuvarlamaları `decimal.js` ile yapılır.
 */
export function buildHumanOverviewSummary(input: HumanOverviewSummaryInput): string[] {
  const totalValue = toDecimal(input.allocation.totalValueTry);
  const openItems = input.allocation.items.filter((item) => toDecimal(item.valueTry).gt(0));

  if (openItems.length === 0 || totalValue.lte(0)) {
    return [tr.overviewPolish.humanSummaryEmpty];
  }

  let top = openItems[0]!;
  for (const item of openItems.slice(1)) {
    if (toDecimal(item.valueTry).gt(toDecimal(top.valueTry))) {
      top = item;
    }
  }

  const sharePct = toDecimal(top.allocationPct).toDecimalPlaces(0).toFixed(0);
  const sentences: string[] = [`Portföyünün %${sharePct}'i ${top.label} tarafında.`];

  const netWorthDec = toDecimal(input.netWorthTry);
  const costDec = toDecimal(input.totalCostTry);
  if (costDec.gt(0)) {
    if (netWorthDec.gt(costDec)) {
      sentences.push("Son dönemde birikimin pozitif yönde ilerledi.");
    } else if (netWorthDec.lt(costDec)) {
      sentences.push("Son dönemde birikimin negatif yönde ilerledi; uzun vadeli planına sadık kalabilirsin.");
    } else {
      sentences.push("Birikimin maliyet seviyesinde dengeli ilerliyor.");
    }
  } else if (input.monthlyNetCashflowTry !== undefined) {
    const netFlow = toDecimal(input.monthlyNetCashflowTry);
    if (netFlow.gt(0)) {
      sentences.push("Son dönemde birikimin pozitif yönde ilerledi.");
    } else if (netFlow.lt(0)) {
      sentences.push("Son dönemde nakit akışın negatif yönde ilerledi; bütçeni gözden geçirebilirsin.");
    }
  }

  return sentences;
}
