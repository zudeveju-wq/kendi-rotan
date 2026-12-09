"use client";

import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { toDecimal } from "@/core/finance";
import { clearDemoState, markRealDataState } from "./demoDataMode";
import { fetchHistoricalUsdTryRates } from "./historicalFxClient";
import {
  applyHistoricalFxRatesToState,
  collectUniqueTradeDates,
  type HistoricalFxRefreshSummary,
} from "./historicalFxReprice";
import type { StoredAppState } from "./portfolioStoreDefaults";
import {
  applyPortfolioTrade,
  deleteTradeFromHolding,
  updateTradeInHolding,
} from "./recordTrade";
import type {
  HoldingRecord,
  PortfolioTradeEditPatch,
  PortfolioTradeSubmitInput,
} from "./recordTypes";

export function useTradeActions(
  stateRef: MutableRefObject<StoredAppState>,
  setUserState: Dispatch<SetStateAction<StoredAppState>>,
  refreshMarketPrices: (targetHoldings?: HoldingRecord[]) => Promise<void>,
) {
  const idSeqRef = useRef(0);

  const recordTrade = useCallback(
    (input: PortfolioTradeSubmitInput, options?: { clearDemoFirst?: boolean }) => {
      idSeqRef.current += 1;
      const stamp = `${Date.now().toString(36)}-${idSeqRef.current.toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
      const ids = { tradeId: `tr-${stamp}`, holdingId: `h-${stamp}` };
      const apply = (prev: StoredAppState) => {
        const baseState = options?.clearDemoFirst ? clearDemoState(prev) : markRealDataState(prev);
        const result = applyPortfolioTrade(baseState, input, ids);
        return { state: { ...result.state, isDemoData: false }, holding: result.holding };
      };
      const preview = apply(stateRef.current);
      stateRef.current = preview.state;
      setUserState((prev) => {
        try {
          return apply(prev).state;
        } catch {
          return prev;
        }
      });
      if (toDecimal(preview.holding.quantity).gt(0)) {
        void refreshMarketPrices([preview.holding]);
      }
      return preview.holding;
    },
    [refreshMarketPrices, setUserState, stateRef],
  );

  const updateTrade = useCallback(
    (holdingId: string, tradeId: string, patch: PortfolioTradeEditPatch) => {
      const preview = updateTradeInHolding(stateRef.current, holdingId, tradeId, patch);
      stateRef.current = preview.state;
      setUserState((prev) => {
        try {
          return updateTradeInHolding(prev, holdingId, tradeId, patch).state;
        } catch {
          return prev;
        }
      });
      if (toDecimal(preview.holding.quantity).gt(0)) {
        void refreshMarketPrices([preview.holding]);
      }
      return preview.holding;
    },
    [refreshMarketPrices, setUserState, stateRef],
  );

  const deleteTrade = useCallback(
    (holdingId: string, tradeId: string) => {
      const preview = deleteTradeFromHolding(stateRef.current, holdingId, tradeId);
      stateRef.current = preview.state;
      setUserState((prev) => {
        try {
          return deleteTradeFromHolding(prev, holdingId, tradeId).state;
        } catch {
          return prev;
        }
      });
      if (preview.holding && toDecimal(preview.holding.quantity).gt(0)) {
        void refreshMarketPrices([preview.holding]);
      }
    },
    [refreshMarketPrices, setUserState, stateRef],
  );

  const refreshHistoricalFx = useCallback(
    async (holdingId?: string): Promise<HistoricalFxRefreshSummary> => {
      const dates = collectUniqueTradeDates(stateRef.current.holdings, holdingId);
      if (dates.length === 0) {
        return {
          updatedTradeCount: 0,
          updatedHoldingCount: 0,
          unchangedTradeCount: 0,
          failedDateCount: 0,
          totalTradeCount: 0,
        };
      }
      const batch = await fetchHistoricalUsdTryRates(dates);
      const preview = applyHistoricalFxRatesToState(stateRef.current, batch.ratesByDate, {
        holdingId,
        failedDateCount: batch.failedDates.length,
      });
      if (preview.summary.updatedTradeCount > 0) {
        stateRef.current = preview.state;
        setUserState((prev) =>
          applyHistoricalFxRatesToState(prev, batch.ratesByDate, {
            holdingId,
            failedDateCount: batch.failedDates.length,
          }).state,
        );
      }
      return preview.summary;
    },
    [setUserState, stateRef],
  );

  return { recordTrade, updateTrade, deleteTrade, refreshHistoricalFx };
}
