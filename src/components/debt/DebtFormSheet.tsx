"use client";

import React, { useEffect, useMemo, useState } from "react";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import {
  DEBT_INSTITUTION_MAX_LEN,
  DEBT_KIND_LABELS,
  DEBT_TITLE_MAX_LEN,
  defaultCashflowCategoryForDebt,
  deriveInstallmentAmounts,
  isValidIsoDate,
  resolveNextDueDateIso,
  type CurrencyCode,
  type DebtInput,
  type DebtKind,
  type DebtRecord,
} from "@/core/finance";
import { DebtFormOptions } from "./DebtFormOptions";
import { DebtInstallmentFields, type DebtCalcMode } from "./DebtInstallmentFields";

export interface DebtFormSheetProps {
  open: boolean;
  editing: DebtRecord | null;
  existingInstitutions?: ReadonlyArray<string>;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  onClose: () => void;
  onSave: (input: Omit<DebtInput, "id">) => void;
  modeSwitch?: React.ReactNode;
}

const DEBT_KINDS: ReadonlyArray<DebtKind> = ["installment", "loan", "credit_card", "other"];
const CURRENCIES: ReadonlyArray<CurrencyCode> = ["TRY", "USD", "EUR"];

function normalizeNumericInput(raw: string): string {
  return raw.trim().replace(",", ".");
}

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 1 && n <= 600 ? n : null;
}

export function DebtFormSheet({
  open,
  editing,
  existingInstitutions = [],
  customCategories = [],
  onAddCustomCategory,
  onClose,
  onSave,
  modeSwitch,
}: DebtFormSheetProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const [title, setTitle] = useState("");
  const [institution, setInstitution] = useState("");
  const [kind, setKind] = useState<DebtKind>("installment");
  const [currency, setCurrency] = useState<CurrencyCode>("TRY");
  const [categoryId, setCategoryId] = useState("LOAN_INSTALLMENT");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [calcMode, setCalcMode] = useState<DebtCalcMode>("from_total");
  const [remainingAmount, setRemainingAmount] = useState("");
  const [monthlyPayment, setMonthlyPayment] = useState("");
  const [remainingInstallments, setRemainingInstallments] = useState("");
  const [totalInstallments, setTotalInstallments] = useState("");
  const [showTotalInstallments, setShowTotalInstallments] = useState(false);
  const [firstDueDate, setFirstDueDate] = useState("");
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [autoPayEnabled, setAutoPayEnabled] = useState(false);
  const [autoPostToCashflow, setAutoPostToCashflow] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNewCategoryName("");
    setCalcMode("from_total");
    if (editing) {
      setTitle(editing.title);
      setInstitution(editing.institution ?? "");
      setKind(editing.kind);
      setCurrency(editing.currency);
      setCategoryId(editing.categoryId ?? defaultCashflowCategoryForDebt(editing.kind));
      setRemainingAmount(editing.remainingAmount);
      setMonthlyPayment(editing.monthlyPayment ?? "");
      setRemainingInstallments(editing.remainingInstallments !== undefined ? String(editing.remainingInstallments) : "");
      setTotalInstallments(editing.totalInstallments ? String(editing.totalInstallments) : "");
      setShowTotalInstallments(
        editing.totalInstallments !== undefined &&
          editing.remainingInstallments !== undefined &&
          editing.totalInstallments !== editing.remainingInstallments,
      );
      const nextFirstDue = editing.firstDueDate ?? (editing.dueDay ? resolveNextDueDateIso(editing, todayIso) ?? "" : "");
      setFirstDueDate(nextFirstDue);
      setIncludeInNetWorth(editing.includeInNetWorth !== false);
      setAutoPayEnabled(editing.autoPayEnabled === true);
      setAutoPostToCashflow(editing.autoPostToCashflow === true);
      setNote(editing.note ?? "");
    } else {
      setTitle("");
      setInstitution("");
      setKind("installment");
      setCurrency("TRY");
      setCategoryId("LOAN_INSTALLMENT");
      setRemainingAmount("");
      setMonthlyPayment("");
      setRemainingInstallments("");
      setTotalInstallments("");
      setShowTotalInstallments(false);
      setFirstDueDate("");
      setIncludeInNetWorth(true);
      setAutoPayEnabled(false);
      setAutoPostToCashflow(false);
      setNote("");
    }
  }, [open, editing, todayIso]);

  const isCreditCard = kind === "credit_card";
  const expenseCustomCategories = customCategories.filter((c) => c.flow === "EXPENSE");

  const livePreview = useMemo(() => {
    if (isCreditCard) return null;
    const count = parsePositiveInt(remainingInstallments);
    if (!count) return null;
    try {
      if (calcMode === "from_total") {
        const totalStr = normalizeNumericInput(remainingAmount);
        if (!totalStr) return null;
        return deriveInstallmentAmounts({ totalAmount: totalStr, installmentCount: count });
      }
      const monthlyStr = normalizeNumericInput(monthlyPayment);
      if (!monthlyStr) return null;
      return deriveInstallmentAmounts({ monthlyPayment: monthlyStr, installmentCount: count });
    } catch {
      return null;
    }
  }, [isCreditCard, calcMode, remainingAmount, monthlyPayment, remainingInstallments]);

  const handleAddInlineCategory = () => {
    if (!onAddCustomCategory || !newCategoryName.trim()) return;
    try {
      const created = onAddCustomCategory(newCategoryName.trim(), "EXPENSE");
      if (!created) return;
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
      const trimmedDate = firstDueDate.trim();
      if (trimmedDate && !isValidIsoDate(trimmedDate)) {
        setError(isCreditCard ? "Son ödeme tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır." : "İlk ödeme tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır.");
        return;
      }
      const parsedDueDay = trimmedDate ? Number(trimmedDate.slice(8, 10)) : undefined;

      const basePayload = {
        title: title.trim(),
        institution: institution.trim() || undefined,
        kind,
        currency,
        categoryId: categoryId || undefined,
        dueDay: parsedDueDay,
        firstDueDate: trimmedDate || undefined,
        includeInNetWorth,
        processedMonths: editing?.processedMonths ?? [],
        status: editing?.status ?? "active",
        note: note.trim() || undefined,
      };

      if (isCreditCard) {
        onSave({
          ...basePayload,
          remainingAmount: normalizeNumericInput(remainingAmount),
          monthlyPayment: undefined,
          totalInstallments: undefined,
          remainingInstallments: undefined,
          autoPayEnabled: false,
          autoPostToCashflow: false,
        });
        if (!isVersionWriteBlocked()) onClose();
        return;
      }

      const parsedRemaining = remainingInstallments.trim() ? Number(remainingInstallments.trim()) : undefined;
      const parsedTotal = showTotalInstallments && totalInstallments.trim()
        ? Number(totalInstallments.trim())
        : parsedRemaining && parsedRemaining >= 1 ? parsedRemaining : undefined;

      let finalRemaining = normalizeNumericInput(remainingAmount);
      let finalMonthly = monthlyPayment.trim() ? normalizeNumericInput(monthlyPayment) : undefined;

      if (calcMode === "from_total" && livePreview) {
        finalRemaining = livePreview.totalAmount;
        finalMonthly = livePreview.monthlyPayment;
      } else if (calcMode === "from_monthly") {
        if (!livePreview) {
          setError("Aylık taksitten hesaplamak için taksit tutarı ve kalan taksit sayısı girin.");
          return;
        }
        finalRemaining = livePreview.totalAmount;
        finalMonthly = livePreview.monthlyPayment;
      }

      if (autoPayEnabled && (!finalMonthly || !parsedDueDay)) {
        setError("Otomatik taksit düşümü için aylık taksit ve ilk ödeme tarihi girilmelidir.");
        return;
      }

      onSave({
        ...basePayload,
        remainingAmount: finalRemaining,
        monthlyPayment: finalMonthly,
        totalInstallments: parsedTotal,
        remainingInstallments: parsedRemaining,
        autoPayEnabled,
        autoPostToCashflow: autoPayEnabled ? autoPostToCashflow : false,
      });
      if (!isVersionWriteBlocked()) onClose();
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

        <div className="space-y-1.5 sm:col-span-2">
          <label className="block text-xs text-slate-600">
            Kurum / Kart (opsiyonel)
            <input
              type="text"
              maxLength={DEBT_INSTITUTION_MAX_LEN}
              data-testid="debt-institution-input"
              placeholder="Örn. Garanti, Enpara"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="kr-input mt-1"
            />
          </label>
          {existingInstitutions.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" aria-label="Kayıtlı kurum önerileri">
              {existingInstitutions.map((name) => {
                const selected = institution.trim().toLocaleLowerCase("tr-TR") === name.toLocaleLowerCase("tr-TR");
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setInstitution(name)}
                    className={`kr-filter-chip ${selected ? "is-selected" : ""}`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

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
              <option key={k} value={k}>{DEBT_KIND_LABELS[k]}</option>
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
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>

        {isCreditCard ? (
          <label className="block text-xs text-slate-600 sm:col-span-2">
            Dönem Borcu / Kalan Bakiye ({currency})
            <input
              type="text"
              inputMode="decimal"
              required
              data-testid="debt-remaining-input"
              placeholder="Örn: 12500"
              value={remainingAmount}
              onChange={(e) => setRemainingAmount(e.target.value)}
              className="kr-input kr-tabular mt-1"
            />
          </label>
        ) : (
          <DebtInstallmentFields
            calcMode={calcMode}
            onCalcModeChange={setCalcMode}
            currency={currency}
            remainingAmount={remainingAmount}
            onRemainingAmountChange={setRemainingAmount}
            monthlyPayment={monthlyPayment}
            onMonthlyPaymentChange={setMonthlyPayment}
            remainingInstallments={remainingInstallments}
            onRemainingInstallmentsChange={setRemainingInstallments}
            totalInstallments={totalInstallments}
            onTotalInstallmentsChange={setTotalInstallments}
            showTotalInstallments={showTotalInstallments}
            onShowTotalInstallments={() => setShowTotalInstallments(true)}
            livePreview={livePreview}
          />
        )}

        <DebtFormOptions
          isCreditCard={isCreditCard}
          firstDueDate={firstDueDate}
          onFirstDueDateChange={setFirstDueDate}
          todayIso={todayIso}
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
