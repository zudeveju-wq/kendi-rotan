"use client";

import React, { useState } from "react";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { PrivateNumberInput, RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import { percentInputToRatio, ratioToPercentInput } from "./cashflowLabels";

export interface FireSettingsSheetProps {
  annualExpense: string;
  expectedRealReturn: string;
  onUpdateFireSettings: (patch: {
    annualExpense?: string;
    expectedRealReturn?: string;
  }) => void;
  onClose: () => void;
}

/**
 * Hedef ayarları (yıllık harcama hedefi ve beklenen yıllık reel getiri) düzenleme çekmecesi.
 */
export function FireSettingsSheet({
  annualExpense,
  expectedRealReturn,
  onUpdateFireSettings,
  onClose,
}: FireSettingsSheetProps) {
  const { isPrivacyMode } = usePrivacy();
  const [annualExpenseDraft, setAnnualExpenseDraft] = useState<string>(() =>
    isPrivacyMode ? "" : annualExpense,
  );
  const [realReturnPctDraft, setRealReturnPctDraft] = useState<string>(() =>
    ratioToPercentInput(expectedRealReturn),
  );

  const handleAnnualExpenseChange = (raw: string) => {
    setAnnualExpenseDraft(raw);
    if (isPrivacyMode && raw.trim() === "") {
      return;
    }
    if (!isVersionWriteBlocked()) onUpdateFireSettings({ annualExpense: raw });
  };

  const handleRealReturnPctChange = (raw: string) => {
    setRealReturnPctDraft(raw);
    const ratio = percentInputToRatio(raw);
    if (ratio !== null && !isVersionWriteBlocked()) {
      onUpdateFireSettings({ expectedRealReturn: ratio });
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const patch: { annualExpense?: string; expectedRealReturn?: string } = {};
    if (!(isPrivacyMode && annualExpenseDraft.trim() === "")) {
      patch.annualExpense = annualExpenseDraft;
    }
    const ratio = percentInputToRatio(realReturnPctDraft);
    if (ratio !== null) {
      patch.expectedRealReturn = ratio;
    }
    if (Object.keys(patch).length > 0) {
      onUpdateFireSettings(patch);
    }
    if (!isVersionWriteBlocked()) onClose();
  };

  return (
    <RecordEditSheet
      title={tr.planning.fireSettingsTitle}
      testId="fire-settings-sheet"
      closeButtonVariant="icon"
      onClose={onClose}
    >
      <p className="text-xs text-slate-500">{tr.planning.fireSettingsSubtitle}</p>
      <form onSubmit={handleSubmit} className="space-y-3">
        <PrivateNumberInput
          label={tr.planning.annualExpenseLabel}
          value={annualExpenseDraft}
          masked={isPrivacyMode}
          testId="fire-annual-expense-input"
          onChange={handleAnnualExpenseChange}
        />

        <label className="block text-xs text-slate-600">
          {tr.planning.expectedRealReturnLabel}
          <input
            type="text"
            inputMode="decimal"
            data-testid="real-return-pct-input"
            placeholder="5"
            value={realReturnPctDraft}
            onChange={(e) => handleRealReturnPctChange(e.target.value)}
            className="input-field kr-tabular mt-1 w-full"
          />
        </label>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="kr-touch-btn min-h-[48px] rounded-md border border-slate-300 px-4 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {tr.common.cancel}
          </button>
          <button
            type="submit"
            data-testid="fire-settings-save-btn"
            className="kr-btn-primary min-h-[48px]"
          >
            {tr.common.save}
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}
