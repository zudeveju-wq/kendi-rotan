"use client";

import React, { useEffect, useState } from "react";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import {
  DEBT_KIND_LABELS,
  DEBT_TITLE_MAX_LEN,
  defaultCashflowCategoryForDebt,
  deriveInstallmentAmounts,
  type CurrencyCode,
  type DebtInput,
  type DebtKind,
  type DebtRecord,
} from "@/core/finance";
import { DebtFormOptions } from "./DebtFormOptions";

export interface DebtFormSheetProps {
  open: boolean;
  editing: DebtRecord | null;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory;
  onClose: () => void;
  onSave: (input: Omit<DebtInput, "id">) => void;
  modeSwitch?: React.ReactNode;
}

const DEBT_KINDS: ReadonlyArray<DebtKind> = ["installment", "loan", "credit_card", "other"];
const CURRENCIES: ReadonlyArray<CurrencyCode> = ["TRY", "USD", "EUR"];

function normalizeNumericInput(raw: string): string {
  return raw.trim().replace(",", ".");
}

export function DebtFormSheet({
  open,
  editing,
  customCategories = [],
  onAddCustomCategory,
  onClose,
  onSave,
  modeSwitch,
}: DebtFormSheetProps) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<DebtKind>("installment");
  const [currency, setCurrency] = useState<CurrencyCode>("TRY");
  const [categoryId, setCategoryId] = useState("LOAN_INSTALLMENT");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [remainingAmount, setRemainingAmount] = useState("");
  const [monthlyPayment, setMonthlyPayment] = useState("");
  const [totalInstallments, setTotalInstallments] = useState("");
  const [remainingInstallments, setRemainingInstallments] = useState("");
  const [dueDay, setDueDay] = useState("15");
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [autoPayEnabled, setAutoPayEnabled] = useState(false);
  const [autoPostToCashflow, setAutoPostToCashflow] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNewCategoryName("");
    if (editing) {
      setTitle(editing.title);
      setKind(editing.kind);
      setCurrency(editing.currency);
      setCategoryId(editing.categoryId ?? defaultCashflowCategoryForDebt(editing.kind));
      setRemainingAmount(editing.remainingAmount);
      setMonthlyPayment(editing.monthlyPayment ?? "");
      setTotalInstallments(editing.totalInstallments ? String(editing.totalInstallments) : "");
      setRemainingInstallments(
        editing.remainingInstallments !== undefined ? String(editing.remainingInstallments) : "",
      );
      setDueDay(editing.dueDay ? String(editing.dueDay) : "");
      setIncludeInNetWorth(editing.includeInNetWorth !== false);
      setAutoPayEnabled(editing.autoPayEnabled === true);
      setAutoPostToCashflow(editing.autoPostToCashflow === true);
      setNote(editing.note ?? "");
    } else {
      setTitle("");
      setKind("installment");
      setCurrency("TRY");
      setCategoryId("LOAN_INSTALLMENT");
      setRemainingAmount("");
      setMonthlyPayment("");
      setTotalInstallments("");
      setRemainingInstallments("");
      setDueDay("15");
      setIncludeInNetWorth(true);
      setAutoPayEnabled(false);
      setAutoPostToCashflow(false);
      setNote("");
    }
  }, [open, editing]);

  const expenseCustomCategories = customCategories.filter((c) => c.flow === "EXPENSE");

  const handleDeriveFromTotal = () => {
    try {
      const count = Number(remainingInstallments || totalInstallments);
      if (!Number.isInteger(count) || count < 1) return;
      const derived = deriveInstallmentAmounts({
        totalAmount: normalizeNumericInput(remainingAmount),
        installmentCount: count,
      });
      setMonthlyPayment(derived.monthlyPayment);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeriveFromMonthly = () => {
    try {
      const count = Number(remainingInstallments || totalInstallments);
      if (!Number.isInteger(count) || count < 1) return;
      const derived = deriveInstallmentAmounts({
        monthlyPayment: normalizeNumericInput(monthlyPayment),
        installmentCount: count,
      });
      setRemainingAmount(derived.totalAmount);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddInlineCategory = () => {
    if (!onAddCustomCategory || !newCategoryName.trim()) return;
    try {
      const created = onAddCustomCategory(newCategoryName.trim(), "EXPENSE");
      setCategoryId(created.id);
      setNewCategoryName("");
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const parsedTotal = totalInstallments.trim() ? Number(totalInstallments.trim()) : undefined;
      const parsedRemaining = remainingInstallments.trim()
        ? Number(remainingInstallments.trim())
        : parsedTotal;
      const parsedDueDay = dueDay.trim() ? Number(dueDay.trim()) : undefined;

      if (autoPayEnabled && (!monthlyPayment.trim() || !parsedDueDay)) {
        setError("Otomatik taksit düşümü için aylık taksit ve ödeme günü girilmelidir.");
        return;
      }

      onSave({
        title: title.trim(),
        kind,
        currency,
        categoryId: categoryId || undefined,
        remainingAmount: normalizeNumericInput(remainingAmount),
        monthlyPayment: monthlyPayment.trim() ? normalizeNumericInput(monthlyPayment) : undefined,
        totalInstallments: parsedTotal,
        remainingInstallments: parsedRemaining,
        dueDay: parsedDueDay,
        includeInNetWorth,
        autoPayEnabled,
        autoPostToCashflow: autoPayEnabled ? autoPostToCashflow : false,
        processedMonths: editing?.processedMonths ?? [],
        status: editing?.status ?? "active",
        note: note.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <BottomSheetShell
      open={open}
      onClose={onClose}
      title={editing ? "Borç / Taksit Düzenle" : "Borç / Taksit Ekle"}
      subtitle={
        editing
          ? "Sadece cihazınızda saklanır; sunucuya gönderilmez."
          : "Gelecek 6 ayın taksit yüküne ve istenirse net varlığa yansır."
      }
      dataTestId="debt-form-sheet"
    >
      {!editing && modeSwitch ? modeSwitch : null}
      <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600 sm:col-span-2">
          Başlık
          <input
            type="text"
            required
            maxLength={DEBT_TITLE_MAX_LEN}
            data-testid="debt-title-input"
            placeholder="Örn: Bilgisayar Taksiti, İhtiyaç Kredisi"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="kr-input mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Tür
          <select
            value={kind}
            onChange={(e) => {
              const nextKind = e.target.value as DebtKind;
              setKind(nextKind);
              if (!editing) setCategoryId(defaultCashflowCategoryForDebt(nextKind));
            }}
            data-testid="debt-kind-select"
            className="kr-input mt-1"
          >
            {DEBT_KINDS.map((k) => (
              <option key={k} value={k}>
                {DEBT_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Para Birimi
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            data-testid="debt-currency-select"
            className="kr-input mt-1"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Kalan Toplam Tutar ({currency})
          <input
            type="text"
            inputMode="decimal"
            required
            data-testid="debt-remaining-input"
            placeholder="Örn: 12000"
            value={remainingAmount}
            onChange={(e) => setRemainingAmount(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Aylık Taksit ({currency})
          <input
            type="text"
            inputMode="decimal"
            data-testid="debt-monthly-input"
            placeholder="Örn: 2000"
            value={monthlyPayment}
            onChange={(e) => setMonthlyPayment(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Toplam Taksit Sayısı
          <input
            type="number"
            min={1}
            max={600}
            data-testid="debt-total-installments-input"
            placeholder="Örn: 6"
            value={totalInstallments}
            onChange={(e) => {
              setTotalInstallments(e.target.value);
              if (!editing && !remainingInstallments) setRemainingInstallments(e.target.value);
            }}
            className="kr-input kr-tabular mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Kalan Taksit Sayısı
          <input
            type="number"
            min={0}
            max={600}
            data-testid="debt-remaining-installments-input"
            placeholder="Örn: 6"
            value={remainingInstallments}
            onChange={(e) => setRemainingInstallments(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>

        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button
            type="button"
            onClick={handleDeriveFromTotal}
            className="kr-btn-secondary min-h-[44px] px-3 text-xs"
          >
            Toplamdan taksiti hesapla
          </button>
          <button
            type="button"
            onClick={handleDeriveFromMonthly}
            className="kr-btn-secondary min-h-[44px] px-3 text-xs"
          >
            Taksitten toplamı hesapla
          </button>
        </div>

        <DebtFormOptions
          dueDay={dueDay}
          onDueDayChange={setDueDay}
          categoryId={categoryId}
          onCategoryIdChange={setCategoryId}
          expenseCustomCategories={expenseCustomCategories}
          onAddCustomCategory={onAddCustomCategory}
          newCategoryName={newCategoryName}
          onNewCategoryNameChange={setNewCategoryName}
          onAddInlineCategory={handleAddInlineCategory}
          includeInNetWorth={includeInNetWorth}
          onIncludeInNetWorthChange={setIncludeInNetWorth}
          autoPayEnabled={autoPayEnabled}
          onAutoPayEnabledChange={setAutoPayEnabled}
          autoPostToCashflow={autoPostToCashflow}
          onAutoPostToCashflowChange={setAutoPostToCashflow}
          note={note}
          onNoteChange={setNote}
        />

        {error ? <p className="kr-alert-error sm:col-span-2">{error}</p> : null}

        <div className="pt-1 sm:col-span-2">
          <button type="submit" data-testid="debt-save-btn" className="kr-btn-primary min-h-[48px] w-full">
            {editing ? "Değişiklikleri Kaydet" : "Borç / Taksit Kaydet"}
          </button>
        </div>
      </form>
    </BottomSheetShell>
  );
}
