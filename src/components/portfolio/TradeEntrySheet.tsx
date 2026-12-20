"use client";

import React, { useMemo, useState } from "react";
import type { BulkHoldingCommitInput } from "@/components/dashboard/bulkAssetCommit";
import type { HoldingRecord, PortfolioTradeSubmitInput } from "@/components/dashboard/recordTypes";
import { BulkAssetEntryForm } from "@/components/entry/BulkAssetEntryForm";
import type { BulkCommitOptions, BulkCommitStatus } from "@/components/entry/csvCommitOutcome";
import { RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import {
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type BesContract,
  type CustomPortfolio,
  type TradeSide,
} from "@/core/finance";
import type { BesContractsActions } from "./besUiHelpers";
import { TradeEntryBesTab } from "./TradeEntryBesTab";
import { TradeEntrySingleForm } from "./TradeEntrySingleForm";

export type TradeSheetMode = "single" | "bulk" | "bes";

export interface TradeEntrySheetProps {
  holdings: HoldingRecord[];
  usdTryRate: string;
  presetHolding?: HoldingRecord | null;
  initialSide?: TradeSide;
  initialSheetMode?: TradeSheetMode;
  besContracts?: readonly BesContract[];
  besActions?: Pick<BesContractsActions, "addBesContract" | "addExtraBesContribution">;
  portfolios?: readonly CustomPortfolio[];
  defaultPortfolioId?: string;
  onClose: () => void;
  onSubmitTrade: (input: PortfolioTradeSubmitInput) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions) => BulkCommitStatus | unknown;
  modeSwitch?: React.ReactNode;
}

const SHEET_TABS: ReadonlyArray<{ mode: TradeSheetMode; label: string }> = [
  { mode: "single", label: tr.tools.tradeTabs.single },
  { mode: "bulk", label: tr.tools.tradeTabs.bulk },
  { mode: "bes", label: tr.tools.tradeTabs.bes },
];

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
  onCommitBulkAssets,
  modeSwitch,
}: TradeEntrySheetProps) {
  const safePortfolios = useMemo(() => sanitizeCustomPortfolios(portfolios), [portfolios]);
  const initialBulkPortfolioId =
    defaultPortfolioId && safePortfolios.some((p) => p.id === defaultPortfolioId)
      ? defaultPortfolioId
      : resolveFallbackPortfolioId(safePortfolios);
  const [bulkPortfolioId, setBulkPortfolioId] = useState<string>(initialBulkPortfolioId);
  const [sheetMode, setSheetMode] = useState<TradeSheetMode>(
    presetHolding ? "single" : initialSheetMode,
  );
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  const showTabBar = !presetHolding;

  return (
    <RecordEditSheet
      title={presetHolding ? `${presetHolding.symbol} — İşlem Ekle` : "Yeni İşlem Ekle"}
      testId="trade-entry-sheet"
      onClose={onClose}
      footer={sheetMode === "single" ? <div ref={setActionHost} /> : undefined}
    >
      {!presetHolding && modeSwitch ? modeSwitch : null}
      {showTabBar ? (
        <div
          className="mb-3 grid w-full grid-cols-3 gap-1.5"
          role="tablist"
          aria-label={tr.tradeSheet.modeAria}
        >
          {SHEET_TABS.map((tab) => {
            const active = sheetMode === tab.mode;
            return (
              <button
                key={tab.mode}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`trade-mode-${tab.mode}`}
                onClick={() => setSheetMode(tab.mode)}
                className={`kr-touch-btn min-h-[48px] w-full min-w-0 whitespace-nowrap rounded-md border px-2 text-xs font-semibold sm:text-sm ${
                  active ? "kr-chip-active" : ""
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {sheetMode === "bes" ? (
        besActions ? (
          <TradeEntryBesTab contracts={besContracts} actions={besActions} onClose={onClose} />
        ) : (
          <p className="kr-alert-info text-xs">{tr.tools.tradeTabs.besUnavailable}</p>
        )
      ) : sheetMode === "bulk" ? (
        <BulkAssetEntryForm
          portfolios={safePortfolios}
          selectedPortfolioId={bulkPortfolioId}
          onSelectPortfolio={setBulkPortfolioId}
          onCommitAssets={(items, options) => onCommitBulkAssets?.(items, options)}
          onAfterSingleSave={onClose}
        />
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
          actionHost={actionHost}
        />
      )}
    </RecordEditSheet>
  );
}
