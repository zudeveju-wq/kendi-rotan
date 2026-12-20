"use client";

import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { clearDriveWriteBrake } from "@/components/backup/driveAutoSyncState";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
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

export function useRecordActions(
  stateRef: MutableRefObject<StoredAppState>,
  setState: Dispatch<SetStateAction<StoredAppState>>,
) {
  const [lastUndo, setLastUndo] = useState<UndoEntry | null>(null);
  const lastUndoRef = useRef<UndoEntry | null>(null);
  const idSeqRef = useRef(0);

  const createLocalId = useCallback((prefix: string): string => {
    idSeqRef.current += 1;
    const time = Date.now().toString(36);
    const rand = Math.floor(Math.random() * 1000).toString(36);
    return `${prefix}-${time}-${idSeqRef.current.toString(36)}-${rand}`;
  }, []);

  const applyAtomic = useCallback(
    (transform: (prev: StoredAppState) => StoredAppState) => {
      const next = transform(stateRef.current);
      stateRef.current = next;
      setState((prev) => {
        try {
          return transform(prev);
        } catch {
          return prev;
        }
      });
    },
    [setState, stateRef],
  );

  const applyAtomicDelete = useCallback(
    (transform: (prev: StoredAppState) => { state: StoredAppState; undo: UndoEntry | null }) => {
      const preview = transform(stateRef.current);
      if (!preview.undo) {
        return;
      }
      stateRef.current = preview.state;
      setState((prev) => transform(prev).state);
      lastUndoRef.current = preview.undo;
      setLastUndo(preview.undo);
    },
    [setState, stateRef],
  );

  const updateHolding = useCallback(
    (id: string, patch: HoldingEditPatch) => {
      applyAtomic((prev) => applyHoldingUpdate(prev, id, patch));
    },
    [applyAtomic],
  );

  const updateCashflow = useCallback(
    (id: string, patch: CashflowEditPatch) => {
      applyAtomic((prev) => applyCashflowUpdate(prev, id, patch));
    },
    [applyAtomic],
  );

  const updateNetWorthSnapshot = useCallback(
    (fingerprint: string, patch: SnapshotEditPatch) => {
      applyAtomic((prev) => applySnapshotUpdate(prev, fingerprint, patch));
    },
    [applyAtomic],
  );

  const updateQuickEntry = useCallback(
    (id: string, patch: QuickEntryEditPatch) => {
      applyAtomic((prev) => applyQuickEntryUpdate(prev, id, patch));
    },
    [applyAtomic],
  );

  const addQuickEntry = useCallback(
    (
      kind: QuickEntryRecord["kind"],
      amount: string,
      tradeDate = DEFAULT_TRADE_DATE,
      portfolioId?: string,
    ) => {
      const quickId = createLocalId("qe");
      const holdingId = createLocalId("h");
      applyAtomic((prev) => ({
        ...appendQuickEntry(prev, {
          quickId,
          holdingId,
          kind,
          amount,
          tradeDate,
          fxAtTradeDate: prev.usdTryRate,
          portfolioId,
        }),
        isDemoData: false,
      }));
    },
    [applyAtomic, createLocalId],
  );

  const deleteHolding = useCallback(
    (id: string) => applyAtomicDelete((prev) => deleteHoldingRecord(prev, id)),
    [applyAtomicDelete],
  );
  const deleteCashflow = useCallback(
    (id: string) => applyAtomicDelete((prev) => deleteCashflowRecord(prev, id)),
    [applyAtomicDelete],
  );
  const deleteNetWorthSnapshot = useCallback(
    (fingerprint: string) => applyAtomicDelete((prev) => deleteSnapshotRecord(prev, fingerprint)),
    [applyAtomicDelete],
  );
  const deleteQuickEntry = useCallback(
    (id: string) => applyAtomicDelete((prev) => deleteQuickEntryRecord(prev, id)),
    [applyAtomicDelete],
  );

  const registerUndo = useCallback((undo: UndoEntry) => {
    lastUndoRef.current = undo;
    setLastUndo(undo);
  }, []);

  const undoLastDelete = useCallback(() => {
    if (isVersionWriteBlocked()) return;
    const undo = lastUndoRef.current;
    if (!undo) {
      return;
    }
    lastUndoRef.current = null;
    setLastUndo(null);
    if (undo.kind === "portfolioAction") {
      clearDriveWriteBrake();
    }
    applyAtomic((prev) => restoreUndo(prev, undo));
  }, [applyAtomic]);

  const dismissUndo = useCallback(() => {
    lastUndoRef.current = null;
    setLastUndo(null);
  }, []);

  return {
    lastUndo,
    registerUndo,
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
