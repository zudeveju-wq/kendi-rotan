"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  createBesContract,
  createExtraBesContribution,
  generateDueBesContributions,
  type BesAllocationChangeMode,
  type BesContract,
  type BesContractFundInput,
  type BesContractInput,
  type BesPaymentMethod,
  type DecimalInput,
} from "@/core/finance";
import {
  applyBesContractAllocationChangeToState,
  applyBesContractOpeningBalanceToState,
  applyBesContractStateContributionUpdateToState,
  settlePendingBesContributionToState,
} from "./besPortfolioWrites";
import { getTodayIsoDate, type StoredAppState } from "./portfolioStoreDefaults";

function createContractLocalId(prefix: string): string {
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 1000).toString(36);
  return `${prefix}-${time}-${rand}`;
}

export function useBesContractActions(
  setState: Dispatch<SetStateAction<StoredAppState>>,
  stateRef?: MutableRefObject<StoredAppState>,
) {
  const addBesContract = useCallback(
    (input: Omit<BesContractInput, "id"> & { id?: string }) => {
      const validated = createBesContract({
        ...input,
        id: input.id ?? createContractLocalId("besc"),
      });
      setState((prev) => ({
        ...prev,
        besContracts: [...(prev.besContracts ?? []), validated],
      }));
      return validated;
    },
    [setState],
  );

  const updateBesContract = useCallback(
    (contractId: string, patch: Partial<Omit<BesContractInput, "id">>) => {
      setState((prev) => {
        const list = prev.besContracts ?? [];
        const index = list.findIndex((item) => item.id === contractId);
        if (index < 0) {
          throw new Error("BES sözleşmesi bulunamadı.");
        }
        const current = list[index];
        const updated = createBesContract({
          ...current,
          ...patch,
          id: current.id,
          recurringPlan: patch.recurringPlan
            ? { ...current.recurringPlan, ...patch.recurringPlan }
            : current.recurringPlan,
        });
        const next = list.slice();
        next[index] = updated;
        return { ...prev, besContracts: next };
      });
    },
    [setState],
  );

  const removeBesContract = useCallback(
    (contractId: string) => {
      setState((prev) => ({
        ...prev,
        besContracts: (prev.besContracts ?? []).filter((item) => item.id !== contractId),
      }));
    },
    [setState],
  );

  const toggleBesContractPause = useCallback(
    (contractId: string, paused?: boolean) => {
      setState((prev) => ({
        ...prev,
        besContracts: (prev.besContracts ?? []).map((item) =>
          item.id === contractId
            ? {
                ...item,
                recurringPlan: {
                  ...item.recurringPlan,
                  paused: paused ?? !item.recurringPlan.paused,
                },
              }
            : item,
        ),
      }));
    },
    [setState],
  );

  const changeBesContractAllocation = useCallback(
    (input: {
      contractId: string;
      nextFunds: ReadonlyArray<BesContractFundInput>;
      mode: BesAllocationChangeMode;
      tradeDate?: string;
      totalBalanceTry?: DecimalInput;
      unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
      fundNamesBySymbol?: Record<string, string>;
    }) => {
      setState((prev) => applyBesContractAllocationChangeToState(prev, input));
    },
    [setState],
  );

  const applyBesContractOpeningBalance = useCallback(
    (input: {
      contractId: string;
      asOfDate?: string;
      participantBalanceTry: DecimalInput;
      participantPrincipalTry?: DecimalInput | null;
      stateContributionBalanceTry?: DecimalInput;
      statePrincipalTry?: DecimalInput | null;
      trackStateWithBefas?: boolean;
      stateSymbol?: string | null;
      unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
      fundNamesBySymbol?: Record<string, string>;
    }) => {
      setState((prev) => {
        const contract = (prev.besContracts ?? []).find((item) => item.id === input.contractId);
        if (!contract) {
          throw new Error("BES sözleşmesi bulunamadı.");
        }
        return applyBesContractOpeningBalanceToState(prev, {
          contract,
          asOfDate: input.asOfDate ?? getTodayIsoDate(),
          participantBalanceTry: input.participantBalanceTry,
          participantPrincipalTry: input.participantPrincipalTry,
          stateContributionBalanceTry: input.stateContributionBalanceTry,
          statePrincipalTry: input.statePrincipalTry,
          trackStateWithBefas: input.trackStateWithBefas,
          stateSymbol: input.stateSymbol,
          unitPricesBySymbol: input.unitPricesBySymbol,
          fundNamesBySymbol: input.fundNamesBySymbol,
        });
      });
    },
    [setState],
  );

  const updateBesContractStateContribution = useCallback(
    (input: {
      contractId: string;
      asOfDate?: string;
      stateContributionBalanceTry: DecimalInput;
      statePrincipalTry?: DecimalInput | null;
      trackWithBefas?: boolean;
      stateSymbol?: string | null;
      unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
      fundNamesBySymbol?: Record<string, string>;
    }) => {
      setState((prev) =>
        applyBesContractStateContributionUpdateToState(prev, {
          ...input,
          asOfDate: input.asOfDate ?? getTodayIsoDate(),
        }),
      );
    },
    [setState],
  );

  const syncDueBesContributions = useCallback(
    (asOfDate: string = getTodayIsoDate()) => {
      if (stateRef) {
        const preview = generateDueBesContributions(
          stateRef.current.besContracts ?? [],
          stateRef.current.besPendingContributions ?? [],
          asOfDate,
        );
        if (preview.created.length === 0) {
          return;
        }
      }
      setState((prev) => {
        const result = generateDueBesContributions(
          prev.besContracts ?? [],
          prev.besPendingContributions ?? [],
          asOfDate,
        );
        if (result.created.length === 0) {
          return prev;
        }
        return {
          ...prev,
          besContracts: result.contracts,
          besPendingContributions: result.pending,
        };
      });
    },
    [setState, stateRef],
  );

  const addExtraBesContribution = useCallback(
    (input: {
      contractId: string;
      amountTry: DecimalInput;
      paymentDate?: string;
      paymentMethod?: BesPaymentMethod;
      settlementDays?: number;
      settleImmediately?: boolean;
      unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
      fundNamesBySymbol?: Record<string, string>;
      includeStateContribution?: boolean;
      note?: string;
    }) => {
      const id = createContractLocalId("bes-ext");
      const paymentDate = input.paymentDate ?? getTodayIsoDate();
      setState((prev) => {
        const contract: BesContract | undefined = (prev.besContracts ?? []).find(
          (item) => item.id === input.contractId,
        );
        if (!contract) {
          throw new Error("BES sözleşmesi bulunamadı.");
        }
        const pendingItem = createExtraBesContribution({
          id,
          contract,
          amountTry: input.amountTry,
          paymentDate,
          paymentMethod: input.paymentMethod,
          settlementDays: input.settlementDays,
          settleImmediately: input.settleImmediately,
          note: input.note,
        });
        const withPending: StoredAppState = {
          ...prev,
          besPendingContributions: [...(prev.besPendingContributions ?? []), pendingItem],
        };
        if (!input.settleImmediately) {
          return withPending;
        }
        return settlePendingBesContributionToState(withPending, {
          pendingId: pendingItem.id,
          asOfDate: paymentDate,
          forceSettle: true,
          unitPricesBySymbol: input.unitPricesBySymbol,
          fundNamesBySymbol: input.fundNamesBySymbol,
          includeStateContribution: input.includeStateContribution,
        });
      });
      return id;
    },
    [setState],
  );

  const settlePendingBesContributionAction = useCallback(
    (input: {
      pendingId: string;
      asOfDate?: string;
      forceSettle?: boolean;
      unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
      fundNamesBySymbol?: Record<string, string>;
      includeStateContribution?: boolean;
    }) => {
      setState((prev) =>
        settlePendingBesContributionToState(prev, {
          ...input,
          asOfDate: input.asOfDate ?? getTodayIsoDate(),
        }),
      );
    },
    [setState],
  );

  return {
    addBesContract,
    updateBesContract,
    removeBesContract,
    toggleBesContractPause,
    changeBesContractAllocation,
    applyBesContractOpeningBalance,
    updateBesContractStateContribution,
    syncDueBesContributions,
    addExtraBesContribution,
    settlePendingBesContribution: settlePendingBesContributionAction,
  };
}
