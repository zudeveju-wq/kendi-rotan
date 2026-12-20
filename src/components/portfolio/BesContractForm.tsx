"use client";

import React, { useMemo, useState } from "react";
import { tr } from "@/content/tr";
import {
  BES_PROVIDER_PRESETS,
  calculateContractTenureMonths,
  DEFAULT_BANK_SETTLEMENT_DAYS,
  DEFAULT_CARD_SETTLEMENT_DAYS,
  type BesContract,
  type BesContractInput,
  type BesPaymentMethod,
} from "@/core/finance";
import { BesFundRowsEditor, isValidFundRows, type BesFundRowDraft } from "./BesFundRowsEditor";
import {
  getTodayIso,
  parseNonNegativeAmount,
  parsePositiveAmount,
  startDateFromTenureMonths,
} from "./besUiHelpers";
import { useBesFormGate } from "./useBesFormGate";

export interface BesContractFormProps {
  initialContract?: BesContract | null;
  onSubmit: (input: Omit<BesContractInput, "id">) => boolean | void;
  onCancel?: () => void;
  submitLabel?: string;
}

const OTHER_PROVIDER = "Diğer";

function resolvePresetProvider(provider?: string): { preset: string; custom: string } {
  if (!provider) return { preset: BES_PROVIDER_PRESETS[0], custom: "" };
  if ((BES_PROVIDER_PRESETS as readonly string[]).includes(provider) && provider !== OTHER_PROVIDER) {
    return { preset: provider, custom: "" };
  }
  return { preset: OTHER_PROVIDER, custom: provider };
}

export function BesContractForm({
  initialContract,
  onSubmit,
  onCancel,
  submitLabel,
}: BesContractFormProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const initialProvider = resolvePresetProvider(initialContract?.provider);
  const [providerPreset, setProviderPreset] = useState(initialProvider.preset);
  const [customProvider, setCustomProvider] = useState(initialProvider.custom);
  const [label, setLabel] = useState(initialContract?.label ?? "");
  const [startDate, setStartDate] = useState(initialContract?.startDate ?? todayIso);
  const [tenureMonthsInput, setTenureMonthsInput] = useState(() =>
    String(
      initialContract ? calculateContractTenureMonths(initialContract.startDate, todayIso) : 0,
    ),
  );
  const [retirementEligible, setRetirementEligible] = useState(
    Boolean(initialContract?.retirementEligible),
  );
  const [pendingContributionTry, setPendingContributionTry] = useState(
    initialContract?.pendingContributionTry ?? "",
  );
  const [funds, setFunds] = useState<BesFundRowDraft[]>(() =>
    initialContract?.funds.length
      ? initialContract.funds.map((f, idx) => ({
          key: `fund-${idx}`,
          symbol: f.symbol,
          weightPercent: f.weightPercent,
          unitPrice: "",
        }))
      : [{ key: "fund-0", symbol: "", weightPercent: "100", unitPrice: "" }],
  );
  const [recurringEnabled, setRecurringEnabled] = useState(
    initialContract ? initialContract.recurringPlan.enabled : true,
  );
  const [amountTry, setAmountTry] = useState(initialContract?.recurringPlan.amountTry ?? "");
  const [dayOfMonth, setDayOfMonth] = useState(
    String(initialContract?.recurringPlan.dayOfMonth ?? 10),
  );
  const [paymentMethod, setPaymentMethod] = useState<BesPaymentMethod>(
    initialContract?.recurringPlan.paymentMethod ?? "BANK_ACCOUNT",
  );
  const [settlementDays, setSettlementDays] = useState(
    String(
      initialContract?.recurringPlan.settlementDays ??
        (initialContract?.recurringPlan.paymentMethod === "CREDIT_CARD"
          ? DEFAULT_CARD_SETTLEMENT_DAYS
          : DEFAULT_BANK_SETTLEMENT_DAYS),
    ),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showValidation, markTouched, markSubmitted } = useBesFormGate();

  const resolvedProvider =
    providerPreset === OTHER_PROVIDER ? customProvider.trim() : providerPreset;

  const validationHint = useMemo(() => {
    if (!resolvedProvider) return tr.bes.hintMissingProvider;
    if (!label.trim()) return tr.bes.hintMissingLabel;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return tr.bes.hintMissingStartDate;
    if (!isValidFundRows(funds)) return tr.bes.hintInvalidFunds;
    const dayNum = Number(dayOfMonth);
    const settleNum = Number(settlementDays);
    if (
      !Number.isInteger(dayNum) ||
      dayNum < 1 ||
      dayNum > 28 ||
      !Number.isInteger(settleNum) ||
      settleNum < 0 ||
      settleNum > 90
    ) {
      return tr.bes.hintInvalidRecurring;
    }
    if (recurringEnabled && !parsePositiveAmount(amountTry)) {
      return tr.bes.hintInvalidRecurring;
    }
    return null;
  }, [amountTry, dayOfMonth, funds, label, recurringEnabled, resolvedProvider, settlementDays, startDate]);

  const handleStartDateChange = (nextDate: string) => {
    setStartDate(nextDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      try {
        setTenureMonthsInput(String(calculateContractTenureMonths(nextDate, todayIso)));
      } catch {
        // Gecersiz tarih durumunda ay alanini koru
      }
    }
  };

  const handleTenureMonthsChange = (raw: string) => {
    setTenureMonthsInput(raw);
    const cleaned = raw.trim();
    if (/^\d+$/.test(cleaned)) {
      setStartDate(startDateFromTenureMonths(Number(cleaned), todayIso));
    }
  };

  const handlePaymentMethodChange = (method: BesPaymentMethod) => {
    setPaymentMethod(method);
    setSettlementDays(
      String(method === "CREDIT_CARD" ? DEFAULT_CARD_SETTLEMENT_DAYS : DEFAULT_BANK_SETTLEMENT_DAYS),
    );
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (validationHint || submitting) {
      markSubmitted();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const normalizedAmount = recurringEnabled
        ? (parsePositiveAmount(amountTry)?.toFixed(2) ?? "0.00")
        : "0.00";
      const parsedPending = pendingContributionTry.trim()
        ? parseNonNegativeAmount(pendingContributionTry)
        : null;
      const accepted = onSubmit({
        provider: resolvedProvider,
        label: label.trim(),
        startDate,
        funds: funds.map((f) => ({ symbol: f.symbol.trim().toUpperCase(), weightPercent: f.weightPercent.trim().replace(",", ".") })),
        stateContributionMode: initialContract?.stateContributionMode ?? "AMOUNT_ONLY",
        stateSymbol: initialContract?.stateSymbol,
        retirementEligible,
        pendingContributionTry: parsedPending && parsedPending.gt(0) ? parsedPending.toFixed(2) : null,
        recurringPlan: {
          enabled: recurringEnabled,
          paused: initialContract?.recurringPlan.paused ?? false,
          amountTry: normalizedAmount,
          dayOfMonth: Number(dayOfMonth),
          paymentMethod,
          settlementDays: Number(settlementDays),
          processedMonths: initialContract?.recurringPlan.processedMonths ?? [],
        },
      });
      if (accepted === false) setSubmitting(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr.bes.hintInvalidFunds);
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} onChange={markTouched} data-testid="bes-contract-form" className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          {tr.bes.providerLabel}
          <select
            value={providerPreset}
            onChange={(e) => setProviderPreset(e.target.value)}
            data-testid="bes-contract-provider"
            className="input-field mt-1 min-h-[48px] w-full"
          >
            {BES_PROVIDER_PRESETS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>

        {providerPreset === OTHER_PROVIDER ? (
          <label className="block text-xs text-slate-600">
            {tr.bes.customProviderLabel}
            <input
              type="text"
              value={customProvider}
              onChange={(e) => setCustomProvider(e.target.value)}
              placeholder={tr.bes.customProviderPlaceholder}
              data-testid="bes-contract-custom-provider"
              className="input-field mt-1 min-h-[48px] w-full"
            />
          </label>
        ) : null}

        <label className="block text-xs text-slate-600">
          {tr.bes.contractLabel}
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={tr.bes.contractLabelPlaceholder}
            data-testid="bes-contract-label"
            className="input-field mt-1 min-h-[48px] w-full"
          />
        </label>

        <label className="block text-xs text-slate-600">
          {tr.bes.startDateLabel}
          <input
            type="date"
            value={startDate}
            onChange={(e) => handleStartDateChange(e.target.value)}
            data-testid="bes-contract-start-date"
            className="input-field kr-tabular mt-1 min-h-[48px] w-full"
          />
        </label>

        <label className="block text-xs text-slate-600">
          {tr.bes.tenureMonthsLabel}
          <input
            type="text"
            inputMode="numeric"
            value={tenureMonthsInput}
            onChange={(e) => handleTenureMonthsChange(e.target.value)}
            data-testid="bes-contract-tenure-months"
            className="input-field kr-tabular mt-1 min-h-[48px] w-full"
          />
        </label>
      </div>

      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={retirementEligible}
          onChange={(e) => setRetirementEligible(e.target.checked)}
          data-testid="bes-contract-retirement"
          className="h-5 w-5 shrink-0"
        />
        {tr.bes.retirementEligibleLabel}
      </label>

      <BesFundRowsEditor rows={funds} onChange={setFunds} testIdPrefix="bes-contract-fund" emphasizeGap={showValidation} onInteract={markTouched} />

      <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-3">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
          <input
            type="checkbox"
            checked={recurringEnabled}
            onChange={(e) => setRecurringEnabled(e.target.checked)}
            data-testid="bes-contract-recurring-enabled"
            className="h-5 w-5 shrink-0"
          />
          {tr.bes.recurringEnableLabel}
        </label>

        {recurringEnabled ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-600">
              {tr.bes.recurringAmountLabel}
              <input
                type="text"
                inputMode="decimal"
                value={amountTry}
                onChange={(e) => setAmountTry(e.target.value)}
                placeholder="4500"
                data-testid="bes-contract-recurring-amount"
                className="input-field kr-tabular mt-1 min-h-[48px] w-full"
              />
            </label>

            <label className="block text-xs text-slate-600">
              {tr.bes.recurringDayLabel}
              <input
                type="text"
                inputMode="numeric"
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(e.target.value)}
                data-testid="bes-contract-recurring-day"
                className="input-field kr-tabular mt-1 min-h-[48px] w-full"
              />
            </label>

            <label className="block text-xs text-slate-600">
              {tr.bes.paymentMethodLabel}
              <select
                value={paymentMethod}
                onChange={(e) => handlePaymentMethodChange(e.target.value as BesPaymentMethod)}
                data-testid="bes-contract-payment-method"
                className="input-field mt-1 min-h-[48px] w-full"
              >
                <option value="BANK_ACCOUNT">{tr.bes.methodBank}</option>
                <option value="CREDIT_CARD">{tr.bes.methodCard}</option>
              </select>
            </label>

            <label className="block text-xs text-slate-600">
              {tr.bes.settlementDaysLabel}
              <input
                type="text"
                inputMode="numeric"
                value={settlementDays}
                onChange={(e) => setSettlementDays(e.target.value)}
                data-testid="bes-contract-settlement-days"
                className="input-field kr-tabular mt-1 min-h-[48px] w-full"
              />
            </label>
          </div>
        ) : null}
      </div>

      <label className="block text-xs text-slate-600">
        {tr.besExtra.pendingContributionRowLabel} (TL) (İsteğe bağlı)
        <input
          type="text"
          inputMode="decimal"
          value={pendingContributionTry}
          onChange={(e) => setPendingContributionTry(e.target.value)}
          placeholder="0"
          data-testid="bes-contract-pending-amount"
          className="input-field kr-tabular mt-1 min-h-[48px] w-full"
        />
      </label>

      {error ? <p className="kr-alert-error">{error}</p> : null}

      <div className="kr-sheet-sticky-action space-y-1.5">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-700"
            >
              {tr.common.cancel}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={Boolean(validationHint) || submitting}
            data-testid="bes-contract-submit"
            className="kr-btn-primary disabled:opacity-50"
          >
            {submitLabel ?? (initialContract ? tr.bes.updateContractBtn : tr.bes.saveContractBtn)}
          </button>
        </div>
        {showValidation && validationHint ? (
          <p className="text-right text-xs text-slate-500" data-testid="bes-contract-validation-hint">
            {validationHint}
          </p>
        ) : null}
      </div>
    </form>
  );
}
