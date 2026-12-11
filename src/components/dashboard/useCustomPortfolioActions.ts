"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  clearPortfolioHoldings,
  createCustomPortfolio,
  deleteCustomPortfolio,
  moveHoldingToPortfolio,
  renameCustomPortfolio,
  sanitizeCustomPortfolios,
  type CustomPortfolio,
  type PortfolioType,
} from "@/core/finance";
import {
  engageDriveWriteBrake,
  PORTFOLIO_DELETE_UNDO_WINDOW_MS,
} from "@/components/backup/driveAutoSyncState";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { savePreRestoreEmergencySnapshot } from "./portfolioStoreStorage";
import { cloneRecord } from "./recordList";
import { holdingTombstoneEntries, markDeletedRecords } from "./recordTombstones";
import type { HoldingRecord, QuickEntryRecord, UndoEntry } from "./recordTypes";

function createPortfolioId(): string {
  const stamp = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 10000).toString(36);
  return `pf-${stamp}-${rand}`;
}

function stampMovedHoldings(
  previous: readonly HoldingRecord[],
  next: readonly HoldingRecord[],
  updatedAt: string,
): HoldingRecord[] {
  const prevById = new Map(previous.map((item) => [item.id, item.portfolioId]));
  return next.map((item) =>
    prevById.get(item.id) !== item.portfolioId ? { ...item, updatedAt } : item,
  );
}

function purgeRemovedHoldings(
  prev: StoredAppState,
  removedHoldings: readonly HoldingRecord[],
  deletedAtIso: string,
): {
  quickEntries: QuickEntryRecord[] | undefined;
  deletedRecords: Record<string, string> | undefined;
} {
  if (removedHoldings.length === 0) {
    return { quickEntries: prev.quickEntries, deletedRecords: prev.deletedRecords };
  }
  const removedIds = new Set(removedHoldings.map((item) => item.id));
  const currentQuick = prev.quickEntries ?? [];
  const removedQuickByHolding = new Map<string, QuickEntryRecord>();
  const keptQuick: QuickEntryRecord[] = [];
  for (const entry of currentQuick) {
    if (removedIds.has(entry.holdingId)) {
      removedQuickByHolding.set(entry.holdingId, entry);
    } else {
      keptQuick.push(entry);
    }
  }
  const tombstones = removedHoldings.flatMap((holding) =>
    holdingTombstoneEntries(holding, removedQuickByHolding.get(holding.id) ?? null),
  );
  return {
    quickEntries: prev.quickEntries ? keptQuick : undefined,
    deletedRecords: markDeletedRecords(prev.deletedRecords, tombstones, deletedAtIso),
  };
}

export function useCustomPortfolioActions(
  stateRef: MutableRefObject<StoredAppState>,
  setState: Dispatch<SetStateAction<StoredAppState>>,
  renderedPortfolios?: readonly CustomPortfolio[],
  onRegisterUndo?: (undo: UndoEntry) => void,
) {
  const portfolios = sanitizeCustomPortfolios(renderedPortfolios ?? stateRef.current.portfolios);

  const createPortfolio = useCallback(
    (name: string, portfolioType?: PortfolioType): CustomPortfolio => {
      const id = createPortfolioId();
      const nowIso = new Date().toISOString();
      const apply = (prev: StoredAppState) => {
        const res = createCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          name,
          id,
          nowIso,
          nowIso,
          portfolioType,
        );
        return { state: { ...prev, portfolios: res.portfolios }, created: res.created };
      };
      const preview = apply(stateRef.current);
      stateRef.current = preview.state;
      setState((prev) => {
        try {
          return apply(prev).state;
        } catch {
          return prev;
        }
      });
      return preview.created;
    },
    [setState, stateRef],
  );

  const renamePortfolio = useCallback(
    (portfolioId: string, nextName: string) => {
      const updatedAt = new Date().toISOString();
      const apply = (prev: StoredAppState): StoredAppState => ({
        ...prev,
        portfolios: renameCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          portfolioId,
          nextName,
          updatedAt,
        ),
      });
      stateRef.current = apply(stateRef.current);
      setState((prev) => {
        try {
          return apply(prev);
        } catch {
          return prev;
        }
      });
    },
    [setState, stateRef],
  );

  const deletePortfolio = useCallback(
    (
      portfolioId: string,
      targetPortfolioId?: string,
      options?: { deleteHoldings?: boolean },
    ): { movedCount: number; removedCount: number } => {
      const updatedAt = new Date().toISOString();
      const mode = options?.deleteHoldings ? "delete_holdings" : "move";
      const apply = (prev: StoredAppState) => {
        const res = deleteCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          prev.holdings,
          portfolioId,
          targetPortfolioId,
          { mode },
        );
        const purged = purgeRemovedHoldings(prev, res.removedHoldings, updatedAt);
        return {
          state: {
            ...prev,
            ...(res.removedCount > 0 ? { isDemoData: false } : {}),
            portfolios: res.portfolios,
            holdings: stampMovedHoldings(prev.holdings, res.holdings, updatedAt),
            ...(purged.quickEntries !== undefined ? { quickEntries: purged.quickEntries } : {}),
            deletedRecords: purged.deletedRecords,
          },
          movedCount: res.movedCount,
          removedCount: res.removedCount,
        };
      };
      const beforeState = stateRef.current;
      const targetPortfolio = sanitizeCustomPortfolios(beforeState.portfolios).find(
        (p) => p.id === portfolioId,
      );
      const preview = apply(beforeState);
      if (mode === "delete_holdings" || preview.removedCount > 0) {
        savePreRestoreEmergencySnapshot(beforeState);
        engageDriveWriteBrake(PORTFOLIO_DELETE_UNDO_WINDOW_MS);
        onRegisterUndo?.({
          kind: "portfolioAction",
          actionType: "delete",
          portfolioName: targetPortfolio?.name ?? "Portföy",
          removedCount: preview.removedCount,
          previousPortfolios: cloneRecord(sanitizeCustomPortfolios(beforeState.portfolios)),
          previousHoldings: cloneRecord(beforeState.holdings),
          previousQuickEntries: beforeState.quickEntries ? cloneRecord(beforeState.quickEntries) : undefined,
          previousDeletedRecords: beforeState.deletedRecords ? { ...beforeState.deletedRecords } : undefined,
          expiresInMs: PORTFOLIO_DELETE_UNDO_WINDOW_MS,
        });
      }
      stateRef.current = preview.state;
      setState((prev) => {
        try {
          return apply(prev).state;
        } catch {
          return prev;
        }
      });
      return { movedCount: preview.movedCount, removedCount: preview.removedCount };
    },
    [onRegisterUndo, setState, stateRef],
  );

  const clearPortfolio = useCallback(
    (portfolioId: string): { removedCount: number } => {
      const deletedAtIso = new Date().toISOString();
      const apply = (prev: StoredAppState) => {
        const res = clearPortfolioHoldings(
          sanitizeCustomPortfolios(prev.portfolios),
          prev.holdings,
          portfolioId,
        );
        if (res.removedCount === 0) {
          return { state: prev, removedCount: 0 };
        }
        const purged = purgeRemovedHoldings(prev, res.removedHoldings, deletedAtIso);
        return {
          state: {
            ...prev,
            isDemoData: false,
            holdings: res.holdings,
            ...(purged.quickEntries !== undefined ? { quickEntries: purged.quickEntries } : {}),
            deletedRecords: purged.deletedRecords,
          },
          removedCount: res.removedCount,
        };
      };
      const beforeState = stateRef.current;
      const targetPortfolio = sanitizeCustomPortfolios(beforeState.portfolios).find(
        (p) => p.id === portfolioId,
      );
      const preview = apply(beforeState);
      if (preview.removedCount === 0) {
        return { removedCount: 0 };
      }
      savePreRestoreEmergencySnapshot(beforeState);
      engageDriveWriteBrake(PORTFOLIO_DELETE_UNDO_WINDOW_MS);
      onRegisterUndo?.({
        kind: "portfolioAction",
        actionType: "clear",
        portfolioName: targetPortfolio?.name ?? "Portföy",
        removedCount: preview.removedCount,
        previousPortfolios: cloneRecord(sanitizeCustomPortfolios(beforeState.portfolios)),
        previousHoldings: cloneRecord(beforeState.holdings),
        previousQuickEntries: beforeState.quickEntries ? cloneRecord(beforeState.quickEntries) : undefined,
        previousDeletedRecords: beforeState.deletedRecords ? { ...beforeState.deletedRecords } : undefined,
        expiresInMs: PORTFOLIO_DELETE_UNDO_WINDOW_MS,
      });
      stateRef.current = preview.state;
      setState((prev) => {
        try {
          return apply(prev).state;
        } catch {
          return prev;
        }
      });
      return { removedCount: preview.removedCount };
    },
    [onRegisterUndo, setState, stateRef],
  );

  const moveHoldingPortfolio = useCallback(
    (holdingId: string, targetPortfolioId: string) => {
      const updatedAt = new Date().toISOString();
      const apply = (prev: StoredAppState): StoredAppState => {
        const moved = moveHoldingToPortfolio(
          prev.holdings,
          sanitizeCustomPortfolios(prev.portfolios),
          holdingId,
          targetPortfolioId,
        );
        return {
          ...prev,
          holdings: stampMovedHoldings(prev.holdings, moved, updatedAt),
        };
      };
      stateRef.current = apply(stateRef.current);
      setState((prev) => {
        try {
          return apply(prev);
        } catch {
          return prev;
        }
      });
    },
    [setState, stateRef],
  );

  return {
    portfolios,
    createPortfolio,
    renamePortfolio,
    deletePortfolio,
    clearPortfolio,
    moveHoldingPortfolio,
  };
}
