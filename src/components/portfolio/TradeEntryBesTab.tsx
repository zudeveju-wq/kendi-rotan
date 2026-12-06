"use client";

import React, { useState } from "react";
import { tr } from "@/content/tr";
import type { BesContract } from "@/core/finance";
import { BesContractForm } from "./BesContractForm";
import { BesExtraContributionForm } from "./BesExtraContributionForm";
import type { BesContractsActions } from "./besUiHelpers";

export interface TradeEntryBesTabProps {
  contracts: readonly BesContract[];
  actions: Pick<BesContractsActions, "addBesContract" | "addExtraBesContribution">;
  onClose: () => void;
}

export function TradeEntryBesTab({ contracts, actions, onClose }: TradeEntryBesTabProps) {
  const [creatingContract, setCreatingContract] = useState(contracts.length === 0);
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);

  if (creatingContract || contracts.length === 0) {
    return (
      <div className="space-y-3" data-testid="trade-bes-create-view">
        {contracts.length === 0 ? (
          <p className="kr-alert-info">{tr.tradeSheet.besEmptyHint}</p>
        ) : (
          <button
            type="button"
            data-testid="trade-bes-back-to-extra"
            onClick={() => setCreatingContract(false)}
            className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800"
          >
            {tr.tradeSheet.besBackToExtraBtn}
          </button>
        )}
        <BesContractForm
          onSubmit={(input) => {
            actions.addBesContract(input);
            setCreatedBanner(tr.bes.successContractCreated);
            setCreatingContract(false);
          }}
          onCancel={onClose}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="trade-bes-extra-view">
      {createdBanner ? (
        <p className="kr-alert-success" data-testid="trade-bes-created-banner">
          {createdBanner}
        </p>
      ) : null}
      <div className="flex justify-end">
        <button
          type="button"
          data-testid="trade-bes-new-contract-btn"
          onClick={() => {
            setCreatedBanner(null);
            setCreatingContract(true);
          }}
          className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800"
        >
          {tr.tradeSheet.besNewContractBtn}
        </button>
      </div>
      <BesExtraContributionForm
        contracts={contracts}
        onSubmitExtra={(input) => {
          actions.addExtraBesContribution(input);
        }}
        onCancel={onClose}
      />
    </div>
  );
}
