"use client";

import React, { useMemo, useState } from "react";
import { buildTermDepositExplanation } from "@/components/explanation/buildExplanations";
import { CalculationInfoButton } from "@/components/explanation/CalculationInfoButton";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import type { RenewTermDepositPayload } from "@/components/dashboard/termDepositWrites";
import {
  summarizeActiveTermDeposits,
  type TermDepositFxRates,
  type TermDepositInput,
  type TermDepositRecord,
} from "@/core/finance";
import { formatTrDate, formatTrPercent } from "./termDepositFormat";
import { TermDepositFormSheet } from "./TermDepositFormSheet";
import { TermDepositRenewSheet } from "./TermDepositRenewSheet";

export interface TermDepositSectionProps {
  deposits: ReadonlyArray<TermDepositRecord>;
  usdTryRate: string;
  eurTryRate?: string | null;
  onAdd: (input: Omit<TermDepositInput, "id">) => void;
  onUpdate: (id: string, patch: Partial<Omit<TermDepositInput, "id">>) => void;
  onClose: (id: string) => void;
  onDelete: (id: string) => void;
  onRenew: (id: string, payload: RenewTermDepositPayload) => void;
  asCard?: boolean;
}

export function TermDepositSection({
  deposits,
  usdTryRate,
  eurTryRate,
  onAdd,
  onUpdate,
  onClose,
  onDelete,
  onRenew,
  asCard = false,
}: TermDepositSectionProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TermDepositRecord | null>(null);
  const [renewTarget, setRenewTarget] = useState<TermDepositRecord | null>(null);
  const [showClosed, setShowClosed] = useState(false);

  const today = getTodayIsoDate();
  const fxRates: TermDepositFxRates = useMemo(
    () => ({ TRY: "1", USD: usdTryRate, ...(eurTryRate ? { EUR: eurTryRate } : {}) }),
    [usdTryRate, eurTryRate],
  );

  const summary = useMemo(
    () => summarizeActiveTermDeposits(deposits, today, fxRates, usdTryRate),
    [deposits, today, fxRates, usdTryRate],
  );

  const closedDeposits = useMemo(
    () => deposits.filter((item) => item.status === "closed" && !item.deletedAt),
    [deposits],
  );

  const handleSave = (input: Omit<TermDepositInput, "id">, editingId?: string) => {
    if (editingId) {
      onUpdate(editingId, input);
    } else {
      onAdd(input);
    }
  };

  return (
    <section
      aria-label="Vadeli Mevduat"
      data-testid="term-deposit-section"
      className={
        asCard
          ? "min-w-0 space-y-4 rounded-lg border border-slate-200 bg-white p-4"
          : "min-w-0 space-y-3"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs text-slate-600">Toplam Aktif Vadeli Mevduat</p>
          <p className="kr-tabular text-lg font-bold text-slate-900">
            <MaskedAmount amount={summary.totalValueTry} currency="TRY" />
          </p>
          {summary.activeCount > 0 ? (
            <p className="kr-tabular text-xs text-slate-600">
              Vade Sonu Tahminî Net:{" "}
              <span className="font-semibold" style={{ color: "var(--positive-text)" }}>
                +<MaskedAmount amount={summary.totalMaturityNetInterestTry} currency="TRY" />
              </span>
            </p>
          ) : null}
        </div>
        <button
          type="button"
          data-testid="term-deposit-add-btn"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          className="kr-btn-primary kr-touch-btn shrink-0 px-3 text-xs"
        >
          + Mevduat Ekle
        </button>
      </div>

      {summary.missingFxCurrencies.length > 0 ? (
        <p className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[11px] text-slate-600">
          {summary.missingFxCurrencies.join(", ")} kuru geçici olarak alınamadığı için yaklaşık kur kullanıldı.
        </p>
      ) : null}

      {summary.items.length === 0 ? (
        <EmptyStateCard
          testId="term-deposit-empty-state"
          title="Henüz aktif vadeli mevduat kaydı yok."
          description="TL, USD veya EUR vadeli hesabınızı ekleyip faiz, stopaj ve vade yenileme takibini tek yerden yapın."
          actionLabel="+ Mevduat Ekle"
          onAction={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          actionTestId="term-deposit-empty-add-btn"
          compact
        />
      ) : (
        <ul className="space-y-2.5">
          {summary.items.map(({ record, calculation }) => (
            <li
              key={record.id}
              data-testid={`term-deposit-row-${record.id}`}
              className="space-y-2 rounded-lg border border-slate-200 kr-surface-subtle p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {record.bankName || `Vadeli Mevduat (${record.currency})`}
                    </span>
                    {calculation.isMatured ? (
                      <span
                        data-testid="term-deposit-matured-badge"
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: "var(--bg-elevated)", color: "var(--positive-text)" }}
                      >
                        Vadesi Doldu
                      </span>
                    ) : calculation.isExpiringSoon ? (
                      <span
                        data-testid="term-deposit-soon-badge"
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-amber-700"
                        style={{ backgroundColor: "var(--bg-elevated)" }}
                      >
                        {calculation.remainingDays} gün kaldı
                      </span>
                    ) : null}
                  </div>
                  <p className="kr-tabular text-[11px] text-slate-500">
                    {formatTrDate(record.startDate)} → {formatTrDate(record.maturityDate)} ·{" "}
                    {formatTrPercent(record.annualGrossRate)} brüt · Stopaj {formatTrPercent(record.withholdingTaxRate)}
                  </p>
                </div>
                <div className="flex items-start gap-1.5 text-right">
                  <div>
                    <p className="kr-tabular text-sm font-bold text-slate-900">
                      <MaskedAmount amount={calculation.currentEstimatedValue} currency={record.currency} />
                    </p>
                    <p className="kr-tabular text-[11px] text-slate-500">
                      {calculation.isMatured ? "Tamamlandı" : `${calculation.remainingDays} gün kaldı`}
                    </p>
                  </div>
                  <CalculationInfoButton
                    payload={buildTermDepositExplanation({ record, calculation })}
                    tone="subtle"
                    testId={`term-deposit-info-btn-${record.id}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600 sm:grid-cols-3">
                <div>
                  <span className="block text-slate-500">Anapara</span>
                  <span className="kr-tabular font-semibold text-slate-800">
                    <MaskedAmount amount={record.principal} currency={record.currency} />
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">İşleyen Net Faiz</span>
                  <span className="kr-tabular font-semibold" style={{ color: "var(--positive-text)" }}>
                    +<MaskedAmount amount={calculation.accruedNetInterest} currency={record.currency} />
                  </span>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <span className="block text-slate-500">Vade Sonu Toplam</span>
                  <span className="kr-tabular font-semibold text-slate-800">
                    <MaskedAmount amount={calculation.maturityTotal} currency={record.currency} />
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setRenewTarget(record)}
                  className="kr-btn-secondary kr-touch-target px-3 text-xs font-semibold"
                >
                  Yenile
                </button>
                <button
                  type="button"
                  onClick={() => onClose(record.id)}
                  className="kr-btn-secondary kr-touch-target px-3 text-xs font-semibold"
                >
                  Kapat
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(record);
                    setFormOpen(true);
                  }}
                  className="kr-btn-secondary kr-touch-target px-3 text-xs font-semibold"
                >
                  Düzenle
                </button>
                <InlineConfirmButton
                  label="Sil"
                  confirmLabel="Silmeyi Onayla"
                  onConfirm={() => onDelete(record.id)}
                  testId={`term-deposit-delete-${record.id}`}
                  confirmTestId={`term-deposit-delete-confirm-${record.id}`}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {closedDeposits.length > 0 ? (
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => setShowClosed((v) => !v)}
            className="kr-touch-target text-xs font-semibold text-slate-600"
          >
            {showClosed ? "Kapatılan Mevduatları Gizle" : `Kapatılan Mevduatlar (${closedDeposits.length})`}
          </button>
          {showClosed ? (
            <ul className="space-y-1.5">
              {closedDeposits.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-500"
                >
                  <span>
                    {item.bankName || item.currency} · {formatTrDate(item.startDate)} → {formatTrDate(item.maturityDate)}
                  </span>
                  <span className="kr-tabular">
                    <MaskedAmount amount={item.principal} currency={item.currency} />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <TermDepositFormSheet
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSave={handleSave}
      />
      <TermDepositRenewSheet
        record={renewTarget}
        onClose={() => setRenewTarget(null)}
        onConfirm={onRenew}
      />
    </section>
  );
}
