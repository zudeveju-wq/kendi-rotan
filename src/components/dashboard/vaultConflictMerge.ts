import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  mergeNetWorthSnapshot,
  replayHoldingTrades,
  sanitizeCustomPortfolios,
  toDecimal,
  type BesContract,
  type BesPendingContribution,
  type BesPendingStatus,
  type CashflowEntryInput,
  type CustomPortfolio,
  type DividendRecordInput,
  type NetWorthSnapshot,
  type PortfolioTradeRecord,
  type RecurringCashflowTemplate,
} from "@/core/finance";
import {
  mergeCustomCashflowCategories,
} from "@/components/fire/customCashflowCategories";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { restoreStoredRecords, sanitizeQuickEntries, sanitizeSnapshots } from "./recordLifecycle";
import { isDeletedRecord, mergeDeletedRecords } from "./recordTombstones";
import { sanitizeBesContracts, sanitizeBesPendingContributions } from "./besContractSanitizers";
import { mergeTermDepositsDeterministically } from "./termDepositWrites";
import type { HoldingRecord, QuickEntryRecord } from "./recordTypes";

export type VaultMergeStrategy = "remote_adopted" | "merged";

export interface VaultMergeOutcome {
  state: StoredAppState;
  strategy: VaultMergeStrategy;
}

const DEMO_HOLDING_IDS = new Set(["h-1", "h-2", "h-3", "h-4"]);
const DEMO_CASHFLOW_IDS = new Set(["cf-1", "cf-2", "cf-3"]);

const BES_PENDING_STATUS_RANK: Record<BesPendingStatus, number> = {
  PENDING: 1,
  CANCELLED: 2,
  SETTLED: 3,
};

function compareIsoStrings(left?: string | null, right?: string | null): number {
  const a = typeof left === "string" ? left.trim() : "";
  const b = typeof right === "string" ? right.trim() : "";
  if (a === b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  return a > b ? 1 : -1;
}

function pickFresher<T>(
  localItem: T,
  remoteItem: T,
  getRecency: (item: T) => string | null | undefined,
): T {
  const cmp = compareIsoStrings(getRecency(localItem), getRecency(remoteItem));
  if (cmp < 0) return remoteItem;
  return localItem;
}

function pickFresherByUpdatedAt<T extends { updatedAt?: string }>(
  localItem: T,
  remoteItem: T,
  getFallbackRecency: (item: T) => string | null | undefined,
): T {
  const localUpdated = typeof localItem.updatedAt === "string" ? localItem.updatedAt.trim() : "";
  const remoteUpdated = typeof remoteItem.updatedAt === "string" ? remoteItem.updatedAt.trim() : "";
  if (localUpdated || remoteUpdated) {
    const cmp = compareIsoStrings(localUpdated, remoteUpdated);
    if (cmp !== 0) return cmp > 0 ? localItem : remoteItem;
  }
  return pickFresher(localItem, remoteItem, getFallbackRecency);
}

function latestIsoString(...values: Array<string | null | undefined>): string | undefined {
  let latest = "";
  for (const raw of values) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed && (!latest || trimmed > latest)) latest = trimmed;
  }
  return latest || undefined;
}

/**
 * Cihazda kullaniciya ait gercek kayit bulunup bulunmadigini belirler.
 * Yalnizca bos veya varsayilan demo kayitlari varsa false doner.
 */
export function hasPersonalVaultData(state: StoredAppState): boolean {
  if ((state.quickEntries?.length ?? 0) > 0) return true;
  if (state.netWorthSnapshots.length > 0) return true;
  if ((state.dividends?.length ?? 0) > 0) return true;
  if ((state.recurringTemplates?.length ?? 0) > 0) return true;
  if ((state.customCashflowCategories?.length ?? 0) > 0) return true;
  if ((state.besContracts?.length ?? 0) > 0) return true;
  if ((state.besPendingContributions?.length ?? 0) > 0) return true;
  if ((state.termDeposits?.length ?? 0) > 0) return true;
  if (state.besBasketTemplate) return true;
  if (Array.isArray(state.portfolios) && state.portfolios.length > 0) {
    const isOnlyDefault =
      state.portfolios.length === 1 &&
      state.portfolios[0]?.id === DEFAULT_PORTFOLIO_ID &&
      state.portfolios[0]?.name === DEFAULT_PORTFOLIO_NAME;
    if (!isOnlyDefault) return true;
  }
  if (!state.cashflows.every((item) => DEMO_CASHFLOW_IDS.has(item.id))) return true;
  if (state.holdings.length === 0) return false;
  return !state.holdings.every(
    (item) => DEMO_HOLDING_IDS.has(item.id) && !(Array.isArray(item.trades) && item.trades.length > 0),
  );
}

function mergeById<T extends { id: string }>(
  localItems: readonly T[],
  remoteItems: readonly T[],
  resolveSameId: (localItem: T, remoteItem: T) => T,
): T[] {
  const merged = new Map<string, T>();
  for (const item of remoteItems) {
    merged.set(item.id, item);
  }
  for (const item of localItems) {
    const existing = merged.get(item.id);
    merged.set(item.id, existing ? resolveSameId(item, existing) : item);
  }
  return Array.from(merged.values());
}

function mergeTradeLists(
  localTrades: readonly PortfolioTradeRecord[],
  remoteTrades: readonly PortfolioTradeRecord[],
  deletedRecords?: Record<string, string>,
): PortfolioTradeRecord[] {
  return mergeById(localTrades, remoteTrades, (localTrade, remoteTrade) =>
    pickFresherByUpdatedAt(localTrade, remoteTrade, (item) => item.tradeDate),
  ).filter((trade) => !isDeletedRecord(deletedRecords, "trade", trade.id));
}

function resolveMergedHoldingMarketValue(
  fresherValuation: HoldingRecord,
  openQuantity: string,
  openCostTry: string,
  isClosed: boolean,
): string {
  if (isClosed) {
    return "0.00";
  }
  try {
    const prevQty = toDecimal(fresherValuation.quantity);
    const prevVal = toDecimal(fresherValuation.marketValueTry);
    const nextQty = toDecimal(openQuantity);
    if (prevQty.gt(0) && prevVal.gt(0) && nextQty.gt(0)) {
      return prevVal.div(prevQty).mul(nextQty).toFixed(2);
    }
  } catch {
    // Gecersiz degerde maliyet tabanina dus
  }
  return toDecimal(openCostTry).toFixed(2);
}

function mergeHoldingPair(
  localH: HoldingRecord,
  remoteH: HoldingRecord,
  deletedRecords?: Record<string, string>,
): HoldingRecord | null {
  const localTrades = Array.isArray(localH.trades) ? localH.trades : [];
  const remoteTrades = Array.isArray(remoteH.trades) ? remoteH.trades : [];

  if (localTrades.length > 0 || remoteTrades.length > 0) {
    const combinedTrades = mergeTradeLists(localTrades, remoteTrades, deletedRecords);
    if (combinedTrades.length === 0) {
      return null;
    }
    try {
      const replay = replayHoldingTrades(localH.id, combinedTrades);
      const fresherPrice = pickFresher(localH, remoteH, (h) => h.priceAsOf ?? h.tradeDate);
      const primaryMeta = pickFresherByUpdatedAt(localH, remoteH, (h) => h.tradeDate ?? h.priceAsOf);
      const mergedUpdatedAt = latestIsoString(
        localH.updatedAt,
        remoteH.updatedAt,
        ...replay.trades.map((t) => t.updatedAt),
      );
      const marketValueTry = resolveMergedHoldingMarketValue(
        fresherPrice,
        replay.openQuantity,
        replay.openCostTry,
        replay.isClosed,
      );
      const besContractId = localH.besContractId?.trim() || remoteH.besContractId?.trim();
      const portfolioId =
        primaryMeta.portfolioId?.trim() || localH.portfolioId?.trim() || remoteH.portfolioId?.trim();
      return {
        ...primaryMeta,
        id: localH.id,
        quantity: replay.openQuantity,
        marketValueTry,
        costTry: replay.openCostTry,
        priceSource: fresherPrice.priceSource ?? primaryMeta.priceSource,
        priceAsOf: fresherPrice.priceAsOf ?? primaryMeta.priceAsOf ?? null,
        staleSince: fresherPrice.staleSince ?? null,
        lastError: fresherPrice.lastError ?? null,
        tradeDate: replay.lastTradeDate,
        unitPrice: replay.lastUnitPrice,
        fxAtTradeDate: replay.lastFxAtTradeDate,
        costUsdHistorical: replay.openCostUsdHistorical,
        averageCostTry: replay.averageCostTry,
        averageCostUsdHistorical: replay.averageCostUsdHistorical,
        realizedPnlTry: replay.totalRealizedPnlTry,
        realizedPnlUsd: replay.totalRealizedPnlUsd,
        trades: replay.trades,
        ...(localH.isBesStateContribution || remoteH.isBesStateContribution
          ? { isBesStateContribution: true }
          : {}),
        ...(besContractId ? { besContractId } : {}),
        ...(portfolioId ? { portfolioId } : {}),
        ...(mergedUpdatedAt ? { updatedAt: mergedUpdatedAt } : {}),
      };
    } catch {
      // Replay basarisiz olursa guncellik bazli secmeye dus
    }
  }

  return pickFresherByUpdatedAt(localH, remoteH, (h) => h.tradeDate ?? h.priceAsOf);
}

function mergeBesPendingPair(
  localItem: BesPendingContribution,
  remoteItem: BesPendingContribution,
): BesPendingContribution {
  const localRank = BES_PENDING_STATUS_RANK[localItem.status] ?? 0;
  const remoteRank = BES_PENDING_STATUS_RANK[remoteItem.status] ?? 0;
  if (localRank !== remoteRank) {
    return localRank > remoteRank ? localItem : remoteItem;
  }
  return pickFresher(
    localItem,
    remoteItem,
    (item) => item.settledDate ?? item.expectedSettlementDate ?? item.paymentDate,
  );
}

function mergeBesPendingContributions(
  localItems: readonly BesPendingContribution[],
  remoteItems: readonly BesPendingContribution[],
): BesPendingContribution[] {
  const byId = mergeById(localItems, remoteItems, mergeBesPendingPair);
  const byIdempotency = new Map<string, BesPendingContribution>();
  for (const item of byId) {
    const existing = byIdempotency.get(item.idempotencyKey);
    byIdempotency.set(item.idempotencyKey, existing ? mergeBesPendingPair(item, existing) : item);
  }
  return sanitizeBesPendingContributions(Array.from(byIdempotency.values()));
}

function latestRevisionMonth(template: RecurringCashflowTemplate): string {
  if (!Array.isArray(template.revisions) || template.revisions.length === 0) {
    return template.startMonth;
  }
  return template.revisions.reduce(
    (latest, rev) => (rev.effectiveFromMonth > latest ? rev.effectiveFromMonth : latest),
    template.startMonth,
  );
}

function mergeSnapshots(
  localSnapshots: readonly NetWorthSnapshot[],
  remoteSnapshots: readonly NetWorthSnapshot[],
): NetWorthSnapshot[] {
  let acc = [...remoteSnapshots];
  for (const snap of localSnapshots) {
    acc = mergeNetWorthSnapshot(acc, snap).snapshots;
  }
  return sanitizeSnapshots(acc);
}

/**
 * Iki adimli deterministik kasa birlestirme:
 * - Adim 1: Yerelde kullanici degisikligi/verisi yoksa dogrudan uzaktaki guncel kasa uygulanir.
 * - Adim 2: Her iki tarafta da degisiklik varsa tum kayit dizileri kimlik/guncellik bazinda
 *   kayipsiz birlestirilir ve decimal.js / sanitizer kurallarindan gecirilir.
 */
export function mergeVaultStatesDeterministically(
  localState: StoredAppState,
  remoteState: StoredAppState,
  options?: { isLocalDirty?: boolean },
): VaultMergeOutcome {
  const remoteVersion = remoteState.vaultVersion ?? 0;
  const localVersion = localState.vaultVersion ?? 0;
  const adoptRemoteDirectly =
    options?.isLocalDirty === false ||
    (localVersion === 0 && !hasPersonalVaultData(localState));

  if (adoptRemoteDirectly) {
    const normalizedRemote = restoreStoredRecords(localState, {
      ...remoteState,
      vaultVersion: remoteVersion,
      syncedVaultDeviceId: remoteState.syncedVaultDeviceId ?? localState.syncedVaultDeviceId,
    });
    return { state: normalizedRemote, strategy: "remote_adopted" };
  }

  const mergedDeleted = mergeDeletedRecords(localState.deletedRecords, remoteState.deletedRecords);
  const mergedPortfolios = sanitizeCustomPortfolios(
    mergeById<CustomPortfolio>(
      sanitizeCustomPortfolios(localState.portfolios),
      sanitizeCustomPortfolios(remoteState.portfolios),
      (localItem, remoteItem) => pickFresherByUpdatedAt(localItem, remoteItem, (item) => item.createdAt),
    ),
  );
  const holdingMap = new Map<string, HoldingRecord | null>();
  for (const item of remoteState.holdings) {
    if (!isDeletedRecord(mergedDeleted, "holding", item.id)) holdingMap.set(item.id, item);
  }
  for (const item of localState.holdings) {
    if (isDeletedRecord(mergedDeleted, "holding", item.id)) continue;
    const existing = holdingMap.get(item.id);
    holdingMap.set(item.id, existing ? mergeHoldingPair(item, existing, mergedDeleted) : item);
  }
  const mergedHoldings = Array.from(holdingMap.values()).filter((h): h is HoldingRecord => h !== null);
  const mergedCashflows = mergeById<CashflowEntryInput>(
    localState.cashflows,
    remoteState.cashflows,
    (localItem, remoteItem) => pickFresherByUpdatedAt(localItem, remoteItem, (item) => item.flowDate),
  ).filter((c) => !isDeletedRecord(mergedDeleted, "cashflow", c.id));
  const mergedCustomCategories = mergeCustomCashflowCategories(
    localState.customCashflowCategories ?? [],
    remoteState.customCashflowCategories ?? [],
  );
  const mergedTemplates = mergeById<RecurringCashflowTemplate>(
    localState.recurringTemplates ?? [],
    remoteState.recurringTemplates ?? [],
    (localItem, remoteItem) => pickFresher(localItem, remoteItem, latestRevisionMonth),
  );
  const mergedDividends = mergeById<DividendRecordInput>(
    localState.dividends ?? [],
    remoteState.dividends ?? [],
    (localItem, remoteItem) => pickFresher(localItem, remoteItem, (item) => item.payDate),
  );
  const mergedBesContracts = sanitizeBesContracts(
    mergeById<BesContract>(
      localState.besContracts ?? [],
      remoteState.besContracts ?? [],
      (localItem, remoteItem) => pickFresher(localItem, remoteItem, (item) => item.startDate),
    ),
  );
  const mergedBesPending = mergeBesPendingContributions(
    localState.besPendingContributions ?? [],
    remoteState.besPendingContributions ?? [],
  );
  const mergedSnapshots = mergeSnapshots(
    localState.netWorthSnapshots,
    remoteState.netWorthSnapshots,
  ).filter((s) => !isDeletedRecord(mergedDeleted, "snapshot", s.fingerprint));
  const mergedQuickEntries = sanitizeQuickEntries(
    mergeById<QuickEntryRecord>(
      localState.quickEntries ?? [],
      remoteState.quickEntries ?? [],
      (localItem, remoteItem) => pickFresherByUpdatedAt(localItem, remoteItem, (item) => item.tradeDate),
    ).filter(
      (q) =>
        !isDeletedRecord(mergedDeleted, "quickEntry", q.id) &&
        !isDeletedRecord(mergedDeleted, "holding", q.holdingId),
    ),
  );

  const candidate: StoredAppState = {
    ...remoteState,
    ...localState,
    version: 1,
    deviceId: remoteState.deviceId || localState.deviceId,
    vaultVersion: Math.max(remoteVersion, localVersion),
    syncedVaultDeviceId: remoteState.syncedVaultDeviceId ?? localState.syncedVaultDeviceId,
    portfolios: mergedPortfolios,
    holdings: mergedHoldings,
    cashflows: mergedCashflows,
    customCashflowCategories: mergedCustomCategories,
    recurringTemplates: mergedTemplates,
    dividends: mergedDividends,
    besSettings: localState.besSettings ?? remoteState.besSettings,
    besBasketTemplate: localState.besBasketTemplate ?? remoteState.besBasketTemplate ?? null,
    besContracts: mergedBesContracts,
    besPendingContributions: mergedBesPending,
    termDeposits: mergeTermDepositsDeterministically(localState.termDeposits, remoteState.termDeposits, mergedDeleted),
    netWorthSnapshots: mergedSnapshots,
    quickEntries: mergedQuickEntries,
    deletedRecords: mergedDeleted,
    fireSettings: {
      ...remoteState.fireSettings,
      ...localState.fireSettings,
    },
  };

  return {
    state: restoreStoredRecords(remoteState, candidate),
    strategy: "merged",
  };
}
