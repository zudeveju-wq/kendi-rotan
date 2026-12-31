"use client";

import React, { useMemo } from "react";
import { buildHumanOverviewSummary } from "@/components/dashboard/dashboardInsights";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { OverviewCompassCard } from "@/components/dashboard/OverviewCompassCard";
import { CategoryValuationSummaryStrip } from "@/components/dashboard/OverviewCurveSummaryStrip";
import { OverviewDebtCard } from "@/components/dashboard/OverviewDebtCard";
import { OverviewRecentRecordsCard } from "@/components/dashboard/OverviewRecentRecordsCard";
import { OverviewRouteNotes } from "@/components/dashboard/OverviewRouteNotes";
import { OnboardingGuideCard } from "@/components/help/OnboardingGuideCard";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { PortfolioAllocationStrip } from "@/components/portfolio/PortfolioAllocationStrip";
import type { ActiveMonthCashflowSummary } from "@/components/dashboard/activeMonthCashflowSummary";
import type { FireGoalExplanationInput } from "@/components/explanation/buildExplanations";
import type { UseCryptoLiveFeedResult } from "@/components/charts/useCryptoLiveFeed";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";
import type {
  BesNetWorthBreakdown,
  CashflowEntry,
  ChartTimeframe,
  DebtRecord,
  FinancialXRayResult,
  OhlcPoint,
  PortfolioAllocationSummary,
  PortfolioDailyPerformanceSummary,
  RecurringCashflowTemplate,
} from "@/core/finance";

export { CategoryValuationSummaryStrip };

export interface OverviewTabProps {
  financialXRay: FinancialXRayResult;
  besBreakdown?: BesNetWorthBreakdown | null;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  eurTryRate?: string;
  displayNetCashflow: string;
  savingsRatePct: string;
  savingsBreakdown?: ActiveMonthCashflowSummary;
  fireGoalExplanation?: FireGoalExplanationInput;
  quickEntrySlot?: React.ReactNode;
  holdings?: ReadonlyArray<HoldingRecord>;
  focusedChartSymbol?: string | null;
  hasCryptoHoldings?: boolean;
  cryptoFeed?: UseCryptoLiveFeedResult;
  cryptoOhlcPoints?: ReadonlyArray<OhlcPoint>;
  cryptoTimeframe?: ChartTimeframe;
  onCryptoTimeframeChange?: (tf: ChartTimeframe) => void;
  allocation: PortfolioAllocationSummary;
  onOpenPortfolioTab: () => void;
  onOpenFireTab: () => void;
  onOpenTradeSheet?: () => void;
  onOpenCashflowSheet?: () => void;
  onOpenBackupSettings?: () => void;
  hasCashflows?: boolean;
  hasBackup?: boolean;
  cashflows?: ReadonlyArray<CashflowEntry>;
  recurringTemplates?: ReadonlyArray<RecurringCashflowTemplate>;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  debts?: ReadonlyArray<DebtRecord>;
  dailySummary?: PortfolioDailyPerformanceSummary | null;
}

function formatMonthYearUpperTr(): string {
  try {
    return new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" })
      .format(new Date())
      .toLocaleUpperCase("tr-TR");
  } catch {
    return "GENEL BAKIŞ";
  }
}

/**
 * Özet sekmesi (KR03-A-02B pano düzeni):
 * 1) Başlangıç Rehberi (tamamlanmadıysa ve kapatılmadıysa)
 * 2) Net Varlık Hero + Finansal Özgürlük Pusulası
 * 3) Rota Notları
 * 4) Borç Özeti | Dağılım Şeridi (masaüstü 2 sütun, mobil alt alta)
 * 5) Son İşlemler (tam genişlik)
 */
export function OverviewTab({
  financialXRay,
  besBreakdown = null,
  displayCurrency,
  usdTryRate,
  eurTryRate,
  displayNetCashflow,
  savingsRatePct,
  savingsBreakdown,
  fireGoalExplanation,
  holdings = [],
  allocation,
  onOpenPortfolioTab,
  onOpenFireTab,
  onOpenTradeSheet,
  onOpenCashflowSheet,
  onOpenBackupSettings,
  hasCashflows = false,
  hasBackup = false,
  cashflows = [],
  recurringTemplates = [],
  customCategories = [],
  debts = [],
  dailySummary = null,
}: OverviewTabProps) {
  const humanSummary = useMemo(
    () =>
      buildHumanOverviewSummary({
        allocation,
        netWorthTry: financialXRay.netWorthTry,
        totalCostTry: financialXRay.ownContributionTry,
      }),
    [allocation, financialXRay.netWorthTry, financialXRay.ownContributionTry],
  );

  const monthEyebrow = `${formatMonthYearUpperTr()} · GENEL BAKIŞ`;

  return (
    <div className="kr-overview-surface kr-surface min-w-0" data-testid="overview-tab-root">
      <div className="kr-page-head">
        <div className="min-w-0">
          <p className="kr-eyebrow">{monthEyebrow}</p>
          <h2 className="kr-page-title">Bugünkü rotan</h2>
          <p className="kr-page-lead">{tr.nav.tabs.ozet.scope}</p>
        </div>
      </div>

      {/* 1. Başlangıç Rehberi (tamamlanmadıysa ve kapatılmadıysa) */}
      <OnboardingGuideCard
        hasHoldings={holdings.length > 0}
        hasCashflows={hasCashflows}
        hasBackup={hasBackup}
        onOpenTradeSheet={onOpenTradeSheet}
        onOpenCashflowSheet={onOpenCashflowSheet}
        onOpenBackupSettings={onOpenBackupSettings}
        onOpenPortfolioTab={onOpenPortfolioTab}
        onOpenFireTab={onOpenFireTab}
      />

      {/* 2. Net Varlık Hero + Pusula Kartı */}
      <div className="kr-hero-grid">
        <FinancialXRayCard
          xray={financialXRay}
          besBreakdown={besBreakdown}
          displayCurrency={displayCurrency}
          usdTryRate={usdTryRate}
          netCashflowDisplay={displayNetCashflow}
          savingsRatePct={savingsRatePct}
          savingsBreakdown={savingsBreakdown}
          dailySummary={dailySummary}
          onOpenTradeSheet={onOpenTradeSheet}
          onOpenPortfolioTab={onOpenPortfolioTab}
        />
        <OverviewCompassCard
          xray={financialXRay}
          displayCurrency={displayCurrency}
          usdTryRate={usdTryRate}
          fireGoalExplanation={fireGoalExplanation}
          onOpenFireTab={onOpenFireTab}
        />
      </div>

      {/* 2. Rota Notları */}
      <OverviewRouteNotes lines={humanSummary} />

      {/* 3. Borç Özeti | Dağılım */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-testid="overview-summary-grid">
        <OverviewDebtCard
          debts={debts}
          usdTryRate={usdTryRate}
          eurTryRate={eurTryRate}
          onOpenDebtsTab={onOpenFireTab}
        />
        <section
          aria-label={tr.overview.allocationStripTitle}
          data-testid="overview-allocation-card"
          data-kr-card="true"
          className="kr-card flex flex-col justify-between space-y-3 p-4 sm:p-5"
        >
          <div className="kr-card-head-divider flex items-end justify-between gap-2 pb-2.5">
            <div className="min-w-0">
              <p className="kr-eyebrow">{tr.overview.allocationStripEyebrow}</p>
              <h2 className="kr-card-serif-title">{tr.overview.allocationStripTitle}</h2>
            </div>
            <button
              type="button"
              data-testid="overview-allocation-go-portfolio"
              onClick={onOpenPortfolioTab}
              className="kr-text-link-btn shrink-0 whitespace-nowrap"
            >
              {tr.overview.allocationStripGoPortfolio}
            </button>
          </div>
          {allocation.items.length === 0 ? (
            <div className="space-y-1 py-2" data-testid="overview-allocation-empty">
              <p className="text-xs text-slate-600">{tr.emptyStates.allocationTitle}</p>
              <button
                type="button"
                data-testid="overview-allocation-add-btn"
                onClick={onOpenTradeSheet ?? onOpenPortfolioTab}
                className="kr-text-link-btn inline-flex min-h-[48px] items-center text-xs"
              >
                Varlık ekle
              </button>
            </div>
          ) : (
            <PortfolioAllocationStrip
              summary={allocation}
              onSelectAssetClass={() => onOpenPortfolioTab()}
            />
          )}
        </section>
      </div>

      {/* 4. Son İşlemler (tam genişlik) */}
      <OverviewRecentRecordsCard
        cashflows={cashflows}
        recurringTemplates={recurringTemplates}
        customCategories={customCategories}
        onOpenBudgetTab={onOpenFireTab}
        onOpenCashflowSheet={onOpenCashflowSheet}
      />

      <p data-testid="overview-legal-disclaimer" className="text-center text-[11px] text-slate-500">
        {trLegal.shortDisclaimer}
      </p>
    </div>
  );
}
