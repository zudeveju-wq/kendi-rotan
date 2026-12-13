"use client";

import React from "react";
import Decimal from "decimal.js";
import { cashflowCategoryLabel, formatShortMonthTr } from "@/components/fire/cashflowLabels";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import {
  DEBT_KIND_LABELS,
  daysUntilDebtDue,
  defaultCashflowCategoryForDebt,
  resolveNextDueDateIso,
  type DebtRecord,
} from "@/core/finance";
import { computePartialProgress, type PartialProgress } from "./debtProgress";
import { exportDebtIcsCalendar } from "./debtReminders";

export type DebtVisualState = "due_soon" | "partial" | "paid_this_month" | "auto_scheduled";

export interface DebtItemCardProps {
  debt: DebtRecord;
  todayIso: string;
  paidThisMonthAmount?: string;
  customCategories: ReadonlyArray<CustomCashflowCategory>;
  onPayClick: (debt: DebtRecord) => void;
  onResetStatementClick: (debt: DebtRecord) => void;
  onEditClick: (debt: DebtRecord) => void;
  onDelete: (id: string) => void;
}

function safeDecimal(raw: string | undefined): Decimal {
  if (!raw) return new Decimal(0);
  try {
    const d = new Decimal(raw);
    return d.isFinite() && d.gt(0) ? d : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

function shouldHideDefaultCreditCardCategory(debt: DebtRecord, categoryLabel: string): boolean {
  if (debt.kind !== "credit_card" || categoryLabel !== DEBT_KIND_LABELS.credit_card) return false;
  const explicit =
    Object.hasOwn(debt, "categoryId") && typeof debt.categoryId === "string" && debt.categoryId.length > 0
      ? debt.categoryId
      : undefined;
  return explicit === undefined || explicit === defaultCashflowCategoryForDebt("credit_card");
}

function formatNextDueShort(nextDueIso: string | null): string | null {
  if (!nextDueIso || nextDueIso.length < 10) return null;
  const day = Number(nextDueIso.slice(8, 10));
  const shortMonth = formatShortMonthTr(nextDueIso.slice(0, 7)).split(" ")[0] ?? "";
  return `${day} ${shortMonth}`;
}

export type { PartialProgress };

export function resolveDebtVisualState(
  debt: DebtRecord,
  todayIso: string,
  paidThisMonthAmount: string | undefined,
): {
  state: DebtVisualState;
  dueDays: number | null;
  paidDec: Decimal;
  partialProgress: PartialProgress | null;
} {
  const currentYm = todayIso.slice(0, 7);
  const isCreditCard = debt.kind === "credit_card";
  const dueDays = debt.dueDay || debt.firstDueDate ? daysUntilDebtDue(debt, todayIso) : null;
  const paidDec = safeDecimal(paidThisMonthAmount);
  const remainingDec = safeDecimal(debt.remainingAmount);
  const processedCurrentMonth =
    Array.isArray(debt.processedMonths) && debt.processedMonths.includes(currentYm);

  if (isCreditCard && (paidDec.gt(0) || processedCurrentMonth) && remainingDec.gt(0)) {
    const partialProgress = computePartialProgress(paidDec, remainingDec);
    return { state: "partial", dueDays, paidDec, partialProgress };
  }

  if (!isCreditCard && processedCurrentMonth) {
    return { state: "paid_this_month", dueDays, paidDec, partialProgress: null };
  }

  if ((isCreditCard && (dueDays === null || dueDays <= 3)) || (dueDays !== null && dueDays <= 3)) {
    return { state: "due_soon", dueDays, paidDec, partialProgress: null };
  }

  return { state: "auto_scheduled", dueDays, paidDec, partialProgress: null };
}

function cardToneStyle(state: DebtVisualState): React.CSSProperties {
  if (state === "due_soon") {
    return {
      borderLeftWidth: "3px",
      borderLeftColor: "var(--warning)",
      backgroundColor: "color-mix(in srgb, var(--warning) 5%, var(--bg-surface))",
    };
  }
  if (state === "partial") {
    return {
      borderLeftWidth: "3px",
      borderLeftColor: "var(--accent-primary)",
      backgroundColor: "color-mix(in srgb, var(--accent-primary) 5%, var(--bg-surface))",
    };
  }
  if (state === "paid_this_month") {
    return {
      borderLeftWidth: "3px",
      borderLeftColor: "var(--positive)",
      backgroundColor: "color-mix(in srgb, var(--positive) 4%, var(--bg-surface))",
    };
  }
  return {};
}

export function DebtItemCard({
  debt,
  todayIso,
  paidThisMonthAmount,
  customCategories,
  onPayClick,
  onResetStatementClick,
  onEditClick,
  onDelete,
}: DebtItemCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const isCreditCard = debt.kind === "credit_card";
  const { state, dueDays, paidDec, partialProgress } = resolveDebtVisualState(
    debt,
    todayIso,
    paidThisMonthAmount,
  );
  const nextDueLabel = formatNextDueShort(resolveNextDueDateIso(debt, todayIso));
  const catLabel = cashflowCategoryLabel(
    debt.categoryId ?? defaultCashflowCategoryForDebt(debt.kind),
    customCategories,
  );

  const totalInst = debt.totalInstallments;
  const remInst = debt.remainingInstallments;
  const paidInst =
    !isCreditCard && totalInst !== undefined && remInst !== undefined
      ? Math.max(0, totalInst - remInst)
      : null;
  const instProgressPct =
    !isCreditCard && totalInst && paidInst !== null && totalInst > 0
      ? Math.min(
          100,
          new Decimal(paidInst)
            .div(totalInst)
            .mul(100)
            .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
            .toNumber(),
        )
      : null;

  const isPrimaryPayBtn = state === "due_soon" || state === "partial";
  const payLabel = isCreditCard ? "Ödeme Yap" : "Ödedim";

  return (
    <li
      data-testid={`debt-row-${debt.id}`}
      data-debt-state={state}
      className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3"
      style={cardToneStyle(state)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-slate-900">{debt.title}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {DEBT_KIND_LABELS[debt.kind]}
            </span>
            {debt.institution ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                {debt.institution}
              </span>
            ) : null}
            {shouldHideDefaultCreditCardCategory(debt, catLabel) ? null : (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                {catLabel}
              </span>
            )}

            {state === "due_soon" && dueDays !== null ? (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--warning) 14%, transparent)",
                  color: "var(--warning-text)",
                }}
              >
                {dueDays === 0 ? "Bugün son gün" : `${dueDays} gün kaldı`}
              </span>
            ) : null}

            {state === "partial" ? (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--accent-primary) 14%, transparent)",
                  color: "var(--text-primary)",
                }}
              >
                ◐ Kısmi ödendi
              </span>
            ) : null}

            {state === "paid_this_month" ? (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--positive) 14%, transparent)",
                  color: "var(--positive-text)",
                }}
              >
                ✓ Bu ay ödendi
              </span>
            ) : null}

            {debt.autoPayEnabled && !isCreditCard ? (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  color: "var(--text-secondary)",
                }}
              >
                ↻ Otomatik
              </span>
            ) : null}
          </div>

          <p className="kr-tabular text-xs text-slate-600">
            Kalan:{" "}
            <strong className="font-semibold text-slate-900">
              <MaskedAmount amount={debt.remainingAmount} currency={debt.currency} />
            </strong>
            {!isCreditCard && debt.monthlyPayment ? (
              <>
                {" · "}Taksit:{" "}
                <MaskedAmount amount={debt.monthlyPayment} currency={debt.currency} />
              </>
            ) : null}
            {state === "paid_this_month" && nextDueLabel
              ? ` · Sonraki: ${nextDueLabel}`
              : debt.dueDay
                ? ` · Ayın ${debt.dueDay}. günü`
                : ""}
          </p>
        </div>
      </div>

      {state === "partial" && paidDec.gt(0) && partialProgress !== null ? (
        <div className="space-y-1" data-testid={`debt-partial-progress-${debt.id}`}>
          {!isPrivacyMode ? (
            <div
              role="progressbar"
              aria-label="Kısmi ödeme ilerlemesi"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={partialProgress.valueNow}
              aria-valuetext={partialProgress.label}
              className="w-full overflow-hidden rounded-full bg-slate-100"
              style={{ height: "6px" }}
            >
              <div
                className="rounded-full"
                style={{
                  height: "100%",
                  width: partialProgress.widthPct,
                  backgroundColor: "var(--accent-primary)",
                }}
              />
            </div>
          ) : null}
          <p className="kr-tabular text-[11px] text-slate-500">
            Bu ay ödenen:{" "}
            <MaskedAmount
              amount={paidDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)}
              currency={debt.currency}
            />
            {!isPrivacyMode ? ` · ${partialProgress.label}` : null}
          </p>
        </div>
      ) : null}

      {instProgressPct !== null && totalInst !== undefined && paidInst !== null ? (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full"
              style={{ width: `${instProgressPct}%`, backgroundColor: "var(--accent-primary)" }}
            />
          </div>
          <p className="kr-tabular text-[11px] text-slate-500">
            {paidInst}/{totalInst} taksit ödendi
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          data-testid={`debt-pay-btn-${debt.id}`}
          onClick={() => onPayClick(debt)}
          className={`${isPrimaryPayBtn ? "kr-btn-primary" : "kr-btn-secondary"} min-h-[44px] px-3 text-xs`}
        >
          {payLabel}
        </button>
        {isCreditCard ? (
          <button
            type="button"
            data-testid={`debt-reset-statement-btn-${debt.id}`}
            onClick={() => onResetStatementClick(debt)}
            className="kr-btn-secondary min-h-[44px] px-3 text-xs"
          >
            Yeni Ekstre
          </button>
        ) : null}
        {debt.dueDay || debt.firstDueDate ? (
          <button
            type="button"
            aria-label="Takvime Ekle"
            data-testid={`debt-ics-btn-${debt.id}`}
            onClick={() => void exportDebtIcsCalendar(debt, todayIso)}
            className="kr-btn-secondary min-h-[44px] px-3 text-xs"
          >
            Takvime Ekle
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onEditClick(debt)}
          className="kr-btn-secondary min-h-[44px] px-3 text-xs"
        >
          Düzenle
        </button>
        <InlineConfirmButton
          label="Sil"
          confirmLabel="Emin misiniz?"
          testId={`debt-delete-btn-${debt.id}`}
          onConfirm={() => onDelete(debt.id)}
          className="kr-btn-secondary min-h-[44px] px-3 text-xs"
        />
      </div>
    </li>
  );
}
