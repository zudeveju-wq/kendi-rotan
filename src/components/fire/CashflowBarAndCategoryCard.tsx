"use client";

import React, { useMemo, useState } from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  buildCategoryBreakdown,
  toDecimal,
  type CashflowSummary,
  type MonthlyCashflowSummary,
} from "@/core/finance";
import { cashflowCategoryLabel, expenseCategoryColor, formatShortMonthTr, formatYearMonthTr } from "./cashflowLabels";

export interface CashflowBarAndCategoryCardProps {
  monthlySummaries: MonthlyCashflowSummary[];
  selectedMonth: string;
  selectedMonthSummary: CashflowSummary;
  onSelectMonth?: (month: string) => void;
  forcePrivate?: boolean;
}

/**
 * Gelir / Gider / Net gruplu sutun grafigi ve secili ayin kategori dagilimi karti.
 */
export function CashflowBarAndCategoryCard({
  monthlySummaries,
  selectedMonth,
  selectedMonthSummary,
  onSelectMonth,
  forcePrivate,
}: CashflowBarAndCategoryCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;
  const [breakdownMode, setBreakdownMode] = useState<"EXPENSE" | "INCOME">("EXPENSE");

  const visibleMonths = useMemo(
    () => monthlySummaries.filter((item) => item.period <= selectedMonth).slice(-6),
    [monthlySummaries, selectedMonth],
  );

  const maxAbsValue = useMemo(() => {
    let max = toDecimal("1");
    for (const item of visibleMonths) {
      const inc = toDecimal(item.totalIncome).abs();
      const exp = toDecimal(item.totalExpense).abs();
      const net = toDecimal(item.netCashflow).abs();
      if (inc.gt(max)) max = inc;
      if (exp.gt(max)) max = exp;
      if (net.gt(max)) max = net;
    }
    return max;
  }, [visibleMonths]);

  const expenseBreakdown = useMemo(
    () => buildCategoryBreakdown(selectedMonthSummary.expenseByCategory),
    [selectedMonthSummary.expenseByCategory],
  );
  const incomeBreakdown = useMemo(
    () => buildCategoryBreakdown(selectedMonthSummary.incomeByCategory),
    [selectedMonthSummary.incomeByCategory],
  );
  const activeBreakdown = breakdownMode === "EXPENSE" ? expenseBreakdown : incomeBreakdown;

  const svgWidth = 520;
  const svgHeight = 190;
  const chartTop = 16;
  const chartBottom = 154;
  const usableHeight = chartBottom - chartTop;

  const computeBarHeight = (raw: string): number => {
    if (masked) {
      return 48;
    }
    const val = toDecimal(raw).abs();
    if (val.lte(0) || maxAbsValue.lte(0)) {
      return 2;
    }
    return Math.max(3, Number(val.div(maxAbsValue).mul(usableHeight).toFixed(2)));
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section
        aria-label="Gelir / Gider / Net Sütun Grafiği"
        data-testid="cashflow-bar-chart-card"
        data-privacy-masked={masked ? "true" : "false"}
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Gelir / Gider / Net Sütun Grafiği
            </h3>
            <p className="text-xs text-slate-500">Son {visibleMonths.length} aylık nakit akışı karşılaştırması</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "var(--positive)" }} />
              Gelir
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "var(--negative)" }} />
              Gider
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "var(--accent-primary)" }} />
              Net
            </span>
          </div>
        </div>

        {visibleMonths.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Grafik için henüz aylık gelir veya gider kaydı yok.
          </p>
        ) : (
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            role="img"
            aria-label={masked ? "Gelir Gider Net sütun grafiği (gizli)" : "Gelir Gider Net sütun grafiği"}
            className="h-48 w-full"
          >
            <line x1={12} y1={chartBottom} x2={svgWidth - 12} y2={chartBottom} stroke="var(--border-subtle)" strokeWidth="1" />
            {visibleMonths.map((item, idx) => {
              const slotWidth = (svgWidth - 24) / visibleMonths.length;
              const groupCenter = 12 + slotWidth * idx + slotWidth / 2;
              const barW = Math.min(18, Math.max(8, (slotWidth - 18) / 3));
              const gap = 3;
              const totalGroupW = barW * 3 + gap * 2;
              const startX = groupCenter - totalGroupW / 2;

              const incH = computeBarHeight(item.totalIncome);
              const expH = computeBarHeight(item.totalExpense);
              const netH = computeBarHeight(item.netCashflow);
              const isNetNeg = toDecimal(item.netCashflow).lt(0);
              const isSelected = item.period === selectedMonth;

              return (
                <g
                  key={item.period}
                  data-period={item.period}
                  onClick={() => onSelectMonth?.(item.period)}
                  style={{ cursor: onSelectMonth ? "pointer" : "default" }}
                >
                  {isSelected ? (
                    <rect
                      x={startX - 5}
                      y={chartTop - 4}
                      width={totalGroupW + 10}
                      height={usableHeight + 8}
                      rx={4}
                      fill="var(--bg-surface-2)"
                    />
                  ) : null}
                  <rect
                    x={startX}
                    y={chartBottom - incH}
                    width={barW}
                    height={incH}
                    rx={2}
                    fill="var(--positive)"
                  />
                  <rect
                    x={startX + barW + gap}
                    y={chartBottom - expH}
                    width={barW}
                    height={expH}
                    rx={2}
                    fill="var(--negative)"
                  />
                  <rect
                    x={startX + (barW + gap) * 2}
                    y={chartBottom - netH}
                    width={barW}
                    height={netH}
                    rx={2}
                    fill={isNetNeg ? "var(--accent-gold)" : "var(--accent-primary)"}
                  />
                  <text
                    x={groupCenter}
                    y={chartBottom + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isSelected ? "700" : "500"}
                    fill="currentColor"
                    className={isSelected ? "text-slate-900" : "text-slate-600"}
                  >
                    {formatShortMonthTr(item.period)}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </section>

      <section
        aria-label="Kategori Dağılımı"
        data-testid="cashflow-category-breakdown-card"
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Kategori Dağılımı</h3>
            <p className="text-xs text-slate-500">{formatYearMonthTr(selectedMonth)}</p>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setBreakdownMode("EXPENSE")}
              className={`kr-touch-btn min-h-[48px] px-4 rounded-md border text-xs font-medium ${
                breakdownMode === "EXPENSE"
                  ? "kr-chip-active"
                  : "border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Giderler
            </button>
            <button
              type="button"
              onClick={() => setBreakdownMode("INCOME")}
              className={`kr-touch-btn min-h-[48px] px-4 rounded-md border text-xs font-medium ${
                breakdownMode === "INCOME"
                  ? "kr-chip-active"
                  : "border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Gelirler
            </button>
          </div>
        </div>

        {activeBreakdown.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Bu ay için {breakdownMode === "EXPENSE" ? "gider" : "gelir"} kategorisi kaydı yok.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {activeBreakdown.map((item) => {
              const pctNum = Math.max(2, Math.min(100, Number(item.sharePct) || 0));
              return (
                <li key={item.category} data-category={item.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{cashflowCategoryLabel(item.category)}</span>
                    <span className="kr-tabular text-slate-700">
                      <MaskedAmount amount={item.amount} currency="TRY" forcePrivate={masked} />{" "}
                      <span className="text-slate-500">
                        (<MaskedMetric value={item.sharePct} isPercentage maskWhenPrivate={false} forcePrivate={masked} />)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{
                        height: "100%",
                        width: masked ? "50%" : `${pctNum}%`,
                        backgroundColor:
                          breakdownMode === "EXPENSE"
                            ? expenseCategoryColor(item.category)
                            : "var(--positive-text)",
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
