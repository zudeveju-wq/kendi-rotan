"use client";

import React, { useEffect, useMemo, useState } from "react";
import Decimal from "decimal.js";
import { isDebtPaymentForRecord } from "@/components/dashboard/debtWrites";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import {
  projectDebtLoadSixMonths,
  summarizeActiveDebts,
  type CashflowEntry,
  type DebtInput,
  type DebtRecord,
} from "@/core/finance";
import { DebtFormSheet } from "./DebtFormSheet";
import { DebtInstitutionFilterBar } from "./DebtInstitutionFilterBar";
import { DebtItemCard } from "./DebtItemCard";
import { DebtPaymentSheet } from "./DebtPaymentSheet";
import { maybeSendCalmDebtReminder } from "./debtReminders";
import { DebtStatementResetSheet } from "./DebtStatementResetSheet";
import { DebtUpcomingStrip } from "./DebtUpcomingStrip";

export interface DebtSectionProps {
  debts: ReadonlyArray<DebtRecord>;
  cashflows?: ReadonlyArray<CashflowEntry>;
  usdTryRate?: string;
  eurTryRate?: string;
  includeDebtsInNetWorth?: boolean;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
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
  cashflows = [],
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
  const currentYm = todayIso.slice(0, 7);
  const fxRates = useMemo(
    () => ({ TRY: "1", USD: usdTryRate, ...(eurTryRate ? { EUR: eurTryRate } : {}) }),
    [usdTryRate, eurTryRate],
  );
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DebtRecord | null>(null);
  const [paying, setPaying] = useState<DebtRecord | null>(null);
  const [resetting, setResetting] = useState<DebtRecord | null>(null);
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

  const creditCardDebts = useMemo(
    () => filteredActiveDebts.filter((d) => d.kind === "credit_card"),
    [filteredActiveDebts],
  );
  const installmentDebts = useMemo(
    () => filteredActiveDebts.filter((d) => d.kind !== "credit_card"),
    [filteredActiveDebts],
  );

  const hasExcludedNonInstallment = useMemo(
    () => filteredActiveDebts.some((d) => d.kind === "credit_card" || !d.monthlyPayment),
    [filteredActiveDebts],
  );

  const paidThisMonthByDebtId = useMemo(() => {
    const totals = new Map<string, Decimal>();
    if (cashflows.length === 0) return totals;
    for (const debt of activeDebts) {
      let sum = new Decimal(0);
      for (const cf of cashflows) {
        if (!cf.flowDate.startsWith(currentYm)) continue;
        if (!isDebtPaymentForRecord(cf.id, debt.id)) continue;
        try {
          const amt = new Decimal(cf.amount);
          if (amt.isFinite() && amt.gt(0)) sum = sum.plus(amt);
        } catch {
          // gecersiz tutari atla
        }
      }
      if (sum.gt(0)) {
        totals.set(debt.id, sum.toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
      }
    }
    return totals;
  }, [activeDebts, cashflows, currentYm]);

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

  const renderDebtCard = (debt: DebtRecord) => (
    <DebtItemCard
      key={debt.id}
      debt={debt}
      todayIso={todayIso}
      paidThisMonthAmount={paidThisMonthByDebtId.get(debt.id)?.toFixed(2)}
      customCategories={customCategories}
      onPayClick={setPaying}
      onResetStatementClick={setResetting}
      onEditClick={(item) => {
        setEditing(item);
        setFormOpen(true);
      }}
      onDelete={onDeleteDebt}
    />
  );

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

          <DebtUpcomingStrip
            projection={projection}
            hasExcludedNonInstallment={hasExcludedNonInstallment}
          />

          <div className="space-y-4" data-testid="debt-active-list">
            {creditCardDebts.length > 0 ? (
              <div className="space-y-2.5" data-testid="debt-group-credit-cards">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Kredi Kartı Ekstreleri
                </h3>
                <ul className="space-y-3">{creditCardDebts.map(renderDebtCard)}</ul>
              </div>
            ) : null}

            {installmentDebts.length > 0 ? (
              <div className="space-y-2.5" data-testid="debt-group-installments">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Taksitler & Krediler
                </h3>
                <ul className="space-y-3">{installmentDebts.map(renderDebtCard)}</ul>
              </div>
            ) : null}
          </div>
        </>
      ) : (
        <EmptyStateCard
          testId="debt-empty-state"
          title="Aktif borç veya taksit kaydı yok"
          description="Kredi, taksitli alışveriş veya kart borcunuzu ekleyerek önümüzdeki 6 aylık ödeme yükünüzü takip edebilirsiniz."
          actionLabel="+ Borç / Taksit"
          actionTestId="debt-empty-add-btn"
          onAction={() => {
            setEditing(null);
            setFormOpen(true);
          }}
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

      <DebtStatementResetSheet
        debt={resetting}
        onClose={() => setResetting(null)}
        onReset={onUpdateDebt}
      />
    </section>
  );
}
