"use client";

import React, { useMemo } from "react";
import Decimal from "decimal.js";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { toDecimal, type CashflowSummary, type MonthlyCashflowSummary } from "@/core/finance";
import { formatShortMonthTr, formatYearMonthTr } from "./cashflowLabels";

export interface CashflowComboChartCardProps {
  monthlySummaries: MonthlyCashflowSummary[];
  selectedMonth: string;
  selectedMonthSummary: CashflowSummary;
  onSelectMonth?: (month: string) => void;
  masked: boolean;
}

const ZERO = new Decimal(0);

function formatGroupedIntegerTr(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatAxisTry(val: Decimal): string {
  if (val.isZero()) return "0";
  const sign = val.lt(0) ? "-" : "";
  const abs = val.abs();
  const roundedInt = abs.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (roundedInt.isZero()) return "0";
  if (roundedInt.lt(10_000)) {
    return `${sign}${formatGroupedIntegerTr(roundedInt.toFixed(0))}`;
  }
  if (abs.lt(1_000_000)) {
    const thousands = abs.div(1_000).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    if (thousands.lt(1_000)) {
      return `${sign}${thousands.toFixed(0)} bin`;
    }
  }
  const millions = abs.div(1_000_000).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  const [intPart, fracPart] = millions.toString().split(".");
  const groupedInt = formatGroupedIntegerTr(intPart);
  return fracPart ? `${sign}${groupedInt},${fracPart} mn` : `${sign}${groupedInt} mn`;
}

/**
 * Aylık Nakit Akışı Birleşik Grafiği (Combo Chart).
 * Gizlilik modunda SVG çizimi ve eksenleri DOM'dan çıkarır; net metin rengini nötr tutar.
 */
export function CashflowComboChartCard({
  monthlySummaries,
  selectedMonth,
  selectedMonthSummary,
  onSelectMonth,
  masked,
}: CashflowComboChartCardProps) {
  const visibleMonths = useMemo(
    () => monthlySummaries.filter((item) => item.period <= selectedMonth).slice(-6),
    [monthlySummaries, selectedMonth],
  );

  const { yMin, yMax } = useMemo(() => {
    let max = new Decimal(1);
    let min = ZERO;
    for (const item of visibleMonths) {
      const inc = toDecimal(item.totalIncome);
      const exp = toDecimal(item.totalExpense);
      const net = toDecimal(item.netCashflow);
      if (inc.gt(max)) max = inc;
      if (exp.gt(max)) max = exp;
      if (net.gt(max)) max = net;
      if (net.lt(min)) min = net;
    }
    return { yMin: min, yMax: max };
  }, [visibleMonths]);

  const selectedSummaryRow = useMemo(() => {
    const matched = visibleMonths.find((item) => item.period === selectedMonth);
    return (
      matched ?? {
        period: selectedMonth,
        totalIncome: selectedMonthSummary.totalIncome,
        totalExpense: selectedMonthSummary.totalExpense,
        netCashflow: selectedMonthSummary.netCashflow,
      }
    );
  }, [selectedMonth, selectedMonthSummary, visibleMonths]);

  const svgWidth = 540;
  const svgHeight = 196;
  const leftPad = 60;
  const rightPad = 14;
  const chartTop = 16;
  const chartBottom = 156;
  const usableHeight = chartBottom - chartTop;
  const span = useMemo(
    () => (yMax.minus(yMin).gt(0) ? yMax.minus(yMin) : new Decimal(1)),
    [yMax, yMin],
  );

  const valueToY = React.useCallback(
    (val: Decimal): number =>
      chartTop + Number(yMax.minus(val).div(span).mul(usableHeight).toFixed(2)),
    [chartTop, span, usableHeight, yMax],
  );

  const zeroY = valueToY(ZERO);
  const axisTicks = useMemo(() => {
    const ticks: Array<{ label: string; y: number }> = [
      { label: formatAxisTry(yMax), y: valueToY(yMax) },
    ];
    if (yMin.lt(0)) {
      ticks.push({ label: "0", y: valueToY(ZERO) });
      ticks.push({ label: formatAxisTry(yMin), y: valueToY(yMin) });
    } else {
      const mid = yMax.div(2);
      ticks.push({ label: formatAxisTry(mid), y: valueToY(mid) });
      ticks.push({ label: "0", y: chartBottom });
    }
    return ticks;
  }, [chartBottom, valueToY, yMax, yMin]);

  const slotWidth =
    visibleMonths.length > 0 ? (svgWidth - leftPad - rightPad) / visibleMonths.length : 1;
  const barW = Math.min(22, Math.max(10, (slotWidth - 22) / 2.4));
  const barGap = 4;
  const totalGroupW = barW * 2 + barGap;

  const monthCoords = visibleMonths.map((item, idx) => {
    const groupCenter = leftPad + slotWidth * idx + slotWidth / 2;
    const startX = groupCenter - totalGroupW / 2;
    const incY = valueToY(toDecimal(item.totalIncome));
    const expY = valueToY(toDecimal(item.totalExpense));
    const netY = valueToY(toDecimal(item.netCashflow));
    return { item, groupCenter, startX, incY, expY, netY };
  });

  const trendPoints = monthCoords
    .map((c) => `${c.groupCenter.toFixed(1)},${c.netY.toFixed(1)}`)
    .join(" ");
  const isSelectedNetPositive = toDecimal(selectedSummaryRow.netCashflow).gte(0);
  const netColor = masked
    ? "var(--text-secondary)"
    : isSelectedNetPositive
      ? "var(--positive-text)"
      : "var(--negative-text)";

  return (
    <section
      aria-label="Aylık Nakit Akışı Birleşik Grafiği"
      data-testid="cashflow-bar-chart-card"
      data-privacy-masked={masked ? "true" : "false"}
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Aylık Nakit Akışı</h3>
          <p className="text-xs text-slate-500">
            Son {visibleMonths.length} ay · Gelir, Gider &amp; Net Akış
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: "var(--positive)" }}
            />
            Gelir
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: "var(--negative)" }}
            />
            Gider
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: "var(--accent-primary)" }}
            />
            Net
          </span>
        </div>
      </div>

      <div
        data-testid="cashflow-combo-selected-summary"
        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
      >
        <span className="font-semibold text-slate-700">{formatYearMonthTr(selectedMonth)}</span>
        <div className="kr-tabular flex flex-wrap items-center gap-3">
          <span style={{ color: "var(--positive-text)" }} className="font-semibold">
            Gelir:{" "}
            <MaskedAmount
              amount={selectedSummaryRow.totalIncome}
              currency="TRY"
              forcePrivate={masked}
            />
          </span>
          <span style={{ color: "var(--negative-text)" }} className="font-semibold">
            Gider:{" "}
            <MaskedAmount
              amount={selectedSummaryRow.totalExpense}
              currency="TRY"
              forcePrivate={masked}
            />
          </span>
          <span className="font-bold" style={{ color: netColor }}>
            Net:{" "}
            <MaskedAmount
              amount={selectedSummaryRow.netCashflow}
              currency="TRY"
              forcePrivate={masked}
            />
          </span>
        </div>
      </div>

      {masked ? (
        <div
          data-testid="cashflow-chart-privacy-placeholder"
          className="rounded-md border border-dashed border-slate-200 px-4 py-6 text-center text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Grafik gizlilik modunda gizlendi.
        </div>
      ) : visibleMonths.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          Grafik için henüz aylık gelir veya gider kaydı yok.
        </p>
      ) : (
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          role="img"
          aria-label="Aylık nakit akışı birleşik grafiği"
          className="h-52 w-full"
        >
          {axisTicks.map((tick, idx) => (
            <g key={`${tick.label}-${idx}`}>
              <line
                x1={leftPad}
                y1={tick.y}
                x2={svgWidth - rightPad}
                y2={tick.y}
                stroke="var(--border-subtle)"
                strokeDasharray={tick.label === "0" ? undefined : "3 3"}
                strokeWidth="1"
              />
              <text
                x={leftPad - 6}
                y={tick.y + 4}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-secondary)"
                className="kr-tabular"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {monthCoords.map(({ item, groupCenter, startX, incY, expY }) => {
            const incH = Math.max(2, zeroY - incY);
            const expH = Math.max(2, zeroY - expY);
            const isSelected = item.period === selectedMonth;
            return (
              <g
                key={item.period}
                data-period={item.period}
                data-testid={`cashflow-month-group-${item.period}`}
                onClick={() => onSelectMonth?.(item.period)}
                style={{ cursor: onSelectMonth ? "pointer" : "default" }}
              >
                {isSelected ? (
                  <rect
                    x={startX - 6}
                    y={chartTop - 4}
                    width={totalGroupW + 12}
                    height={usableHeight + 8}
                    rx={4}
                    fill="var(--bg-surface-2)"
                  />
                ) : null}
                <rect
                  x={startX}
                  y={Math.min(incY, zeroY)}
                  width={barW}
                  height={incH}
                  rx={2}
                  fill="var(--positive)"
                />
                <rect
                  x={startX + barW + barGap}
                  y={Math.min(expY, zeroY)}
                  width={barW}
                  height={expH}
                  rx={2}
                  fill="var(--negative)"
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

          {monthCoords.length >= 2 ? (
            <polyline
              data-testid="cashflow-net-trend-line"
              fill="none"
              stroke="var(--accent-primary)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={trendPoints}
            />
          ) : null}

          {monthCoords.map(({ item, groupCenter, netY }) => {
            const isSelected = item.period === selectedMonth;
            const isNeg = toDecimal(item.netCashflow).lt(0);
            return (
              <circle
                key={`net-${item.period}`}
                data-testid={`cashflow-net-node-${item.period}`}
                cx={groupCenter}
                cy={netY}
                r={monthCoords.length === 1 ? 6 : isSelected ? 5.5 : 4}
                fill={isNeg ? "var(--negative)" : "var(--accent-primary)"}
                stroke="var(--bg-surface-1)"
                strokeWidth="2"
                style={{ cursor: onSelectMonth ? "pointer" : "default" }}
                onClick={() => onSelectMonth?.(item.period)}
              />
            );
          })}
        </svg>
      )}
    </section>
  );
}
