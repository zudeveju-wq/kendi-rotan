"use client";

import React from "react";
import type {
  HoldingEditPatch,
  HoldingRecord,
  PortfolioTradeEditPatch,
  PortfolioTradeSubmitInput,
} from "@/components/dashboard/recordTypes";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import type { BesContract, CorporateActionInput, CustomPortfolio, HoldingDailyPerformance, TradeSide } from "@/core/finance";
import type { BesContractsActions } from "./besUiHelpers";
import { CorporateActionSheet } from "./CorporateActionSheet";
import { HoldingDetailSheet } from "./HoldingDetailSheet";
import { TradeEntrySheet } from "./TradeEntrySheet";

export interface PortfolioManagerOverlaysProps {
  tradeOpen: boolean;
  tradeSide: TradeSide;
  tradeHoldingId?: string;
  holdings: HoldingRecord[];
  usdTryRate: string;
  presetHolding: HoldingRecord | null;
  besContracts: readonly BesContract[];
  besActions?: BesContractsActions;
  portfolios: readonly CustomPortfolio[];
  defaultPortfolioId: string;
  onCloseTrade: () => void;
  onSubmitTrade: (input: PortfolioTradeSubmitInput) => void;
  detailHolding: HoldingRecord | null;
  totalPortfolioTry: string;
  holdingDaily: HoldingDailyPerformance | null;
  dailyByHoldingId: ReadonlyMap<string, HoldingDailyPerformance>;
  onCloseDetail: () => void;
  onAddTrade: (side: TradeSide) => void;
  onEditHolding?: () => void;
  onOpenCorporateAction?: () => void;
  onDeleteHolding?: () => void;
  onUpdateTrade?: (tradeId: string, patch: PortfolioTradeEditPatch) => void;
  onDeleteTrade?: (tradeId: string) => void;
  onRefreshHistoricalFx?: () => void;
  refreshingHistoricalFx: boolean;
  onOpenChart?: (symbol: string) => void;
  onMovePortfolio?: (targetPortfolioId: string) => void;
  portfolioBreakdown?: readonly HoldingRecord[];
  isConsolidated: boolean;
  tradePortfolioNames?: Record<string, string>;
  onSelectBreakdownHolding: (id: string) => void;
  editingHolding: HoldingRecord | null;
  onCloseEdit: () => void;
  onSaveEdit: (patch: HoldingEditPatch) => void;
  corporateActionHolding?: HoldingRecord | null;
  onCloseCorporateAction?: () => void;
  onApplyCorporateAction?: (input: CorporateActionInput) => void;
}

export function PortfolioManagerOverlays(props: PortfolioManagerOverlaysProps) {
  return (
    <>
      {props.tradeOpen ? (
        <TradeEntrySheet
          holdings={props.holdings}
          usdTryRate={props.usdTryRate}
          presetHolding={props.presetHolding}
          initialSide={props.tradeSide}
          besContracts={props.besContracts}
          besActions={props.besActions}
          portfolios={props.portfolios}
          defaultPortfolioId={props.defaultPortfolioId}
          onClose={props.onCloseTrade}
          onSubmitTrade={props.onSubmitTrade}
        />
      ) : null}
      {props.detailHolding ? (
        <HoldingDetailSheet
          holding={props.detailHolding}
          usdTryRate={props.usdTryRate}
          totalPortfolioTry={props.totalPortfolioTry}
          holdingDaily={props.holdingDaily}
          dailyByHoldingId={props.dailyByHoldingId}
          onClose={props.onCloseDetail}
          onAddTrade={props.onAddTrade}
          onEditHolding={props.onEditHolding}
          onCorporateAction={props.onOpenCorporateAction}
          onDeleteHolding={props.onDeleteHolding}
          onUpdateTrade={props.onUpdateTrade}
          onDeleteTrade={props.onDeleteTrade}
          onRefreshHistoricalFx={props.onRefreshHistoricalFx}
          refreshingHistoricalFx={props.refreshingHistoricalFx}
          onOpenChart={props.onOpenChart}
          portfolios={props.portfolios}
          onMovePortfolio={props.onMovePortfolio}
          portfolioBreakdown={props.portfolioBreakdown}
          isConsolidated={props.isConsolidated}
          tradePortfolioNames={props.tradePortfolioNames}
          onSelectBreakdownHolding={props.onSelectBreakdownHolding}
        />
      ) : null}
      {props.editingHolding ? (
        <HoldingEditSheet
          holding={props.editingHolding}
          usdTryRate={props.usdTryRate}
          onClose={props.onCloseEdit}
          onSave={props.onSaveEdit}
        />
      ) : null}
      {props.corporateActionHolding && props.onCloseCorporateAction && props.onApplyCorporateAction ? (
        <CorporateActionSheet
          holding={props.corporateActionHolding}
          usdTryRate={props.usdTryRate}
          onClose={props.onCloseCorporateAction}
          onApply={props.onApplyCorporateAction}
        />
      ) : null}
    </>
  );
}
