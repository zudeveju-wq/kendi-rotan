"use client";

import React from "react";
import {
  buildFireGoalExplanation,
  type FireGoalExplanationInput,
} from "@/components/explanation/buildExplanations";
import { CalculationInfoButton } from "@/components/explanation/CalculationInfoButton";
import { convertTryToDisplay, type DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { toDecimal, type FinancialXRayResult } from "@/core/finance";

export interface OverviewCompassCardProps {
  xray: FinancialXRayResult;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  fireGoalExplanation?: FireGoalExplanationInput;
  onOpenFireTab: () => void;
}

const GAUGE_R = 66;
const GAUGE_C = 2 * Math.PI * GAUGE_R;
const TICKS = Array.from({ length: 24 }, (_, idx) => idx);

/**
 * KR03-A Özet sağ pusula kartı:
 * Yalnızca gerçek FIRE hedef ilerlemesini ve katkı/borç özetini gösterir.
 */
export function OverviewCompassCard({
  xray,
  displayCurrency,
  usdTryRate,
  fireGoalExplanation,
  onOpenFireTab,
}: OverviewCompassCardProps) {
  const firePayload = fireGoalExplanation ? buildFireGoalExplanation(fireGoalExplanation) : null;
  const { isPrivacyMode } = usePrivacy();
  const pctDec = toDecimal(xray.fireProgressPct);
  const safePctDec = pctDec.isNegative() ? toDecimal("0") : pctDec;
  const formattedPct = safePctDec.toFixed(2).replace(".", ",");
  const clampedDec = safePctDec.gt(100) ? toDecimal("100") : safePctDec;
  const geomRatio = clampedDec.div(100).toNumber();
  const dashOffset = geomRatio >= 1 ? 0 : GAUGE_C * (1 - geomRatio);
  const angleRad = (geomRatio * 360 - 90) * (Math.PI / 180);
  const markerX = 84 + GAUGE_R * Math.cos(angleRad);
  const markerY = 84 + GAUGE_R * Math.sin(angleRad);

  const ownContribDisplay = convertTryToDisplay(xray.ownContributionTry, displayCurrency, usdTryRate);
  const hasDebt = xray.debtActiveCount > 0 && toDecimal(xray.debtTotalRemainingTry).gt(0);
  const secondaryLabel = hasDebt ? "Aktif Borç" : "Piyasa Büyümesi";
  const secondaryAmount = hasDebt
    ? convertTryToDisplay(xray.debtTotalRemainingTry, displayCurrency, usdTryRate)
    : convertTryToDisplay(xray.marketGrowthTry, displayCurrency, usdTryRate);

  return (
    <aside
      aria-label="Finansal özgürlük hedef ilerlemesi"
      data-testid="overview-compass-card"
      data-kr-card="true"
      className="kr-paper-card kr-compass-card min-w-0"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="kr-eyebrow">Finansal Özgürlük</p>
          <h2 className="kr-card-serif-title">Hedef ilerlemesi</h2>
        </div>
        <CalculationInfoButton
          payload={firePayload}
          tone="paper"
          testId="compass-fire-info-btn"
        />
      </div>

      <div
        className="kr-gauge-wrap"
        role="img"
        aria-label={isPrivacyMode ? "Hedef ilerlemesi gizli" : `Finansal özgürlük hedef ilerlemesi yüzde ${formattedPct}`}
      >
        <svg viewBox="0 0 168 168" aria-hidden="true" focusable="false">
          {TICKS.map((idx) => {
            const rad = ((idx * 15 - 90) * Math.PI) / 180;
            const isMajor = idx % 6 === 0;
            const r1 = isMajor ? 77 : 79;
            const r2 = 82;
            return (
              <line
                key={idx}
                x1={84 + r1 * Math.cos(rad)}
                y1={84 + r1 * Math.sin(rad)}
                x2={84 + r2 * Math.cos(rad)}
                y2={84 + r2 * Math.sin(rad)}
                stroke="var(--kr-paper-line-strong)"
                strokeWidth={isMajor ? 1.6 : 1.2}
                strokeLinecap="round"
              />
            );
          })}
          <circle
            cx="84"
            cy="84"
            r={GAUGE_R}
            fill="none"
            stroke="var(--kr-paper-line)"
            strokeWidth="9"
          />
          {!isPrivacyMode && geomRatio > 0 ? (
            <>
              <circle
                cx="84"
                cy="84"
                r={GAUGE_R}
                fill="none"
                stroke="var(--kr-clay)"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={GAUGE_C}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 84 84)"
              />
              <circle
                cx={markerX}
                cy={markerY}
                r="6"
                fill="var(--kr-paper-surface)"
                stroke="var(--kr-clay)"
                strokeWidth="3.5"
              />
            </>
          ) : null}
        </svg>

        <div className="kr-gauge-center">
          {isPrivacyMode ? (
            <>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <rect x="5" y="11" width="14" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 1 1 8 0v4" />
              </svg>
              <span className="kr-gauge-unit">Gizli</span>
            </>
          ) : (
            <>
              <strong className="kr-gauge-value kr-tabular">%{formattedPct}</strong>
              <span className="kr-gauge-unit">Hedef</span>
            </>
          )}
        </div>
      </div>

      <p className="text-center text-xs leading-relaxed text-slate-600">
        {isPrivacyMode
          ? "Hedef süresi gizlilik modunda maskelendi."
          : `Tahmini hedef süresi: ${xray.fireRunwayLabel}`}
      </p>

      <dl className="kr-capital-list">
        <div className="kr-capital-item">
          <dt>Kendi Katkın</dt>
          <dd className="kr-tabular">
            <MaskedAmount amount={ownContribDisplay} currency={displayCurrency} />
          </dd>
        </div>
        <div className="kr-capital-item">
          <dt>{secondaryLabel}</dt>
          <dd className="kr-tabular">
            <MaskedAmount amount={secondaryAmount} currency={displayCurrency} />
          </dd>
        </div>
      </dl>

      <button
        type="button"
        data-testid="overview-open-fire-link"
        onClick={onOpenFireTab}
        className="kr-text-link-btn"
      >
        <span>Bütçe ve hedefi aç</span>
        <span aria-hidden="true">→</span>
      </button>
    </aside>
  );
}
