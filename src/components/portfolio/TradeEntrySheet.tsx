"use client";

import React, { useState } from "react";
import type { HoldingRecord, PortfolioTradeSubmitInput } from "@/components/dashboard/recordTypes";
import { RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import type { BesContract, CustomPortfolio, TradeSide } from "@/core/finance";
import type { BesContractsActions } from "./besUiHelpers";
import { TradeEntryBesTab } from "./TradeEntryBesTab";
import { TradeEntrySingleForm } from "./TradeEntrySingleForm";

export interface TradeEntrySheetProps {
  holdings: HoldingRecord[];
  usdTryRate: string;
  presetHolding?: HoldingRecord | null;
  initialSide?: TradeSide;
  initialSheetMode?: "single" | "bes";
  besContracts?: readonly BesContract[];
  besActions?: Pick<BesContractsActions, "addBesContract" | "addExtraBesContribution">;
  portfolios?: readonly CustomPortfolio[];
  defaultPortfolioId?: string;
  onClose: () => void;
  onSubmitTrade: (input: PortfolioTradeSubmitInput) => void;
}

export function TradeEntrySheet({
  holdings,
  usdTryRate,
  presetHolding,
  initialSide = "buy",
  initialSheetMode = "single",
  besContracts = [],
  besActions,
  portfolios,
  defaultPortfolioId,
  onClose,
  onSubmitTrade,
}: TradeEntrySheetProps) {
  const [sheetMode, setSheetMode] = useState<"single" | "bes">(
    presetHolding ? "single" : initialSheetMode,
  );
  const showBesSwitch = !presetHolding && Boolean(besActions);

  return (
    <RecordEditSheet
      title={presetHolding ? `${presetHolding.symbol} — İşlem Ekle` : "Yeni İşlem Ekle"}
      testId="trade-entry-sheet"
      onClose={onClose}
    >
      {showBesSwitch ? (
        <div
          className="mb-3 grid grid-cols-2 gap-2"
          role="tablist"
          aria-label={tr.tradeSheet.modeAria}
        >
          {(["single", "bes"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={sheetMode === mode}
              data-testid={`trade-mode-${mode}`}
              onClick={() => setSheetMode(mode)}
              className={`kr-touch-btn rounded-md border px-3 text-sm font-semibold ${sheetMode === mode ? "kr-chip-active" : ""}`}
            >
              {mode === "single" ? tr.tradeSheet.modeSingle : tr.tradeSheet.modeBes}
            </button>
          ))}
        </div>
      ) : null}

      {sheetMode === "bes" && besActions ? (
        <TradeEntryBesTab contracts={besContracts} actions={besActions} onClose={onClose} />
      ) : (
        <TradeEntrySingleForm
          holdings={holdings}
          usdTryRate={usdTryRate}
          presetHolding={presetHolding}
          initialSide={initialSide}
          portfolios={portfolios}
          defaultPortfolioId={defaultPortfolioId}
          onClose={onClose}
          onSubmitTrade={onSubmitTrade}
        />
      )}
    </RecordEditSheet>
  );
}
