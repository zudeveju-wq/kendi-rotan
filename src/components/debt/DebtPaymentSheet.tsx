"use client";

import React, { useEffect, useState } from "react";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import type { DebtRecord } from "@/core/finance";

export interface DebtPaymentSheetProps {
  debt: DebtRecord | null;
  onClose: () => void;
  onPay: (
    id: string,
    options: { amount: string; yearMonth: string; flowDate: string; postToCashflow: boolean },
  ) => void;
  onCloseEarly: (id: string, reason: "early_closed" | "refunded") => void;
}

export function DebtPaymentSheet({
  debt,
  onClose,
  onPay,
  onCloseEarly,
}: DebtPaymentSheetProps) {
  const [mode, setMode] = useState<"pay" | "early">("pay");
  const [amount, setAmount] = useState("");
  const [flowDate, setFlowDate] = useState(getTodayIsoDate());
  const [postToCashflow, setPostToCashflow] = useState(false);
  const [earlyReason, setEarlyReason] = useState<"early_closed" | "refunded">("early_closed");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!debt) return;
    setMode("pay");
    setAmount(debt.monthlyPayment ?? debt.remainingAmount);
    setFlowDate(getTodayIsoDate());
    setPostToCashflow(false);
    setEarlyReason("early_closed");
    setError(null);
  }, [debt]);

  if (!debt) return null;

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = amount.trim().replace(",", ".");
    if (!normalized) {
      setError("Ödeme tutarı boş olamaz.");
      return;
    }
    try {
      const yearMonth = flowDate.slice(0, 7);
      onPay(debt.id, { amount: normalized, yearMonth, flowDate, postToCashflow });
      if (!isVersionWriteBlocked()) onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleEarlySubmit = () => {
    onCloseEarly(debt.id, earlyReason);
    if (!isVersionWriteBlocked()) onClose();
  };

  return (
    <BottomSheetShell
      open={Boolean(debt)}
      onClose={onClose}
      title={debt.title}
      subtitle="Ödeme işleyin veya borcu erken kapatın / iade olarak işaretleyin."
      dataTestId="debt-payment-sheet"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode("pay")}
            aria-pressed={mode === "pay"}
            className={`kr-filter-chip min-h-[48px] w-full ${mode === "pay" ? "is-selected" : ""}`}
          >
            Taksit / Ödeme Düş
          </button>
          <button
            type="button"
            onClick={() => setMode("early")}
            aria-pressed={mode === "early"}
            className={`kr-filter-chip min-h-[48px] w-full ${mode === "early" ? "is-selected" : ""}`}
          >
            Erken Kapat / İade
          </button>
        </div>

        {mode === "pay" ? (
          <form onSubmit={handlePaySubmit} className="space-y-3">
            <label className="block text-xs text-slate-600">
              Ödeme Tutarı ({debt.currency})
              <input
                type="text"
                inputMode="decimal"
                required
                data-testid="debt-pay-amount-input"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="kr-input kr-tabular mt-1 text-base font-semibold"
              />
            </label>

            <label className="block text-xs text-slate-600">
              Ödeme Tarihi
              <input
                type="date"
                required
                value={flowDate}
                onChange={(e) => setFlowDate(e.target.value)}
                className="kr-input kr-tabular mt-1"
              />
            </label>

            <label className="flex min-h-[44px] items-start gap-2 rounded-md border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={postToCashflow}
                onChange={(e) => setPostToCashflow(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Bu ödemeyi bu ayın giderlerine de işle (daha önce elle gider girdiyseniz kapalı tutun)
              </span>
            </label>

            {error ? <p className="kr-alert-error">{error}</p> : null}

            <button
              type="submit"
              data-testid="debt-pay-confirm-btn"
              className="kr-btn-primary min-h-[48px] w-full"
            >
              Ödemeyi Onayla
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Geçmiş gider kayıtlarınız korunur; kalan tutar sıfırlanır ve gelecek 6 aylık yükten düşülür.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEarlyReason("early_closed")}
                aria-pressed={earlyReason === "early_closed"}
                className={`kr-filter-chip min-h-[48px] w-full ${earlyReason === "early_closed" ? "is-selected" : ""}`}
              >
                Erken Kapatıldı
              </button>
              <button
                type="button"
                onClick={() => setEarlyReason("refunded")}
                aria-pressed={earlyReason === "refunded"}
                className={`kr-filter-chip min-h-[48px] w-full ${earlyReason === "refunded" ? "is-selected" : ""}`}
              >
                İade Edildi
              </button>
            </div>
            <button
              type="button"
              data-testid="debt-early-close-confirm-btn"
              onClick={handleEarlySubmit}
              className="kr-btn-primary min-h-[48px] w-full"
            >
              Borcu Kapat
            </button>
          </div>
        )}
      </div>
    </BottomSheetShell>
  );
}
