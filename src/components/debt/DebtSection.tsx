"use client";

import React, { useEffect, useMemo, useState } from "react";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { cashflowCategoryLabel } from "@/components/fire/cashflowLabels";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import {
  DEBT_KIND_LABELS,
  daysUntilDebtDue,
  defaultCashflowCategoryForDebt,
  projectDebtLoadSixMonths,
  summarizeActiveDebts,
  type DebtInput,
  type DebtRecord,
} from "@/core/finance";
import { DebtFormSheet } from "./DebtFormSheet";
import { DebtInstitutionFilterBar } from "./DebtInstitutionFilterBar";
import { DebtPaymentSheet } from "./DebtPaymentSheet";
import { exportDebtIcsCalendar, maybeSendCalmDebtReminder } from "./debtReminders";
import { DebtUpcomingStrip } from "./DebtUpcomingStrip";

export interface DebtSectionProps {
  debts: ReadonlyArray<DebtRecord>;
  usdTryRate?: string;
  eurTryRate?: string;
  includeDebtsInNetWorth?: boolean;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory;
  onAddDebt: (input: Omit<DebtInput, "id">) => void;
  onUpdateDebt: (id: string, patch: Partial<Omit<DebtInput, "id">>) => void;
  onPayDebt: (
    id: string,
    options: { amount: string; yearMonth: string; flowDate: string; postToCashflow: boolean },
  ) => void;
  onCloseDebtEarly: (id: string, reason: "early_closed" | "refunded") => void;
  onDeleteDebt: (id: string) => void;
  onToggleIncludeInNetWorth?: (enabled: boolean) => void;
}

const CLOSED_REASON_LABELS = {
  paid_off: "Tamamlandı",
  early_closed: "Erken kapatıldı",
  refunded: "İade edildi",
} as const;

export function DebtSection({
  debts,
  usdTryRate = "36.00",
  eurTryRate,
  includeDebtsInNetWorth = true,
  customCategories = [],
  onAddCustomCategory,
  onAddDebt,
  onUpdateDebt,
  onPayDebt,
  onCloseDebtEarly,
  onDeleteDebt,
  onToggleIncludeInNetWorth,
}: DebtSectionProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const fxRates = useMemo(
    () => ({ TRY: "1", USD: usdTryRate, ...(eurTryRate ? { EUR: eurTryRate } : {}) }),
    [usdTryRate, eurTryRate],
  );
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DebtRecord | null>(null);
  const [paying, setPaying] = useState<DebtRecord | null>(null);
  const [showPaid, setShowPaid] = useState(false);
  const [institutionFilter, setInstitutionFilter] = useState<string>("__ALL__");

  const activeDebts = useMemo(
    () => debts.filter((d) => d.status === "active" && !d.deletedAt),
    [debts],
  );
  const paidDebts = useMemo(
    () => debts.filter((d) => d.status === "paid" && !d.deletedAt),
    [debts],
  );

  const existingInstitutions = useMemo(() => {
    const unique = new Set<string>();
    for (const d of debts) {
      if (!d.deletedAt && d.institution?.trim()) unique.add(d.institution.trim());
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, "tr-TR"));
  }, [debts]);

  const institutionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let otherCount = 0;
    for (const d of activeDebts) {
      const label = d.institution?.trim();
      if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
      else otherCount += 1;
    }
    return {
      entries: Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], "tr-TR")),
      otherCount,
    };
  }, [activeDebts]);

  const hasInstitutionFilter = institutionCounts.entries.length > 0;
  const effectiveFilter = useMemo(() => {
    if (!hasInstitutionFilter || institutionFilter === "__ALL__") return "__ALL__";
    if (institutionFilter === "__OTHER__") {
      return institutionCounts.otherCount > 0 ? "__OTHER__" : "__ALL__";
    }
    return institutionCounts.entries.some(([name]) => name === institutionFilter)
      ? institutionFilter
      : "__ALL__";
  }, [hasInstitutionFilter, institutionFilter, institutionCounts]);

  const filteredActiveDebts = useMemo(() => {
    if (effectiveFilter === "__ALL__") return activeDebts;
    if (effectiveFilter === "__OTHER__") return activeDebts.filter((d) => !d.institution?.trim());
    return activeDebts.filter((d) => d.institution?.trim() === effectiveFilter);
  }, [activeDebts, effectiveFilter]);

  const summary = useMemo(
    () => summarizeActiveDebts(filteredActiveDebts, fxRates, usdTryRate),
    [filteredActiveDebts, fxRates, usdTryRate],
  );
  const projection = useMemo(
    () => projectDebtLoadSixMonths(filteredActiveDebts, todayIso, fxRates, usdTryRate),
    [filteredActiveDebts, todayIso, fxRates, usdTryRate],
  );

  useEffect(() => {
    maybeSendCalmDebtReminder(activeDebts, todayIso);
  }, [activeDebts, todayIso]);

  return (
    <section
      aria-label="Borç ve Taksitler"
      data-testid="debt-section"
      className="kr-card space-y-4 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">Borç & Taksitler</h2>
          <p className="text-xs text-slate-500">
            Taksit, kredi ve yaklaşan ödemelerinizi sakin biçimde takip edin.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="debt-add-btn"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="kr-btn-primary min-h-[48px] shrink-0 whitespace-nowrap"
          >
            + Borç / Taksit
          </button>
        </div>
      </div>

      {activeDebts.length > 0 ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="min-w-0 rounded-md border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] uppercase text-slate-500">Kalan Toplam Borç</p>
              <p className="kr-tabular mt-1 text-base font-semibold text-slate-900">
                <MaskedAmount amount={summary.totalRemainingTry} currency="TRY" />
              </p>
            </div>
            <div className="min-w-0 rounded-md border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] uppercase text-slate-500">Aylık Sabit Yük</p>
              <p className="kr-tabular mt-1 text-base font-semibold text-slate-900">
                <MaskedAmount amount={summary.totalMonthlyPaymentTry} currency="TRY" />
              </p>
            </div>
            {onToggleIncludeInNetWorth ? (
              <label className="col-span-2 flex min-h-[48px] items-center gap-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700 sm:col-span-1">
                <input
                  type="checkbox"
                  checked={includeDebtsInNetWorth}
                  onChange={(e) => onToggleIncludeInNetWorth(e.target.checked)}
                />
                Net varlıktan düş
              </label>
            ) : null}
          </div>

          <DebtInstitutionFilterBar
            totalActiveCount={activeDebts.length}
            entries={institutionCounts.entries}
            otherCount={institutionCounts.otherCount}
            selected={effectiveFilter}
            onSelect={setInstitutionFilter}
          />

          <DebtUpcomingStrip projection={projection} />

          <ul className="space-y-3" data-testid="debt-active-list">
            {filteredActiveDebts.map((debt) => {
              const dueDays =
                debt.dueDay || debt.firstDueDate ? daysUntilDebtDue(debt, todayIso) : null;
              const isSoon = dueDays !== null && dueDays <= 3;
              const catLabel = cashflowCategoryLabel(
                debt.categoryId ?? defaultCashflowCategoryForDebt(debt.kind),
                customCategories,
              );
              const totalInst = debt.totalInstallments;
              const remInst = debt.remainingInstallments;
              const paidInst =
                totalInst !== undefined && remInst !== undefined ? Math.max(0, totalInst - remInst) : null;
              const progressPct =
                totalInst && paidInst !== null && totalInst > 0
                  ? Math.min(100, Math.round((paidInst / totalInst) * 100))
                  : null;

              return (
                <li
                  key={debt.id}
                  data-testid={`debt-row-${debt.id}`}
                  className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {debt.title}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {DEBT_KIND_LABELS[debt.kind]}
                        </span>
                        {debt.institution ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {debt.institution}
                          </span>
                        ) : null}
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          {catLabel}
                        </span>
                        {isSoon ? (
                          <span
                            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                            style={{ backgroundColor: "var(--bg-elevated)", color: "var(--negative-text)" }}
                          >
                            {dueDays === 0 ? "Bugün ödeme" : `${dueDays} gün kaldı`}
                          </span>
                        ) : null}
                      </div>
                      <p className="kr-tabular text-xs text-slate-600">
                        Kalan:{" "}
                        <strong className="font-semibold text-slate-900">
                          <MaskedAmount amount={debt.remainingAmount} currency={debt.currency} />
                        </strong>
                        {debt.monthlyPayment ? (
                          <>
                            {" · "}Taksit:{" "}
                            <MaskedAmount amount={debt.monthlyPayment} currency={debt.currency} />
                          </>
                        ) : null}
                        {debt.dueDay ? ` · Ayın ${debt.dueDay}. günü` : ""}
                      </p>
                    </div>
                  </div>

                  {progressPct !== null && totalInst !== undefined && paidInst !== null ? (
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${progressPct}%`, backgroundColor: "var(--accent-primary)" }}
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
                      onClick={() => setPaying(debt)}
                      className="kr-btn-primary min-h-[44px] px-3 text-xs"
                    >
                      Ödedim
                    </button>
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
                      onClick={() => {
                        setEditing(debt);
                        setFormOpen(true);
                      }}
                      className="kr-btn-secondary min-h-[44px] px-3 text-xs"
                    >
                      Düzenle
                    </button>
                    <InlineConfirmButton
                      label="Sil"
                      confirmLabel="Emin misiniz?"
                      testId={`debt-delete-btn-${debt.id}`}
                      onConfirm={() => onDeleteDebt(debt.id)}
                      className="kr-btn-secondary min-h-[44px] px-3 text-xs"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <EmptyStateCard
          title="Aktif borç veya taksit kaydı yok"
          description="Kredi, taksitli alışveriş veya kart borcunuzu ekleyerek önümüzdeki 6 aylık ödeme yükünüzü takip edebilirsiniz."
        />
      )}

      {paidDebts.length > 0 ? (
        <div className="border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setShowPaid((v) => !v)}
            className="min-h-[44px] text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            {showPaid ? "Ödenenleri Gizle" : `Ödenenler (${paidDebts.length})`}
          </button>
          {showPaid ? (
            <ul className="mt-2 space-y-2">
              {paidDebts.map((debt) => (
                <li
                  key={debt.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600"
                >
                  <span className="truncate font-medium text-slate-800">{debt.title}</span>
                  <span>{CLOSED_REASON_LABELS[debt.closedReason ?? "paid_off"]}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <DebtFormSheet
        open={formOpen}
        editing={editing}
        existingInstitutions={existingInstitutions}
        customCategories={customCategories}
        onAddCustomCategory={onAddCustomCategory}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSave={(input) => {
          if (editing) onUpdateDebt(editing.id, input);
          else onAddDebt(input);
        }}
      />

      <DebtPaymentSheet
        debt={paying}
        onClose={() => setPaying(null)}
        onPay={onPayDebt}
        onCloseEarly={onCloseDebtEarly}
      />
    </section>
  );
}
