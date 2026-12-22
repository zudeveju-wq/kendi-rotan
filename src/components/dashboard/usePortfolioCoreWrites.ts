"use client";

import { useCallback, type MutableRefObject, type SetStateAction } from "react";
import {
  createAssetHolding,
  mergeNetWorthSnapshot,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type AssetHoldingInput,
  type CashflowEntryInput,
  type NetWorthSnapshot,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { getExternalAdoptionSeq } from "./externalAdoptionSignal";
import { commitBulkAssetsToState, type BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { StoredAppState } from "./portfolioStoreDefaults";
import type { PersistStateResult } from "./portfolioStoreStorage";
import type { HoldingRecord } from "./recordTypes";
import {
  applyLinkedCashflowCommitToState,
  buildNewCashflowEntry,
  prepareLinkedCashflowAndTemplate,
} from "./recurringCashflowCommit";

export interface UsePortfolioCoreWritesDeps {
  latestStateRef: MutableRefObject<StoredAppState>;
  setUserState: (updater: SetStateAction<StoredAppState>) => void;
  persistSynchronously: (
    nextState: StoredAppState,
    allowEmptyOverwrite?: boolean,
    allowCorruptOverwrite?: boolean,
  ) => PersistStateResult;
  syncRefs: (next: StoredAppState) => void;
  refreshMarketPrices: (holdings?: HoldingRecord[]) => Promise<void> | void;
}

export function usePortfolioCoreWrites({
  latestStateRef,
  setUserState,
  persistSynchronously,
  syncRefs,
  refreshMarketPrices,
}: UsePortfolioCoreWritesDeps) {
  const addBulkAssets = useCallback((items: readonly BulkHoldingCommitInput[]) => {
    if (items.length === 0 || isVersionWriteBlocked()) {
      return null;
    }
    const startAdoptionSeq = getExternalAdoptionSeq();
    const base = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
    const idFactory = (prefix: string, idx: number) => `${prefix}-${base}-${idx}`;
    const preview = commitBulkAssetsToState(latestStateRef.current, items, idFactory);
    latestStateRef.current = preview.state;
    setUserState((prev) => commitBulkAssetsToState(prev, items, idFactory).state);
    if (getExternalAdoptionSeq() !== startAdoptionSeq) {
      return null;
    }
    const affectedOpen = [...preview.createdHoldings, ...preview.updatedHoldings].filter(
      (h) => toDecimal(h.quantity).gt(0),
    );
    if (affectedOpen.length > 0) {
      void refreshMarketPrices(affectedOpen);
    }
    return preview;
  }, [latestStateRef, refreshMarketPrices, setUserState]);

  const addHolding = useCallback((input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => {
    if (isVersionWriteBlocked()) return;
    const id = `h-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
    const validated = createAssetHolding({ ...input, id });
    const updatedAt = new Date().toISOString();
    const apply = (prev: StoredAppState) => {
      const safe = sanitizeCustomPortfolios(prev.portfolios);
      const portfolioId = input.portfolioId && safe.some((p) => p.id === input.portfolioId)
        ? input.portfolioId
        : resolveFallbackPortfolioId(safe);
      const nextRecord: HoldingRecord = {
        id: validated.id,
        symbol: validated.symbol,
        name: validated.name,
        assetClass: validated.assetClass,
        subType: validated.subType,
        currency: validated.currency,
        quantity: validated.quantity,
        marketValueTry: validated.marketValueTry,
        costTry: validated.costTry,
        portfolioId,
        updatedAt,
      };
      return { state: { ...prev, holdings: [...prev.holdings, nextRecord] }, nextRecord };
    };
    const preview = apply(latestStateRef.current);
    latestStateRef.current = preview.state;
    setUserState((prev) => apply(prev).state);
    void refreshMarketPrices([preview.nextRecord]);
  }, [latestStateRef, refreshMarketPrices, setUserState]);

  const addCashflow = useCallback((input: Omit<CashflowEntryInput, "id">) => {
    if (isVersionWriteBlocked()) return;
    const nextEntry = buildNewCashflowEntry(input);
    latestStateRef.current = {
      ...latestStateRef.current,
      cashflows: [...latestStateRef.current.cashflows, nextEntry],
    };
    setUserState((prev) => ({ ...prev, cashflows: [...prev.cashflows, nextEntry] }));
  }, [latestStateRef, setUserState]);

  const addCashflowWithRecurringTemplate = useCallback(
    (cfInput: Omit<CashflowEntryInput, "id">, tplInput: Omit<RecurringCashflowTemplateInput, "id">) => {
      const prepared = prepareLinkedCashflowAndTemplate(cfInput, tplInput);
      const prevSnapshot = latestStateRef.current;
      const persisted = persistSynchronously(applyLinkedCashflowCommitToState(prevSnapshot, prepared), false);
      if (!persisted.written) {
        if (!persisted.blockedEmptyOverwrite && !persisted.blockedUnadoptedOverwrite) {
          syncRefs(prevSnapshot);
        }
        throw new Error("Kayıt cihaz depolamasına yazılamadı. Depolama alanı dolu veya kapalı olabilir.");
      }
      setUserState((prev) => applyLinkedCashflowCommitToState(prev, prepared));
      return prepared;
    },
    [latestStateRef, persistSynchronously, setUserState, syncRefs],
  );

  const addNetWorthSnapshot = useCallback((snapshot: NetWorthSnapshot): { skipped: boolean } => {
    if (isVersionWriteBlocked()) return { skipped: true };
    const preview = mergeNetWorthSnapshot(latestStateRef.current.netWorthSnapshots, snapshot);
    if (preview.skipped) return { skipped: true };
    latestStateRef.current = { ...latestStateRef.current, netWorthSnapshots: preview.snapshots };
    setUserState((prev) => {
      const merged = mergeNetWorthSnapshot(prev.netWorthSnapshots, snapshot);
      return merged.skipped ? prev : { ...prev, netWorthSnapshots: merged.snapshots };
    });
    return { skipped: false };
  }, [latestStateRef, setUserState]);

  return {
    addBulkAssets,
    addHolding,
    addCashflow,
    addCashflowWithRecurringTemplate,
    addNetWorthSnapshot,
  };
}
