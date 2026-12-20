import {
  createAssetHolding,
  createCashflowEntry,
  isValidDeviceId,
  migrateHoldingsToCustomPortfolios,
  replayHoldingTrades,
  sanitizeCorporateActions,
  sanitizeDebts,
  sanitizeTermDeposits,
  toDecimal,
} from "@/core/finance";
import { validatePersistedCollectionIntegrity } from "@/core/finance/collectionIdCollisionValidation";
import { normalizeVaultVersion, sanitizeSnapshots } from "./recordSnapshotSanitizers";
export { normalizeVaultVersion, sanitizeSnapshots };
import { sanitizeCustomCashflowCategories } from "@/components/fire/customCashflowCategories";
import { repairBesStateContributionPortfolios } from "./besStateContributionWrites";
import { SSR_PLACEHOLDER_DEVICE_ID, type StoredAppState } from "./portfolioStoreDefaults";
import { assertPositive, assertTradeDate, resolveHoldingCost } from "./recordCost";
import { cloneRecord, insertAt } from "./recordList";
import {
  sanitizeBesBasketTemplate,
  sanitizeBesContracts,
  sanitizeBesPendingContributions,
  sanitizeBesSettings,
  sanitizeDividends,
  sanitizeRecurringTemplates,
} from "./recordSanitizers";
import {
  holdingTombstoneEntries,
  markDeletedRecords,
  sanitizeDeletedRecords,
  unmarkDeletedRecords,
} from "./recordTombstones";
import type { HoldingRecord, QuickEntryRecord, UndoEntry } from "./recordTypes";

export function sanitizeQuickEntries(raw: unknown): QuickEntryRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: QuickEntryRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Partial<QuickEntryRecord>;
    if ((rec.kind !== "CASH_ADD" && rec.kind !== "ASSET_BUY") || !rec.id || !rec.holdingId) {
      continue;
    }
    try {
      const costTry = assertPositive(String(rec.costTry), "Maliyet", 2);
      const fxAtTradeDate = assertPositive(String(rec.fxAtTradeDate), "USD/TRY kuru", 6);
      out.push({
        id: rec.id,
        holdingId: rec.holdingId,
        kind: rec.kind,
        amount: assertPositive(String(rec.amount), "Tutar", 2),
        tradeDate: assertTradeDate(String(rec.tradeDate)),
        quantity: assertPositive(String(rec.quantity), "Adet", 8),
        unitPrice: assertPositive(String(rec.unitPrice), "Birim fiyat", 8),
        fxAtTradeDate,
        costTry,
        costUsdHistorical: resolveHoldingCost(
          {
            id: rec.holdingId,
            symbol: "MANUEL",
            name: "Hızlı giriş",
            assetClass: "BIST",
            currency: "TRY",
            quantity: String(rec.quantity),
            marketValueTry: String(rec.amount),
            costTry,
            unitPrice: String(rec.unitPrice),
            tradeDate: String(rec.tradeDate),
            fxAtTradeDate,
          },
          { tradeDate: String(rec.tradeDate), fxAtTradeDate },
          fxAtTradeDate,
        ).costUsdHistorical,
        ...(typeof rec.updatedAt === "string" && rec.updatedAt.trim()
          ? { updatedAt: rec.updatedAt.trim() }
          : {}),
      });
    } catch {
      // Bozuk hizli giris kasaya yazilmaz
    }
  }
  return out;
}

export function deleteHoldingRecord(
  state: StoredAppState,
  id: string,
): { state: StoredAppState; undo: UndoEntry | null } {
  const index = state.holdings.findIndex((item) => item.id === id);
  if (index < 0) {
    return { state, undo: null };
  }
  const target = state.holdings[index];
  const linked = (state.quickEntries ?? []).find((item) => item.holdingId === id) ?? null;
  const quickIndex = linked ? (state.quickEntries ?? []).findIndex((item) => item.id === linked.id) : 0;
  return {
    state: {
      ...state,
      holdings: state.holdings.filter((item) => item.id !== id),
      quickEntries: linked ? (state.quickEntries ?? []).filter((item) => item.holdingId !== id) : state.quickEntries,
      deletedRecords: markDeletedRecords(state.deletedRecords, holdingTombstoneEntries(target, linked)),
    },
    undo: {
      kind: "holding",
      index,
      holding: cloneRecord(target),
      quickEntry: linked ? cloneRecord(linked) : null,
      quickIndex,
    },
  };
}

export function deleteCashflowRecord(
  state: StoredAppState,
  id: string,
): { state: StoredAppState; undo: UndoEntry | null } {
  const index = state.cashflows.findIndex((item) => item.id === id);
  if (index < 0) {
    return { state, undo: null };
  }
  return {
    state: {
      ...state,
      cashflows: state.cashflows.filter((item) => item.id !== id),
      deletedRecords: markDeletedRecords(state.deletedRecords, [{ kind: "cashflow", id }]),
    },
    undo: { kind: "cashflow", index, cashflow: cloneRecord(state.cashflows[index]) },
  };
}

export function deleteSnapshotRecord(
  state: StoredAppState,
  fingerprint: string,
): { state: StoredAppState; undo: UndoEntry | null } {
  const index = state.netWorthSnapshots.findIndex((item) => item.fingerprint === fingerprint);
  if (index < 0) {
    return { state, undo: null };
  }
  return {
    state: {
      ...state,
      netWorthSnapshots: state.netWorthSnapshots.filter((item) => item.fingerprint !== fingerprint),
      deletedRecords: markDeletedRecords(state.deletedRecords, [{ kind: "snapshot", id: fingerprint }]),
    },
    undo: { kind: "snapshot", index, snapshot: cloneRecord(state.netWorthSnapshots[index]) },
  };
}

export function deleteQuickEntryRecord(
  state: StoredAppState,
  id: string,
): { state: StoredAppState; undo: UndoEntry | null } {
  const entries = state.quickEntries ?? [];
  const index = entries.findIndex((item) => item.id === id);
  if (index < 0) {
    return { state, undo: null };
  }
  const quickEntry = cloneRecord(entries[index]);
  const holdingIndex = state.holdings.findIndex((item) => item.id === quickEntry.holdingId);
  const holding = holdingIndex >= 0 ? cloneRecord(state.holdings[holdingIndex]) : null;
  return {
    state: {
      ...state,
      quickEntries: entries.filter((item) => item.id !== id),
      holdings: holding ? state.holdings.filter((item) => item.id !== quickEntry.holdingId) : state.holdings,
      deletedRecords: markDeletedRecords(state.deletedRecords, holdingTombstoneEntries(holding, quickEntry)),
    },
    undo: { kind: "quickEntry", index, quickEntry, holding, holdingIndex },
  };
}

export function restoreUndo(state: StoredAppState, undo: UndoEntry): StoredAppState {
  if (undo.kind === "holding") {
    return {
      ...state,
      holdings: insertAt(state.holdings, undo.index, cloneRecord(undo.holding)),
      quickEntries: undo.quickEntry
        ? insertAt(state.quickEntries ?? [], undo.quickIndex, cloneRecord(undo.quickEntry))
        : state.quickEntries,
      deletedRecords: unmarkDeletedRecords(state.deletedRecords, holdingTombstoneEntries(undo.holding, undo.quickEntry)),
    };
  }
  if (undo.kind === "cashflow") {
    return {
      ...state,
      cashflows: insertAt(state.cashflows, undo.index, cloneRecord(undo.cashflow)),
      deletedRecords: unmarkDeletedRecords(state.deletedRecords, [{ kind: "cashflow", id: undo.cashflow.id }]),
    };
  }
  if (undo.kind === "snapshot") {
    return {
      ...state,
      netWorthSnapshots: insertAt(state.netWorthSnapshots, undo.index, cloneRecord(undo.snapshot)),
      deletedRecords: unmarkDeletedRecords(state.deletedRecords, [{ kind: "snapshot", id: undo.snapshot.fingerprint }]),
    };
  }
  if (undo.kind === "portfolioAction") {
    return { ...state, portfolios: cloneRecord(undo.previousPortfolios), holdings: cloneRecord(undo.previousHoldings), quickEntries: undo.previousQuickEntries ? cloneRecord(undo.previousQuickEntries) : state.quickEntries, deletedRecords: undo.previousDeletedRecords ? { ...undo.previousDeletedRecords } : undefined };
  }
  if (undo.kind === "corporateAction") {
    const idx = state.holdings.findIndex((item) => item.id === undo.holdingId);
    const nextHoldings = state.holdings.slice();
    if (idx >= 0) nextHoldings[idx] = cloneRecord(undo.previousHolding);
    else nextHoldings.splice(Math.min(undo.index, nextHoldings.length), 0, cloneRecord(undo.previousHolding));
    return { ...state, holdings: nextHoldings };
  }
  return {
    ...state,
    quickEntries: insertAt(state.quickEntries ?? [], undo.index, cloneRecord(undo.quickEntry)),
    holdings: undo.holding ? insertAt(state.holdings, undo.holdingIndex, cloneRecord(undo.holding)) : state.holdings,
    deletedRecords: unmarkDeletedRecords(state.deletedRecords, holdingTombstoneEntries(undo.holding, undo.quickEntry)),
  };
}

function normalizeRestoredHolding(item: HoldingRecord, usdTryRate: string): HoldingRecord {
  if (Array.isArray(item.trades) && item.trades.length > 0) {
    try {
      const replay = replayHoldingTrades(item.id, item.trades);
      const isClosed = replay.isClosed;
      const marketVal = isClosed ? "0.00" : String(item.marketValueTry ?? replay.openCostTry);
      return {
        id: item.id,
        symbol: item.symbol.trim().toUpperCase(),
        name: item.name.trim() || item.symbol.trim().toUpperCase(),
        assetClass: item.assetClass,
        subType: item.subType,
        currency: item.currency,
        quantity: replay.openQuantity,
        marketValueTry: toDecimal(marketVal).toFixed(2),
        costTry: replay.openCostTry,
        priceSource: item.priceSource,
        priceAsOf: item.priceAsOf ?? null,
        staleSince: item.staleSince ?? null,
        lastError: item.lastError ?? null,
        tradeDate: replay.lastTradeDate,
        unitPrice: replay.lastUnitPrice,
        fxAtTradeDate: replay.lastFxAtTradeDate,
        costUsdHistorical: replay.openCostUsdHistorical,
        averageCostTry: replay.averageCostTry,
        averageCostUsdHistorical: replay.averageCostUsdHistorical,
        realizedPnlTry: replay.totalRealizedPnlTry,
        realizedPnlUsd: replay.totalRealizedPnlUsd,
        trades: replay.trades,
        ...(sanitizeCorporateActions(item.corporateActions)
          ? { corporateActions: sanitizeCorporateActions(item.corporateActions) }
          : {}),
        ...(item.isBesStateContribution ? { isBesStateContribution: true } : {}),
        ...(typeof item.besContractId === "string" && item.besContractId.trim()
          ? { besContractId: item.besContractId.trim() }
          : {}),
        ...(typeof item.portfolioId === "string" && item.portfolioId.trim()
          ? { portfolioId: item.portfolioId.trim() }
          : {}),
        ...(typeof item.updatedAt === "string" && item.updatedAt.trim()
          ? { updatedAt: item.updatedAt.trim() }
          : {}),
      };
    } catch {
      // Bozuk islem dizisi durumunda temel kayit dogrulamasina dus
    }
  }

  const model = createAssetHolding(item);
  const base: HoldingRecord = {
    id: model.id,
    symbol: model.symbol,
    name: model.name,
    assetClass: model.assetClass,
    subType: model.subType,
    currency: model.currency,
    quantity: model.quantity,
    marketValueTry: model.marketValueTry,
    costTry: model.costTry,
    priceSource: item.priceSource,
    priceAsOf: item.priceAsOf ?? null,
    staleSince: item.staleSince ?? null,
    lastError: item.lastError ?? null,
    ...(sanitizeCorporateActions(item.corporateActions)
      ? { corporateActions: sanitizeCorporateActions(item.corporateActions) }
      : {}),
    ...(item.isBesStateContribution ? { isBesStateContribution: true } : {}),
    ...(typeof item.besContractId === "string" && item.besContractId.trim()
      ? { besContractId: item.besContractId.trim() }
      : {}),
    ...(typeof item.portfolioId === "string" && item.portfolioId.trim()
      ? { portfolioId: item.portfolioId.trim() }
      : {}),
    ...(typeof item.updatedAt === "string" && item.updatedAt.trim()
      ? { updatedAt: item.updatedAt.trim() }
      : {}),
  };
  if (!item.tradeDate && !item.unitPrice && !item.fxAtTradeDate && !item.costUsdHistorical) {
    return base;
  }
  try {
    const cost = resolveHoldingCost(
      base,
      {
        tradeDate: item.tradeDate,
        unitPrice: item.unitPrice,
        fxAtTradeDate: item.fxAtTradeDate,
        costTry: String(item.costTry),
        quantity: String(item.quantity),
      },
      usdTryRate,
    );
    return { ...base, ...cost };
  } catch {
    return base;
  }
}

export function restoreStoredRecords(
  prev: StoredAppState,
  incoming: Partial<StoredAppState>,
): StoredAppState {
  const fxFallback =
    typeof incoming.usdTryRate === "string" && incoming.usdTryRate.length > 0
      ? incoming.usdTryRate
      : prev.usdTryRate;
  const rawHoldings = Array.isArray(incoming.holdings) ? incoming.holdings : [];
  const rawCashflows = Array.isArray(incoming.cashflows) ? incoming.cashflows : [];
  const normalizedHoldings = rawHoldings.map((item) => normalizeRestoredHolding(item, fxFallback));
  const migrated = migrateHoldingsToCustomPortfolios(
    normalizedHoldings,
    incoming.portfolios ?? prev.portfolios,
  );
  const incomingDeleted =
    incoming.deletedRecords ??
    (incoming as Partial<StoredAppState> & { deletedTombstones?: Record<string, string> })
      .deletedTombstones;
  const resolvedDeviceId =
    isValidDeviceId(incoming.deviceId) && incoming.deviceId !== SSR_PLACEHOLDER_DEVICE_ID
      ? (incoming.deviceId as string)
      : prev.deviceId;
  const besContracts = sanitizeBesContracts(incoming.besContracts);
  const recurringLinkCheck = validatePersistedCollectionIntegrity({ ...incoming, cashflows: rawCashflows });
  if (!recurringLinkCheck.ok) {
    throw new Error(recurringLinkCheck.reason);
  }
  const holdings = repairBesStateContributionPortfolios(migrated.holdings, besContracts, migrated.portfolios);
  return {
    version: 1,
    deviceId: resolvedDeviceId,
    vaultVersion: normalizeVaultVersion(incoming.vaultVersion, prev.vaultVersion),
    isDemoData: false,
    syncedVaultDeviceId: isValidDeviceId(incoming.syncedVaultDeviceId)
      ? (incoming.syncedVaultDeviceId as string).toLowerCase()
      : prev.syncedVaultDeviceId,
    displayCurrency: incoming.displayCurrency === "USD" ? "USD" : "TRY",
    usdTryRate: fxFallback,
    portfolios: migrated.portfolios,
    holdings,
    cashflows: rawCashflows.map((item) => {
      const m = createCashflowEntry(item);
      return { id: m.id, flowType: m.flowType, category: m.category, amount: m.amount, currency: m.currency, flowDate: m.flowDate, isRecurring: m.isRecurring, note: m.note, ...(m.updatedAt ? { updatedAt: m.updatedAt } : {}) };
    }),
    customCashflowCategories: sanitizeCustomCashflowCategories(incoming.customCashflowCategories),
    recurringTemplates: sanitizeRecurringTemplates(incoming.recurringTemplates),
    dividends: sanitizeDividends(incoming.dividends),
    besSettings: sanitizeBesSettings(incoming.besSettings, prev.besSettings),
    besBasketTemplate: Object.prototype.hasOwnProperty.call(incoming, "besBasketTemplate")
      ? sanitizeBesBasketTemplate(incoming.besBasketTemplate)
      : null,
    besContracts,
    besPendingContributions: sanitizeBesPendingContributions(incoming.besPendingContributions),
    termDeposits: sanitizeTermDeposits(incoming.termDeposits),
    debts: sanitizeDebts(incoming.debts),
    includeDebtsInNetWorth: incoming.includeDebtsInNetWorth !== false,
    netWorthSnapshots: sanitizeSnapshots(incoming.netWorthSnapshots),
    quickEntries: sanitizeQuickEntries(incoming.quickEntries),
    deletedRecords: sanitizeDeletedRecords(incomingDeleted),
    fireSettings: {
      annualExpense: incoming.fireSettings?.annualExpense ?? prev.fireSettings.annualExpense,
      withdrawalRate: incoming.fireSettings?.withdrawalRate ?? prev.fireSettings.withdrawalRate,
      expectedRealReturn: incoming.fireSettings?.expectedRealReturn ?? prev.fireSettings.expectedRealReturn,
    },
  };
}
