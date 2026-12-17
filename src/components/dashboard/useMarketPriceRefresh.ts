"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type SetStateAction } from "react";
import {
  formatMarketBadge,
  installVisibleMarketRefresh,
  MARKET_RESUME_COOLDOWN_MS,
} from "./clientLiveMarketSync";
import { mergePricedHolding, syncMarketPricesFromApi, type MarketSyncInfo } from "./marketPriceSync";
import type { StoredAppState } from "./portfolioStoreDefaults";
import type { HoldingRecord } from "./recordTypes";

const MAX_PENDING_DRAIN_PASSES = 6;

interface UseMarketPriceRefreshParams {
  hydrated: boolean;
  latestStateRef: MutableRefObject<StoredAppState>;
  setStateAtomic: (updater: SetStateAction<StoredAppState>) => void;
}

function recordConfirmedFloors(
  floors: Map<string, number>,
  holdings: ReadonlyArray<HoldingRecord>,
): void {
  const activeIds = new Set<string>();
  for (const holding of holdings) {
    activeIds.add(holding.id);
    if (!holding.priceAsOf) continue;
    const ms = Date.parse(holding.priceAsOf);
    if (Number.isNaN(ms)) continue;
    const prev = floors.get(holding.id);
    if (prev === undefined || ms > prev) {
      floors.set(holding.id, ms);
    }
  }
  for (const id of floors.keys()) {
    if (!activeIds.has(id)) {
      floors.delete(id);
    }
  }
}

/**
 * Tek ucuslu (single-flight) piyasa fiyat yenileme kilidi, sonlu grup kuyrugu ve onayli tarih tabani.
 * Kilit aktifken gelen yeni varlik/islem yenileme ihtiyaclari kaybolmaz, guncel kayitlarla birlestirilir.
 */
export function useMarketPriceRefresh({
  hydrated,
  latestStateRef,
  setStateAtomic,
}: UseMarketPriceRefreshParams) {
  const [pricesReady, setPricesReady] = useState(false);
  const [marketSyncInfo, setMarketSyncInfo] = useState<MarketSyncInfo>({
    lastUpdatedAt: null,
    updatedCount: 0,
    loading: false,
    statusMessage: null,
  });

  const mountedRef = useRef(true);
  const initialSyncTriggeredRef = useRef(false);
  const refreshLockRef = useRef(false);
  const pendingFullRefreshRef = useRef(false);
  const pendingTargetIdsRef = useRef<Set<string>>(new Set());
  const confirmedPriceFloorMsByIdRef = useRef<Map<string, number>>(new Map());
  const lastSuccessfulSyncAtRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const pendingIds = pendingTargetIdsRef.current;
    return () => {
      mountedRef.current = false;
      pendingFullRefreshRef.current = false;
      pendingIds.clear();
    };
  }, []);

  const hasPendingRefresh = useCallback(
    () => pendingFullRefreshRef.current || pendingTargetIdsRef.current.size > 0,
    [],
  );

  const enqueuePendingRefresh = useCallback((targetHoldings?: HoldingRecord[]) => {
    if (!targetHoldings) {
      pendingFullRefreshRef.current = true;
      return;
    }
    for (const holding of targetHoldings) {
      if (holding.id) {
        pendingTargetIdsRef.current.add(holding.id);
      }
    }
  }, []);

  const resolveNextTargets = useCallback((): HoldingRecord[] | null => {
    if (pendingFullRefreshRef.current) {
      pendingFullRefreshRef.current = false;
      pendingTargetIdsRef.current.clear();
      return latestStateRef.current.holdings;
    }
    if (pendingTargetIdsRef.current.size === 0) {
      return null;
    }
    const wantedIds = new Set(pendingTargetIdsRef.current);
    pendingTargetIdsRef.current.clear();
    const matched = latestStateRef.current.holdings.filter((holding) => wantedIds.has(holding.id));
    return matched.length > 0 ? matched : null;
  }, [latestStateRef]);

  const refreshMarketPrices = useCallback(
    async (targetHoldings?: HoldingRecord[]) => {
      if (!mountedRef.current) return;
      recordConfirmedFloors(confirmedPriceFloorMsByIdRef.current, latestStateRef.current.holdings);

      if (refreshLockRef.current) {
        enqueuePendingRefresh(targetHoldings);
        return;
      }
      refreshLockRef.current = true;
      setMarketSyncInfo((prev) => ({ ...prev, loading: true }));

      let needsContinuation = false;
      let isCurrentPassFull = targetHoldings === undefined;
      let currentBatchIds = new Set<string>(
        (targetHoldings ?? latestStateRef.current.holdings).map((h) => h.id),
      );

      try {
        let nextTargets: HoldingRecord[] | null = targetHoldings ?? latestStateRef.current.holdings;
        let pass = 0;

        while (nextTargets !== null && pass < MAX_PENDING_DRAIN_PASSES) {
          pass += 1;
          currentBatchIds = new Set(nextTargets.map((h) => h.id));
          recordConfirmedFloors(confirmedPriceFloorMsByIdRef.current, latestStateRef.current.holdings);

          const result = await syncMarketPricesFromApi(
            nextTargets,
            latestStateRef.current.usdTryRate,
          );
          if (!mountedRef.current) return;

          recordConfirmedFloors(confirmedPriceFloorMsByIdRef.current, latestStateRef.current.holdings);
          const floorsSnapshot = new Map(confirmedPriceFloorMsByIdRef.current);

          const acceptedIds = new Set<string>();
          for (const holding of latestStateRef.current.holdings) {
            const context = result.valuationContextById.get(holding.id);
            const priced = result.updatedHoldingsById.get(holding.id);
            if (!context || !priced) continue;
            const merged = mergePricedHolding(holding, priced, context, {
              minPriceAsOfMs: floorsSnapshot.get(holding.id),
            });
            if (merged !== holding) {
              acceptedIds.add(holding.id);
              if (merged.priceAsOf) {
                const ms = Date.parse(merged.priceAsOf);
                if (!Number.isNaN(ms)) {
                  const prevFloor = confirmedPriceFloorMsByIdRef.current.get(holding.id);
                  if (prevFloor === undefined || ms > prevFloor) {
                    confirmedPriceFloorMsByIdRef.current.set(holding.id, ms);
                  }
                }
              }
            }
          }

          setStateAtomic((prev) => ({
            ...prev,
            usdTryRate: result.usdTryRate ?? prev.usdTryRate,
            holdings: prev.holdings.map((holding) => {
              const context = result.valuationContextById.get(holding.id);
              if (!context) return holding;
              const priced = result.updatedHoldingsById.get(holding.id);
              if (!priced) return holding;
              return mergePricedHolding(holding, priced, context, {
                minPriceAsOfMs: floorsSnapshot.get(holding.id),
              });
            }),
          }));

          setMarketSyncInfo({
            lastUpdatedAt: result.updatedAt,
            updatedCount: result.updatedCount,
            loading: false,
            statusMessage: result.statusMessage,
            eurTryRate: result.eurTryRate,
          });
          if (!result.statusMessage.startsWith("Çevrimdışı")) {
            lastSuccessfulSyncAtRef.current = Date.now();
          }

          if (!pendingFullRefreshRef.current && pendingTargetIdsRef.current.size > 0) {
            for (const acceptedId of acceptedIds) {
              pendingTargetIdsRef.current.delete(acceptedId);
            }
          }

          if (pass < MAX_PENDING_DRAIN_PASSES) {
            isCurrentPassFull = pendingFullRefreshRef.current;
            nextTargets = resolveNextTargets();
            if (nextTargets !== null) {
              setMarketSyncInfo((prev) => ({ ...prev, loading: true }));
            }
          } else {
            needsContinuation = hasPendingRefresh();
            nextTargets = null;
          }
        }
      } catch {
        if (isCurrentPassFull) {
          pendingFullRefreshRef.current = false;
        }
        for (const failedId of currentBatchIds) {
          pendingTargetIdsRef.current.delete(failedId);
        }
        needsContinuation = hasPendingRefresh();
        if (mountedRef.current) {
          setMarketSyncInfo((prev) => ({
            ...prev,
            loading: false,
            statusMessage: formatMarketBadge("offline", new Date()),
          }));
        }
      } finally {
        refreshLockRef.current = false;
        if (mountedRef.current) {
          setPricesReady(true);
          if (needsContinuation && hasPendingRefresh()) {
            void Promise.resolve().then(() => {
              if (!mountedRef.current || refreshLockRef.current || !hasPendingRefresh()) return;
              const queued = resolveNextTargets();
              if (queued !== null) {
                void refreshMarketPrices(queued);
              }
            });
          }
        }
      }
    },
    [enqueuePendingRefresh, hasPendingRefresh, latestStateRef, resolveNextTargets, setStateAtomic],
  );

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    if (!initialSyncTriggeredRef.current) {
      initialSyncTriggeredRef.current = true;
      void refreshMarketPrices();
    }
    return installVisibleMarketRefresh(() => {
      void refreshMarketPrices();
    }, {
      cooldownMs: MARKET_RESUME_COOLDOWN_MS,
      getLastSuccessAtMs: () => lastSuccessfulSyncAtRef.current,
    });
  }, [hydrated, refreshMarketPrices]);

  return {
    pricesReady,
    marketSyncInfo,
    refreshMarketPrices,
  };
}
