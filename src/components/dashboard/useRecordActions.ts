"use client";

import { useCallback, useState, type Dispatch, type SetStateAction } from "react";
import type { StoredAppState } from "./portfolioStoreDefaults";
import {
  appendQuickEntry,
  applyCashflowUpdate,
  applyHoldingUpdate,
  applyQuickEntryUpdate,
  applySnapshotUpdate,
  deleteCashflowRecord,
  deleteHoldingRecord,
  deleteQuickEntryRecord,
  deleteSnapshotRecord,
  restoreUndo,
} from "./recordCrud";
import type {
  CashflowEditPatch,
  HoldingEditPatch,
  QuickEntryEditPatch,
  QuickEntryRecord,
  SnapshotEditPatch,
  UndoEntry,
} from "./recordTypes";

const DEFAULT_TRADE_DATE = "2026-12-04";

function createLocalId(prefix: string): string {
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 1000).toString(36);
  return `${prefix}-${time}-${rand}`;
}

export function useRecordActions(
  state: StoredAppState,
  setState: Dispatch<SetStateAction<StoredAppState>>,
) {
  const [lastUndo, setLastUndo] = useState<UndoEntry | null>(null);

  const updateHolding = useCallback(
    (id: string, patch: HoldingEditPatch) => {
      setState(applyHoldingUpdate(state, id, patch));
    },
    [setState, state],
  );

  const updateCashflow = useCallback(
    (id: string, patch: CashflowEditPatch) => {
      setState(applyCashflowUpdate(state, id, patch));
    },
    [setState, state],
  );

  const updateNetWorthSnapshot = useCallback(
    (fingerprint: string, patch: SnapshotEditPatch) => {
      setState(applySnapshotUpdate(state, fingerprint, patch));
    },
    [setState, state],
  );

  const updateQuickEntry = useCallback(
    (id: string, patch: QuickEntryEditPatch) => {
      setState(applyQuickEntryUpdate(state, id, patch));
    },
    [setState, state],
  );

  const addQuickEntry = useCallback(
    (
      kind: QuickEntryRecord["kind"],
      amount: string,
      tradeDate = DEFAULT_TRADE_DATE,
      portfolioId?: string,
    ) => {
      setState((prev) => ({
        ...appendQuickEntry(prev, {
          quickId: createLocalId("qe"),
          holdingId: createLocalId("h"),
          kind,
          amount,
          tradeDate,
          fxAtTradeDate: prev.usdTryRate,
          portfolioId,
        }),
        isDemoData: false,
      }));
    },
    [setState],
  );

  const commitDelete = useCallback(
    (result: { state: StoredAppState; undo: UndoEntry | null }) => {
      setState(result.state);
      if (result.undo) {
        setLastUndo(result.undo);
      }
    },
    [setState],
  );

  const deleteHolding = useCallback(
    (id: string) => commitDelete(deleteHoldingRecord(state, id)),
    [commitDelete, state],
  );
  const deleteCashflow = useCallback(
    (id: string) => commitDelete(deleteCashflowRecord(state, id)),
    [commitDelete, state],
  );
  const deleteNetWorthSnapshot = useCallback(
    (fingerprint: string) => commitDelete(deleteSnapshotRecord(state, fingerprint)),
    [commitDelete, state],
  );
  const deleteQuickEntry = useCallback(
    (id: string) => commitDelete(deleteQuickEntryRecord(state, id)),
    [commitDelete, state],
  );

  const undoLastDelete = useCallback(() => {
    if (!lastUndo) {
      return;
    }
    setState(restoreUndo(state, lastUndo));
    setLastUndo(null);
  }, [lastUndo, setState, state]);

  const dismissUndo = useCallback(() => {
    setLastUndo(null);
  }, []);

  return {
    lastUndo,
    addQuickEntry,
    updateHolding,
    updateCashflow,
    updateNetWorthSnapshot,
    updateQuickEntry,
    deleteHolding,
    deleteCashflow,
    deleteNetWorthSnapshot,
    deleteQuickEntry,
    undoLastDelete,
    dismissUndo,
  };
}
