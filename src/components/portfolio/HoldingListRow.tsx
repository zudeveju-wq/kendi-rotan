"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { tr } from "@/content/tr";
import {
  PRIVACY_MASK,
  isBefasStateContributionFund,
  toDecimal,
  type CustomPortfolio,
  type DailyDisplayCurrency,
  type HoldingDailyPerformance,
} from "@/core/finance";
import {
  formatCompactPct,
  formatSharePctLabel,
  holdingCategorySharePct,
  holdingDisplaySymbol,
  holdingPortfolioSharePct,
  holdingQuoteSuffix,
  isHoldingPriceStale24h,
  metricTone,
  portfolioHoldingTitle,
  signedPctLabel,
  STALE_PRICE_LABEL,
  tryToUsd,
  unitPriceTry,
  unrealizedPnl,
  type MetricTone,
  type PortfolioViewMode,
} from "./portfolioPresentation";

export interface HoldingListRowProps {
  holding: HoldingRecord;
  groupLabel?: string;
  groupTotalValueTry?: string;
  isSingleInCategory?: boolean;
  totalPortfolioTry?: string;
  usdTryRate?: string;
  viewMode: PortfolioViewMode;
  dailyCurrency: DailyDisplayCurrency;
  holdingDaily: HoldingDailyPerformance | null;
  safePortfolios: readonly CustomPortfolio[];
  fallbackPortfolioId: string;
  onSelectDetail: (id: string) => void;
  onMoveHoldingPortfolio?: (holdingId: string, targetPortfolioId: string) => void;
}

function formatQty(raw: string): string {
  try {
    return toDecimal(raw).toDecimalPlaces(4).toString();
  } catch {
    return raw;
  }
}

function toneTextColor(tone: MetricTone): string {
  return tone === "positive"
    ? "var(--positive-text)"
    : tone === "negative"
      ? "var(--negative-text)"
      : "var(--text-secondary)";
}

/**
 * Tekil varlık satırı: temiz ayırıcılar (fazla `·` yok), uzun adlarda taşma koruması
 * ve satır içi `Portföy:` taşıma seçicisi.
 */
export function HoldingListRow({
  holding,
  groupLabel,
  groupTotalValueTry,
  isSingleInCategory = false,
  totalPortfolioTry,
  usdTryRate,
  viewMode,
  dailyCurrency,
  holdingDaily,
  safePortfolios,
  fallbackPortfolioId,
  onSelectDetail,
  onMoveHoldingPortfolio,
}: HoldingListRowProps) {
  const { isPrivacyMode } = usePrivacy();
  const valueMode = viewMode === "value";
  const pnl = unrealizedPnl(String(holding.marketValueTry), String(holding.costTry));
  const unit = unitPriceTry(String(holding.marketValueTry), String(holding.quantity));
  const title = portfolioHoldingTitle(holding.symbol, holding.name);
  const pnlTone = metricTone(pnl.pnlPct);
  const dailyTone: MetricTone = holdingDaily ? metricTone(holdingDaily.dailyChangePct) : "flat";
  const dailyPositivePrefix =
    holdingDaily && !isPrivacyMode && toDecimal(holdingDaily.dailyDelta).gt(0) ? "+" : "";
  const secondary = usdTryRate
    ? { amount: tryToUsd(String(holding.marketValueTry), usdTryRate), currency: "USD" as const }
    : { amount: unit, currency: "TRY" as const };
  const hasPositiveVal = toDecimal(holding.marketValueTry).gt(0);
  const portfolioShare =
    hasPositiveVal && totalPortfolioTry && toDecimal(totalPortfolioTry).gt(0)
      ? holdingPortfolioSharePct(String(holding.marketValueTry), totalPortfolioTry)
      : null;
  const categoryShare =
    hasPositiveVal && groupTotalValueTry && toDecimal(groupTotalValueTry).gt(0)
      ? holdingCategorySharePct(String(holding.marketValueTry), groupTotalValueTry)
      : null;
  const constituentCount =
    (holding as HoldingRecord & { constituentHoldings?: HoldingRecord[] }).constituentHoldings
      ?.length ?? 1;
  const isStalePrice = isHoldingPriceStale24h(holding);

  const metaParts: React.ReactNode[] = [];
  if (title.secondaryName) {
    metaParts.push(
      <span key="name" className="min-w-0 max-w-[160px] truncate">
        {title.secondaryName}
      </span>,
    );
  }
  metaParts.push(
    <span key="qty" className="kr-tabular shrink-0">
      {isPrivacyMode ? PRIVACY_MASK : formatQty(holding.quantity)} adet
    </span>,
  );
  if (valueMode && toDecimal(unit).gt(0)) {
    metaParts.push(
      <span
        key="unit"
        className="kr-tabular shrink-0 text-[11px] opacity-80"
        data-testid={`holding-unit-price-${holding.id}`}
      >
        <MaskedUnitPrice amount={unit} currency="TRY" />
      </span>,
    );
  }
  if (portfolioShare || categoryShare) {
    const shareFragments: string[] = [];
    if (isSingleInCategory && portfolioShare) {
      shareFragments.push(`${tr.portfolio.holdingSharePrefix} ${formatSharePctLabel(portfolioShare)}`);
    } else {
      if (portfolioShare) {
        shareFragments.push(
          `${tr.portfolio.holdingPortfolioShareLabel} %${formatCompactPct(portfolioShare)}`,
        );
      }
      if (categoryShare && groupLabel) {
        shareFragments.push(`${groupLabel} %${formatCompactPct(categoryShare)}`);
      }
    }
    if (shareFragments.length > 0) {
      metaParts.push(
        <span
          key="share"
          data-testid={`holding-portfolio-share-${holding.id}`}
          className="kr-tabular shrink-0 text-[11px] font-medium opacity-85"
        >
          {shareFragments.join(" · ")}
        </span>,
      );
    }
  }

  const barShare = categoryShare ?? portfolioShare;

  return (
    <li
      data-testid={`holding-row-${holding.id}`}
      data-symbol={holding.symbol}
      className="min-w-0 border-b border-slate-100 last:border-b-0"
    >
      <button
        type="button"
        data-testid={`holding-detail-trigger-${holding.id}`}
        onClick={() => onSelectDetail(holding.id)}
        className="kr-holding-row min-w-0"
      >
        <span className="kr-holding-id min-w-0">
          <span className="kr-holding-id-text min-w-0">
            <span className="kr-holding-symbol-line min-w-0">
              <span className="kr-holding-symbol truncate">
                {holdingDisplaySymbol(title.symbol)}
              </span>
              <span className="kr-holding-quote shrink-0">
                {holdingQuoteSuffix(holding.assetClass, holding.currency)}
              </span>
            </span>
            <span className="kr-holding-sub flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {metaParts.map((part, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 ? (
                    <span aria-hidden="true" className="opacity-60">
                      ·
                    </span>
                  ) : null}
                  {part}
                </React.Fragment>
              ))}
              {isBefasStateContributionFund(holding) ? (
                <span
                  data-testid={`holding-bes-state-badge-${holding.id}`}
                  className="kr-badge-amber text-[11px]"
                >
                  Devlet Katkısı (BEFAS)
                </span>
              ) : null}
              {constituentCount > 1 ? (
                <span
                  data-testid={`holding-consolidated-badge-${holding.id}`}
                  className="kr-badge-neutral text-[11px]"
                >
                  {constituentCount} portföy
                </span>
              ) : null}
              {isStalePrice ? (
                <span
                  data-testid={`holding-stale-price-${holding.id}`}
                  className="kr-badge-amber text-[11px]"
                >
                  {STALE_PRICE_LABEL}
                </span>
              ) : null}
            </span>
          </span>
        </span>
        <span className="kr-holding-value shrink-0">
          <span className="kr-tabular kr-holding-value-main">
            <MaskedAmount amount={holding.marketValueTry} currency="TRY" className="kr-tabular" />
          </span>
          <span className="kr-tabular kr-holding-value-sub">
            {usdTryRate ? (
              <MaskedAmount
                amount={secondary.amount}
                currency={secondary.currency}
                className="kr-tabular"
              />
            ) : (
              <MaskedUnitPrice
                amount={secondary.amount}
                currency={secondary.currency}
                className="kr-tabular"
              />
            )}
          </span>
        </span>
        <span className="kr-holding-pnl shrink-0">
          {valueMode ? (
            <>
              <span
                data-testid={`holding-daily-pct-${holding.id}`}
                data-tone={dailyTone}
                className="kr-pnl-pill"
              >
                {holdingDaily ? signedPctLabel(holdingDaily.dailyChangePct) : tr.portfolio.dailyUnavailable}
              </span>
              <span
                data-testid={`holding-daily-amt-${holding.id}`}
                className="kr-tabular kr-holding-pnl-amt"
                style={{ color: holdingDaily ? toneTextColor(dailyTone) : "var(--text-secondary)" }}
              >
                {holdingDaily ? (
                  <>
                    {dailyPositivePrefix}
                    <MaskedAmount
                      amount={holdingDaily.dailyDelta}
                      currency={dailyCurrency}
                      className="kr-tabular"
                    />
                  </>
                ) : (
                  tr.portfolio.dailyUnavailable
                )}
              </span>
            </>
          ) : (
            <>
              <span
                data-testid={`holding-pnl-${holding.id}`}
                data-tone={pnlTone}
                className="kr-pnl-pill"
              >
                {signedPctLabel(pnl.pnlPct)}
              </span>
              <span
                data-testid={`holding-pnl-amt-${holding.id}`}
                className="kr-tabular kr-holding-pnl-amt"
                style={{ color: toneTextColor(pnlTone) }}
              >
                <MaskedAmount amount={pnl.pnlTry} currency="TRY" className="kr-tabular" />
              </span>
              {holdingDaily ? (
                <span
                  data-testid={`holding-pnl-daily-${holding.id}`}
                  className="kr-tabular text-[11px] font-medium"
                  style={{ color: toneTextColor(dailyTone) }}
                >
                  {tr.portfolio.todayLabel} {dailyPositivePrefix}
                  <MaskedAmount
                    amount={holdingDaily.dailyDelta}
                    currency={dailyCurrency}
                    className="kr-tabular"
                  />{" "}
                  ({signedPctLabel(holdingDaily.dailyChangePct)})
                </span>
              ) : null}
            </>
          )}
        </span>
        {barShare !== null ? (
          <span
            role="progressbar"
            aria-label={`${holdingDisplaySymbol(title.symbol)} ${tr.portfolio.holdingCategoryWeightAria}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={toDecimal(barShare).toNumber()}
            data-testid={`holding-weight-bar-${holding.id}`}
            className="col-span-full mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
          >
            <span
              data-testid={`holding-weight-fill-${holding.id}`}
              className="block h-full rounded-full transition-all"
              style={{ width: `${barShare}%`, backgroundColor: "var(--accent-primary)" }}
            />
          </span>
        ) : null}
      </button>
      {onMoveHoldingPortfolio && safePortfolios.length > 1 && constituentCount <= 1 ? (
        <div className="flex min-w-0 items-center justify-end gap-1.5 border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-600">
          <span className="shrink-0">{tr.customPortfolios.moveLabel}:</span>
          <select
            aria-label={`${holding.symbol} ${tr.customPortfolios.moveAria}`}
            data-testid={`holding-move-portfolio-${holding.id}`}
            value={
              holding.portfolioId && safePortfolios.some((p) => p.id === holding.portfolioId)
                ? holding.portfolioId
                : fallbackPortfolioId
            }
            onChange={(e) => onMoveHoldingPortfolio(holding.id, e.target.value)}
            className="input-field max-w-[180px] min-w-0 truncate py-1 text-xs"
          >
            {safePortfolios.map((pf) => (
              <option key={pf.id} value={pf.id}>
                {pf.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </li>
  );
}
