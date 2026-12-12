"use client";

import { tr } from "@/content/tr";
import React, { useMemo, useState } from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import {
  FIRE_EXTRA_SAVINGS_MAX_STEPS,
  FIRE_RETURN_MAX_STEPS,
  compareFireWhatIf,
  extraSavingsFromSteps,
  formatSliderReturnLabel,
  parseSliderStep,
  realReturnFromSteps,
  returnStepsFromRatio,
  type FireMilestone,
} from "@/core/finance/fireMilestones";

export interface FireMilestonesCardProps {
  annualExpense: string;
  currentPortfolio: string;
  monthlyContribution: string;
  expectedRealReturn: string;
  withdrawalRate?: string;
  monthlyIncome?: string;
  asOfIsoDate: string;
}

function MilestoneRow({ milestone }: { milestone: FireMilestone }) {
  return (
    <li
      data-testid={`fire-milestone-${milestone.pct}`}
      className="min-w-0 rounded-md border border-slate-100 bg-slate-50 p-2.5 sm:p-3"
    >
      <div className="flex items-center justify-between gap-1.5">
        <p className="text-sm font-semibold text-slate-900">%{milestone.pct}</p>
        {milestone.isCompleted ? (
          <span className="kr-badge-emerald shrink-0" data-testid={`fire-milestone-${milestone.pct}-done`}>
            Tamamlandı
          </span>
        ) : null}
      </div>
      <p className="kr-tabular mt-1 whitespace-nowrap text-sm font-semibold text-slate-900">
        <MaskedAmount amount={milestone.targetAmount} currency="TRY" className="kr-tabular whitespace-nowrap" />
      </p>
      <p className="kr-tabular mt-1 break-words text-xs text-slate-600">
        <MaskedMetric
          value={milestone.completionPct}
          isPercentage
          maskWhenPrivate={false}
          className="kr-tabular"
        />
        {" · "}
        {milestone.horizonLabel}
        {milestone.estimatedYear !== null ? ` · ${milestone.estimatedYear}` : ""}
      </p>
    </li>
  );
}

/**
 * Hedef ara kilometre taşları ve ana kayıtları değiştirmeyen Ne Olur simülasyonu.
 */
export function FireMilestonesCard({
  annualExpense,
  currentPortfolio,
  monthlyContribution,
  expectedRealReturn,
  withdrawalRate = "0.04",
  monthlyIncome,
  asOfIsoDate,
}: FireMilestonesCardProps) {
  const baselineReturnSteps = useMemo(() => {
    try {
      return returnStepsFromRatio(expectedRealReturn);
    } catch {
      return returnStepsFromRatio("0.05");
    }
  }, [expectedRealReturn]);

  const [extraSteps, setExtraSteps] = useState(0);
  const [returnSteps, setReturnSteps] = useState(baselineReturnSteps);
  const [returnBaseline, setReturnBaseline] = useState(baselineReturnSteps);

  if (baselineReturnSteps !== returnBaseline) {
    setReturnBaseline(baselineReturnSteps);
    setReturnSteps(baselineReturnSteps);
  }

  const extraAmount = extraSavingsFromSteps(extraSteps);
  const simulatedReturn = realReturnFromSteps(returnSteps);
  const returnLabel = formatSliderReturnLabel(returnSteps);

  const comparison = useMemo(() => {
    try {
      return compareFireWhatIf(
        {
          annualExpense,
          currentPortfolio,
          monthlyContribution,
          withdrawalRate,
          expectedRealReturn,
          ...(monthlyIncome !== undefined ? { monthlyIncome } : {}),
        },
        extraAmount,
        simulatedReturn,
        asOfIsoDate,
      );
    } catch {
      return null;
    }
  }, [
    annualExpense,
    asOfIsoDate,
    currentPortfolio,
    expectedRealReturn,
    extraAmount,
    monthlyContribution,
    monthlyIncome,
    simulatedReturn,
    withdrawalRate,
  ]);

  const reset = () => {
    setExtraSteps(0);
    setReturnSteps(baselineReturnSteps);
  };

  return (
    <section
      aria-label={tr.planning.milestonesAria}
      data-testid="fire-milestones-card"
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-4"
    >
      <div>
        <h2 className="text-base font-semibold text-slate-900">{tr.planning.milestonesTitle}</h2>
        <p className="text-xs text-slate-500">
          Hedef portföyün %25, %50, %75 ve %100 eşikleri. Kaydırıcılar ana kayıtlarını değiştirmez.
        </p>
      </div>

      {comparison ? (
        <ul className="grid grid-cols-2 gap-2.5">
          {comparison.simulatedPlan.milestones.map((milestone) => (
            <MilestoneRow key={milestone.pct} milestone={milestone} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-500">Kilometre taşları için geçerli bir yıllık harcama girin.</p>
      )}

      <div className="space-y-3 rounded-md border border-slate-100 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">{tr.planning.whatIfTitle}</h3>
          <button
            type="button"
            data-testid="fire-whatif-reset"
            onClick={reset}
            className="kr-touch-btn rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Sıfırla
          </button>
        </div>

        <label className="block text-xs text-slate-600">
          Aylık Ek Tasarruf
          <input
            type="range"
            min={0}
            max={FIRE_EXTRA_SAVINGS_MAX_STEPS}
            step={1}
            value={extraSteps}
            aria-label="Aylık ek tasarruf simülasyonu"
            data-testid="fire-extra-savings-slider"
            onChange={(event) => {
              try {
                setExtraSteps(parseSliderStep(event.target.value, FIRE_EXTRA_SAVINGS_MAX_STEPS));
              } catch {
                setExtraSteps(0);
              }
            }}
            className="mt-2 min-h-[48px] w-full cursor-pointer"
          />
          <span className="kr-tabular mt-1 block text-sm font-semibold text-slate-900" data-testid="fire-extra-savings-value">
            +<MaskedAmount amount={extraAmount} currency="TRY" className="kr-tabular" />
          </span>
        </label>

        <label className="block text-xs text-slate-600">
          Yıllık Reel Getiri
          <input
            type="range"
            min={0}
            max={FIRE_RETURN_MAX_STEPS}
            step={1}
            value={returnSteps}
            aria-label="Yıllık reel getiri simülasyonu"
            aria-valuetext={returnLabel}
            data-testid="fire-return-slider"
            onChange={(event) => {
              try {
                setReturnSteps(parseSliderStep(event.target.value, FIRE_RETURN_MAX_STEPS));
              } catch {
                setReturnSteps(baselineReturnSteps);
              }
            }}
            className="mt-2 min-h-[48px] w-full cursor-pointer"
          />
          <span className="kr-tabular mt-1 block text-sm font-semibold text-slate-900" data-testid="fire-return-value">
            {returnLabel}
          </span>
        </label>

        {comparison ? (
          <div data-testid="fire-whatif-result" className="rounded-md bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">{tr.planning.whatIfHorizonLabel}</p>
            <p className="kr-tabular mt-1 text-base font-semibold text-slate-900" data-testid="fire-whatif-horizon">
              {comparison.simulatedHorizonLabel}
              {comparison.simulatedEstimatedYear !== null ? ` · ${comparison.simulatedEstimatedYear}` : ""}
            </p>
            <p className="kr-tabular mt-1 text-sm font-medium text-slate-700" data-testid="fire-whatif-saved">
              {comparison.savedLabel}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
