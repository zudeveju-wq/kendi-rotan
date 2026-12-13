"use client";

import React, { useState } from "react";
import type { HoldingRecord, PortfolioTradeEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import {
  ASSET_CLASS_LABELS,
  PRIVACY_MASK,
  isCorporateActionEligibleAssetClass,
  quoteFractionDigits,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type CustomPortfolio,
  type HoldingDailyPerformance,
  type TradeSide,
} from "@/core/finance";
import {
  dailyChangeLabel,
  formatSharePctLabel,
  formatTrQuantity,
  holdingDetailHeading,
  holdingPortfolioSharePct,
  signedPctLabel,
  unitPriceTry,
} from "./portfolioPresentation";
import { HoldingDetailBreakdown } from "./HoldingDetailBreakdown";
import { HoldingDetailMenu } from "./HoldingDetailMenu";
import { HoldingInlineChart } from "./HoldingInlineChart";
import { HoldingTradeHistorySection } from "./HoldingTradeHistorySection";

export interface HoldingDetailSheetProps {
  holding: HoldingRecord;
  usdTryRate: string;
  totalPortfolioTry?: string;
  onClose: () => void;
  onAddTrade?: (side: TradeSide) => void;
  onEditHolding?: () => void;
  onCorporateAction?: () => void;
  onDeleteHolding?: () => void;
  onUpdateTrade?: (tradeId: string, patch: PortfolioTradeEditPatch) => void;
  onDeleteTrade?: (tradeId: string) => void;
  onRefreshHistoricalFx?: () => Promise<unknown> | void;
  refreshingHistoricalFx?: boolean;
  onOpenChart?: (symbol: string) => void;
  portfolios?: readonly CustomPortfolio[];
  holdingDaily?: HoldingDailyPerformance | null;
  dailyByHoldingId?: ReadonlyMap<string, HoldingDailyPerformance>;
  onMovePortfolio?: (targetPortfolioId: string) => void;
  portfolioBreakdown?: ReadonlyArray<HoldingRecord>;
  onSelectBreakdownHolding?: (holdingId: string) => void;
  isConsolidated?: boolean;
  tradePortfolioNames?: Record<string, string>;
}

function formatDerivedUnit(value: ReturnType<typeof toDecimal>): string {
  const scale = quoteFractionDigits(value);
  return value.toDecimalPlaces(scale).toFixed(scale);
}

export function HoldingDetailSheet({
  holding,
  usdTryRate,
  totalPortfolioTry,
  onClose,
  onAddTrade,
  onEditHolding,
  onCorporateAction,
  onDeleteHolding,
  onUpdateTrade,
  onDeleteTrade,
  onRefreshHistoricalFx,
  refreshingHistoricalFx,
  onOpenChart,
  portfolios,
  holdingDaily = null,
  dailyByHoldingId,
  onMovePortfolio,
  portfolioBreakdown,
  onSelectBreakdownHolding,
  isConsolidated,
  tradePortfolioNames,
}: HoldingDetailSheetProps) {
  const { isPrivacyMode } = usePrivacy();
  const [chartOpen, setChartOpen] = useState(false);

  const heading = holdingDetailHeading({
    symbol: holding.symbol,
    name: holding.name,
    assetClass: holding.assetClass,
    subType: holding.subType,
  });

  const safePortfolios = portfolios ? sanitizeCustomPortfolios(portfolios) : [];
  const currentPortfolioId =
    holding.portfolioId && safePortfolios.some((item) => item.id === holding.portfolioId)
      ? holding.portfolioId
      : safePortfolios.length > 0
        ? resolveFallbackPortfolioId(safePortfolios)
        : "";

  const qtyDec = toDecimal(holding.quantity);
  const isClosed = qtyDec.lte(0);
  const marketDec = toDecimal(holding.marketValueTry);
  const costDec = toDecimal(holding.costTry);
  const unrealizedTry = marketDec.minus(costDec);
  const unrealizedPct = costDec.gt(0) ? unrealizedTry.div(costDec).mul(100) : toDecimal("0");
  const isPositiveUnrealized = unrealizedTry.gte(0);

  const avgCostTry =
    holding.averageCostTry ??
    (qtyDec.gt(0) ? formatDerivedUnit(costDec.div(qtyDec)) : "0.0000");

  const trades = holding.trades ?? [];
  const realizedTryDec = toDecimal(holding.realizedPnlTry ?? "0");
  const realizedUsdDec = toDecimal(holding.realizedPnlUsd ?? "0");
  const hasSellOrRealized =
    trades.some((t) => t.side === "sell") || !realizedTryDec.isZero() || !realizedUsdDec.isZero();
  const isPositiveRealized = realizedTryDec.gte(0);

  const fxDec = toDecimal(usdTryRate);
  const marketUsd = fxDec.gt(0) ? marketDec.div(fxDec).toFixed(2) : "0.00";
  const costUsdHist = holding.costUsdHistorical;
  const avgCostUsdRaw =
    holding.averageCostUsdHistorical && toDecimal(holding.averageCostUsdHistorical).gt(0)
      ? holding.averageCostUsdHistorical
      : costUsdHist && toDecimal(costUsdHist).gt(0) && qtyDec.gt(0)
        ? formatDerivedUnit(toDecimal(costUsdHist).div(qtyDec))
        : fxDec.gt(0) && toDecimal(avgCostTry).gt(0)
          ? formatDerivedUnit(toDecimal(avgCostTry).div(fxDec))
          : null;
  const hasAvgCostUsd = Boolean(avgCostUsdRaw && toDecimal(avgCostUsdRaw).gt(0));
  const canShowChart = holding.assetClass !== "TL_CASH";
  const lastUnit =
    holding.unitPrice && toDecimal(holding.unitPrice).gt(0)
      ? holding.unitPrice
      : unitPriceTry(holding.marketValueTry, holding.quantity);
  const shareLabel =
    !isClosed && totalPortfolioTry && toDecimal(totalPortfolioTry).gt(0)
      ? formatSharePctLabel(holdingPortfolioSharePct(holding.marketValueTry, totalPortfolioTry))
      : null;

  return (
    <RecordEditSheet
      title={heading.title}
      subtitle={heading.subtitle}
      testId="holding-detail-sheet"
      closeButtonVariant="icon"
      headerRightExtra={
        <HoldingDetailMenu
          hasTrades={trades.length > 0}
          refreshingHistoricalFx={refreshingHistoricalFx}
          portfolios={safePortfolios}
          currentPortfolioId={currentPortfolioId}
          isConsolidated={Boolean(isConsolidated || (portfolioBreakdown && portfolioBreakdown.length > 1))}
          onEditHolding={onEditHolding}
          onCorporateAction={
            onCorporateAction && !isClosed && isCorporateActionEligibleAssetClass(holding.assetClass, holding.subType)
              ? onCorporateAction
              : undefined
          }
          onMovePortfolio={onMovePortfolio}
          onRefreshHistoricalFx={onRefreshHistoricalFx}
          onDeleteHolding={onDeleteHolding}
          onCloseSheet={onClose}
        />
      }
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-slate-200 kr-surface-subtle px-2.5 py-0.5 font-medium text-slate-700">
            {heading.chip ?? ASSET_CLASS_LABELS[holding.assetClass]}
          </span>
          {isClosed ? (
            <span className="rounded-full border bg-slate-200 px-2.5 py-0.5 font-medium text-slate-700">
              Kapanmış Pozisyon
            </span>
          ) : null}
          {shareLabel ? (
            <span
              data-testid="detail-portfolio-share"
              className="kr-tabular rounded-full border border-slate-200 kr-surface-subtle px-2.5 py-0.5 font-medium text-slate-700"
            >
              {tr.portfolio.detailSharePrefix} {shareLabel}
            </span>
          ) : null}
        </div>

        {/* Kompakt 3 butonluk üst aksiyon çubuğu: + Alım, - Satım, Grafik */}
        <div
          data-testid="holding-detail-action-bar"
          className="grid grid-cols-3 gap-2"
        >
          {onAddTrade ? (
            <button
              type="button"
              data-testid="detail-add-buy-button"
              onClick={() => onAddTrade("buy")}
              className="kr-btn-positive-soft kr-touch-btn text-xs font-semibold"
            >
              + Alım
            </button>
          ) : null}
          {onAddTrade && !isClosed ? (
            <button
              type="button"
              data-testid="detail-add-sell-button"
              onClick={() => onAddTrade("sell")}
              className="kr-btn-danger-soft kr-touch-btn text-xs font-semibold"
            >
              - Satım
            </button>
          ) : null}
          {canShowChart ? (
            <button
              type="button"
              aria-label={`${heading.title} grafiğini aç`}
              aria-pressed={chartOpen}
              data-testid={`holding-chart-${holding.id}`}
              onClick={() => {
                setChartOpen((prev) => !prev);
                onOpenChart?.(holding.symbol);
              }}
              className={`kr-touch-btn rounded-md border text-xs font-semibold ${
                chartOpen ? "kr-chip-active" : "kr-btn-secondary"
              }`}
            >
              Grafik
            </button>
          ) : null}
        </div>

        {chartOpen && canShowChart ? (
          <HoldingInlineChart holding={holding} usdTryRate={usdTryRate} />
        ) : null}

        {/* 2x2 Özet Grid: Adet, Ortalama Maliyet, Güncel Değer, Toplam K/Z */}
        <div data-testid="holding-detail-summary-grid" className="grid grid-cols-2 gap-2.5">
          <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
            <p className="text-[11px] uppercase text-slate-500">Adet</p>
            <p className="kr-tabular text-base font-bold text-slate-900" data-testid="detail-quantity">
              {isPrivacyMode ? PRIVACY_MASK : formatTrQuantity(holding.quantity)}
            </p>
            <p className="kr-tabular text-xs text-slate-500">
              {shareLabel ? `${tr.portfolio.detailSharePrefix} ${shareLabel}` : ASSET_CLASS_LABELS[holding.assetClass]}
            </p>
          </div>

          <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
            <p className="text-[11px] uppercase text-slate-500">Ortalama Maliyet</p>
            <p className="kr-tabular text-base font-bold text-slate-900" data-testid="detail-wac-try">
              <MaskedUnitPrice amount={avgCostTry} currency="TRY" />
            </p>
            {hasAvgCostUsd && avgCostUsdRaw ? (
              <p className="kr-tabular text-xs font-medium text-slate-600" data-testid="detail-wac-usd">
                ≈ <MaskedUnitPrice amount={avgCostUsdRaw} currency="USD" />
              </p>
            ) : null}
          </div>

          <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
            <p className="text-[11px] uppercase text-slate-500">Güncel Değer</p>
            <p className="kr-tabular text-base font-bold text-slate-900">
              <MaskedAmount amount={holding.marketValueTry} currency="TRY" />
            </p>
            <p className="kr-tabular text-xs text-slate-500" data-testid="detail-last-price">
              <MaskedUnitPrice amount={lastUnit} currency={holding.currency} />
            </p>
            <p className="kr-tabular text-xs text-slate-500">
              ≈ <MaskedAmount amount={marketUsd} currency="USD" />
            </p>
          </div>

          <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
            <p className="text-[11px] uppercase text-slate-500">Toplam K/Z</p>
            <p
              className="kr-tabular text-base font-bold"
              style={{
                color: isPositiveUnrealized ? "var(--positive-text)" : "var(--negative-text)",
              }}
            >
              <MaskedAmount amount={unrealizedTry.toFixed(2)} currency="TRY" />
            </p>
            <p className="kr-tabular text-xs text-slate-500">
              Getiri:{" "}
              <MaskedMetric
                value={unrealizedPct.toFixed(2)}
                isPercentage
                maskWhenPrivate={false}
              />
            </p>
          </div>
        </div>

        <div
          data-testid="detail-daily-change"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 kr-surface-subtle px-3 py-2 text-xs"
        >
          <span data-testid="detail-daily-label" className="font-medium text-slate-600">
            {dailyChangeLabel(holding.assetClass)}
          </span>
          <span className="kr-tabular font-semibold text-slate-900">
            {holdingDaily ? (
              <>
                {signedPctLabel(holdingDaily.dailyChangePct)}{" "}
                <MaskedAmount amount={holdingDaily.dailyDelta} currency={holdingDaily.currency} />
              </>
            ) : (
              "—"
            )}
          </span>
        </div>

        {/* Satış işlemi yoksa Gerçekleşen K/Z gizlenir */}
        {hasSellOrRealized ? (
          <div
            data-testid="detail-realized-pnl-box"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 kr-surface-subtle px-3 py-2 text-xs"
          >
            <span className="font-medium text-slate-600">Gerçekleşen K/Z</span>
            <span className="kr-tabular flex items-center gap-2">
              <strong
                data-testid="detail-realized-pnl"
                className="font-bold"
                style={{
                  color: isPositiveRealized ? "var(--positive-text)" : "var(--negative-text)",
                }}
              >
                <MaskedAmount amount={realizedTryDec.toFixed(2)} currency="TRY" />
              </strong>
              <span className="text-slate-500">
                (<MaskedAmount amount={realizedUsdDec.toFixed(2)} currency="USD" />)
              </span>
            </span>
          </div>
        ) : null}

        {portfolioBreakdown && portfolioBreakdown.length > 1 ? (
          <HoldingDetailBreakdown
            items={portfolioBreakdown}
            portfolios={safePortfolios}
            formatQty={formatTrQuantity}
            dailyByHoldingId={dailyByHoldingId}
            onSelectHolding={onSelectBreakdownHolding}
          />
        ) : null}

        {holding.corporateActions && holding.corporateActions.length > 0 ? (
          <div data-testid="detail-corporate-actions" className="space-y-1.5 rounded-md border border-slate-200 kr-surface-subtle p-2.5 text-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Kurumsal İşlemler ({holding.corporateActions.length})
            </p>
            <ul className="space-y-1">
              {holding.corporateActions.map((ca) => {
                const label = ca.kind === "bonus" ? `%${ca.ratePct ?? ca.ratioNumerator} Bedelsiz` : ca.kind === "rights" ? `%${ca.ratePct ?? ca.ratioNumerator} Bedelli` : `${ca.ratioNumerator}:${ca.ratioDenominator} Bölünme`;
                return (
                  <li key={ca.id} className="kr-tabular flex flex-wrap items-center justify-between gap-2 text-slate-700">
                    <span>{ca.effectiveDate.split("-").reverse().join(".")} · {label}</span>
                    <span className="font-medium text-slate-900">
                      {isPrivacyMode ? PRIVACY_MASK : `${formatTrQuantity(ca.preQuantity)} → ${formatTrQuantity(ca.postQuantity)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <HoldingTradeHistorySection
          trades={trades}
          formatQty={formatTrQuantity}
          tradePortfolioNames={tradePortfolioNames}
          onUpdateTrade={onUpdateTrade}
          onDeleteTrade={onDeleteTrade}
        />
      </div>
    </RecordEditSheet>
  );
}
