"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  applyRecurringTemplateRevision,
  createDividendRecord,
  createRecurringTemplate,
  type DecimalInput,
  type DividendRecordInput,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import {
  createCustomCashflowCategory,
  type CustomCashflowCategory,
  type CustomCategoryFlow,
} from "@/components/fire/customCashflowCategories";
import type { BesMonthlyContributionPlan, BesRebalancePlan, BesSuggestedTrade } from "@/core/finance/besAllocationBasket";
import { applyBesContributionToState, applyBesRebalanceToState } from "./besPortfolioWrites";
import { DEFAULT_BES_SETTINGS, type BesSettings, type StoredAppState } from "./portfolioStoreDefaults";
import { sanitizeBesSettings } from "./recordSanitizers";
import { parseStrictTryAmount } from "./tryAmountInput";

function createLocalId(prefix: string): string {
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 1000).toString(36);
  return `${prefix}-${time}-${rand}`;
}

export function useBudgetAndTrActions(
  setState: Dispatch<SetStateAction<StoredAppState>>,
  latestStateRef?: MutableRefObject<StoredAppState>,
) {
  const addRecurringTemplate = useCallback(
    (input: Omit<RecurringCashflowTemplateInput, "id">) => {
      const id = createLocalId("tpl");
      const validatedAmount = parseStrictTryAmount(input.amount, "Tutar");
      const validated = createRecurringTemplate({ ...input, amount: validatedAmount, id });
      setState((prev) => ({
        ...prev,
        isDemoData: false,
        recurringTemplates: [...(prev.recurringTemplates ?? []), validated],
      }));
      return validated;
    },
    [setState],
  );

  const reviseRecurringTemplate = useCallback(
    (templateId: string, effectiveFromMonth: string, newAmount: DecimalInput) => {
      setState((prev) => {
        const list = prev.recurringTemplates ?? [];
        const index = list.findIndex((item) => item.id === templateId);
        if (index < 0) {
          throw new Error("Tekrarlayan şablon bulunamadı.");
        }
        const updated = applyRecurringTemplateRevision(list[index], effectiveFromMonth, newAmount);
        const next = list.slice();
        next[index] = updated;
        return { ...prev, recurringTemplates: next };
      });
    },
    [setState],
  );

  const toggleRecurringTemplate = useCallback(
    (templateId: string) => {
      setState((prev) => ({
        ...prev,
        recurringTemplates: (prev.recurringTemplates ?? []).map((item) =>
          item.id === templateId ? { ...item, active: !item.active } : item,
        ),
      }));
    },
    [setState],
  );

  const removeRecurringTemplate = useCallback(
    (templateId: string) => {
      setState((prev) => ({
        ...prev,
        recurringTemplates: (prev.recurringTemplates ?? []).filter((item) => item.id !== templateId),
      }));
    },
    [setState],
  );

  const addDividend = useCallback(
    (input: Omit<DividendRecordInput, "id">) => {
      const id = createLocalId("div");
      const validated = createDividendRecord({ ...input, id });
      setState((prev) => ({
        ...prev,
        dividends: [
          ...(prev.dividends ?? []),
          {
            id: validated.id,
            symbol: validated.symbol,
            payDate: validated.payDate,
            grossAmount: validated.grossAmount,
            withholdingTax: validated.withholdingTax,
            currency: validated.currency,
            fxRateTry: validated.fxRateTry,
            notes: validated.notes,
          },
        ],
      }));
      return validated;
    },
    [setState],
  );

  const removeDividend = useCallback(
    (dividendId: string) => {
      setState((prev) => ({
        ...prev,
        dividends: (prev.dividends ?? []).filter((item) => item.id !== dividendId),
      }));
    },
    [setState],
  );

  const applyBesContribution = useCallback(
    (plan: BesMonthlyContributionPlan, trades: BesSuggestedTrade[]) => {
      setState((prev) => applyBesContributionToState(prev, plan, trades));
    },
    [setState],
  );

  const applyBesRebalance = useCallback(
    (plan: BesRebalancePlan) => {
      setState((prev) => applyBesRebalanceToState(prev, plan));
    },
    [setState],
  );

  const updateBesSettings = useCallback(
    (patch: Partial<BesSettings>) => {
      setState((prev) => {
        const current = prev.besSettings ?? DEFAULT_BES_SETTINGS;
        return {
          ...prev,
          besSettings: sanitizeBesSettings({ ...current, ...patch }, current),
        };
      });
    },
    [setState],
  );

  const addCustomCashflowCategory = useCallback(
    (name: string, flow: CustomCategoryFlow): CustomCashflowCategory => {
      const currentExisting = latestStateRef?.current.customCashflowCategories ?? [];
      const created = createCustomCashflowCategory(name, flow, currentExisting);
      if (latestStateRef) {
        latestStateRef.current = {
          ...latestStateRef.current,
          isDemoData: false,
          customCashflowCategories: [...currentExisting, created],
        };
      }
      setState((prev) => {
        const existing = prev.customCashflowCategories ?? [];
        if (existing.some((item) => item.id === created.id)) {
          return prev;
        }
        return {
          ...prev,
          isDemoData: false,
          customCashflowCategories: [...existing, created],
        };
      });
      return created;
    },
    [latestStateRef, setState],
  );

  const deleteCustomCashflowCategory = useCallback(
    (categoryId: string) => {
      setState((prev) => ({
        ...prev,
        customCashflowCategories: (prev.customCashflowCategories ?? []).filter(
          (item) => item.id !== categoryId,
        ),
      }));
    },
    [setState],
  );

  return {
    addRecurringTemplate,
    reviseRecurringTemplate,
    toggleRecurringTemplate,
    removeRecurringTemplate,
    addCustomCashflowCategory,
    deleteCustomCashflowCategory,
    addDividend,
    removeDividend,
    applyBesContribution,
    applyBesRebalance,
    updateBesSettings,
  };
}
