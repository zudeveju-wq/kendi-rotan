"use client";

import React from "react";
import { formatShortMonthTr } from "@/components/fire/cashflowLabels";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { toDecimal, type DebtSixMonthProjection } from "@/core/finance";

export interface DebtUpcomingStripProps {
  projection: DebtSixMonthProjection;
  hasExcludedNonInstallment?: boolean;
}

/**
 * Gelecek 6 ay sabit taksit yükü ve ay bazında rahatlama (biten borçlar) şeridi.
 */
export function DebtUpcomingStrip({
  projection,
  hasExcludedNonInstallment = false,
}: DebtUpcomingStripProps) {
  if (toDecimal(projection.totalSixMonthLoadTry).lte(0)) {
    return null;
  }

  return (
    <div
      data-testid="debt-upcoming-strip"
      className="space-y-2 rounded-lg border border-slate-100 p-3"
      style={{ backgroundColor: "var(--bg-elevated)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-800">Gelecek 6 Ay Sabit Yük</span>
        <span className="kr-tabular text-slate-600">
          Toplam:{" "}
          <strong className="font-semibold text-slate-900">
            <MaskedAmount amount={projection.totalSixMonthLoadTry} currency="TRY" />
          </strong>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {projection.months.map((month) => {
          const hasFinishing = month.finishingDebts.length > 0;
          return (
            <div
              key={month.yearMonth}
              className="min-w-0 rounded-md border border-slate-200 bg-white px-2.5 py-2"
            >
              <p className="text-[11px] font-medium text-slate-500">
                {formatShortMonthTr(month.yearMonth)}
              </p>
              <p className="kr-tabular mt-0.5 truncate text-xs font-semibold text-slate-900">
                <MaskedAmount amount={month.totalMonthlyLoadTry} currency="TRY" />
              </p>
              {hasFinishing ? (
                <p
                  className="kr-tabular mt-1 text-[10px] leading-tight font-medium break-words"
                  style={{ color: "var(--positive-text)" }}
                  title={month.finishingDebts.map((d) => d.title).join(", ")}
                >
                  Bitiş: −<MaskedAmount amount={month.freedMonthlyTry} currency="TRY" />
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {hasExcludedNonInstallment ? (
        <p data-testid="debt-upcoming-strip-note" className="text-[11px] text-slate-500">
          Yalnızca aylık taksitli borçlar · Taksitsiz kart ekstresi hariç
        </p>
      ) : null}
    </div>
  );
}
