"use client";

import React from "react";
import { RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import type { BesContract } from "@/core/finance";
import { BesAllocationChangeForm } from "./BesAllocationChangeForm";
import { BesContractForm } from "./BesContractForm";
import { BesExtraContributionForm } from "./BesExtraContributionForm";
import { BesOpeningBalanceForm } from "./BesOpeningBalanceForm";
import type { BesContractsActions } from "./besUiHelpers";

export type BesModalMode =
  | { type: "create" }
  | { type: "edit"; contractId: string }
  | { type: "opening"; contractId: string }
  | { type: "extra"; contractId: string }
  | { type: "allocation"; contractId: string };

export interface BesContractModalProps {
  mode: BesModalMode;
  contracts: readonly BesContract[];
  participantBalancesById: Record<string, string>;
  actions: BesContractsActions;
  onClose: () => void;
  onNotify: (message: string) => void;
}

export function BesContractModal({
  mode,
  contracts,
  participantBalancesById,
  actions,
  onClose,
  onNotify,
}: BesContractModalProps) {
  const contract =
    mode.type === "create"
      ? null
      : contracts.find((item) => item.id === mode.contractId) ?? null;

  if (mode.type !== "create" && !contract) {
    return null;
  }

  const title =
    mode.type === "create"
      ? tr.bes.modalCreateTitle
      : mode.type === "edit"
        ? tr.bes.modalEditTitle
        : mode.type === "opening"
          ? `${contract!.provider} · ${tr.bes.modalOpeningTitle}`
          : mode.type === "extra"
            ? `${contract!.provider} · ${tr.bes.modalExtraTitle}`
            : `${contract!.provider} · ${tr.bes.modalAllocationTitle}`;

  return (
    <RecordEditSheet title={title} testId={`bes-modal-${mode.type}`} onClose={onClose}>
      {mode.type === "create" ? (
        <BesContractForm
          onSubmit={(input) => {
            actions.addBesContract(input);
            onNotify(tr.bes.successContractCreated);
            onClose();
          }}
          onCancel={onClose}
        />
      ) : null}

      {mode.type === "edit" && contract ? (
        <BesContractForm
          initialContract={contract}
          onSubmit={(input) => {
            actions.updateBesContract(contract.id, input);
            onNotify(tr.bes.successContractUpdated);
            onClose();
          }}
          onCancel={onClose}
        />
      ) : null}

      {mode.type === "opening" && contract ? (
        <BesOpeningBalanceForm
          contract={contract}
          onSaveOpening={(input) => {
            if (input.updatedFunds || input.stateSymbol) {
              actions.updateBesContract(contract.id, {
                ...(input.updatedFunds ? { funds: input.updatedFunds } : {}),
                ...(input.stateSymbol
                  ? { stateSymbol: input.stateSymbol, stateContributionMode: "FUND_UNIT" }
                  : {}),
              });
            }
            actions.applyBesContractOpeningBalance({
              contractId: contract.id,
              asOfDate: input.asOfDate,
              participantBalanceTry: input.participantBalanceTry,
              stateContributionBalanceTry: input.stateContributionBalanceTry,
              unitPricesBySymbol: input.unitPricesBySymbol,
            });
            onNotify(tr.bes.successOpeningSaved);
          }}
          onCancel={onClose}
        />
      ) : null}

      {mode.type === "extra" && contract ? (
        <BesExtraContributionForm
          contracts={contracts}
          lockedContractId={contract.id}
          onSubmitExtra={(input) => {
            actions.addExtraBesContribution(input);
            onNotify(
              input.settleImmediately ? tr.bes.successExtraSettled : tr.bes.successExtraPending,
            );
          }}
          onCancel={onClose}
        />
      ) : null}

      {mode.type === "allocation" && contract ? (
        <BesAllocationChangeForm
          contract={contract}
          currentParticipantBalanceTry={participantBalancesById[contract.id] ?? "0.00"}
          onSubmitAllocation={(input) => {
            actions.changeBesContractAllocation(input);
            onNotify(tr.bes.successAllocationUpdated);
          }}
          onCancel={onClose}
        />
      ) : null}
    </RecordEditSheet>
  );
}
