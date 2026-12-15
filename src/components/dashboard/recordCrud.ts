import {
  buildQuickHolding,
  createAssetHolding,
  createCashflowEntry,
  createNetWorthSnapshot,
  replayHoldingTrades,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type CurrencyCode,
  type PortfolioTradeInput,
} from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { assertPositive, assertTradeDate, resolveHoldingCost, suggestUnitPrice } from "./recordCost";
import { insertAt } from "./recordList";
import { parseLocaleDecimal } from "./recordSanitizers";
import { assertLinkedCashflowDateWithinStartMonth } from "./linkedCashflowDateGuard";
import { buildSafeCashflowPatch } from "./tryAmountInput";
import type {
  CashflowEditPatch,
  HoldingEditPatch,
  HoldingRecord,
  QuickEntryEditPatch,
  QuickEntryRecord,
  SnapshotEditPatch,
} from "./recordTypes";

export {
  deleteCashflowRecord,
  deleteHoldingRecord,
  deleteQuickEntryRecord,
  deleteSnapshotRecord,
  normalizeVaultVersion,
  restoreStoredRecords,
  restoreUndo,
  sanitizeQuickEntries,
  sanitizeSnapshots,
} from "./recordLifecycle";

export function sumMarketValueTry(holdings: readonly { marketValueTry: string }[]): string {
  return holdings.reduce((acc, item) => acc.plus(toDecimal(item.marketValueTry)), toDecimal("0")).toFixed(2);
}

export function sumSnapshotNetWorth(snapshots: readonly { netWorth: string }[]): string {
  return snapshots.reduce((acc, item) => acc.plus(toDecimal(item.netWorth)), toDecimal("0")).toFixed(2);
}

function sameNumber(left: string, right: string): boolean {
  const leftDec = parseLocaleDecimal(left);
  const rightDec = parseLocaleDecimal(right);
  return Boolean(leftDec && rightDec && leftDec.eq(rightDec));
}

function storeSingleTradeHolding(
  current: HoldingRecord,
  patch: HoldingEditPatch,
  marketValueTry: string,
  usdTryRate: string,
): HoldingRecord {
  const onlyTrade = current.trades![0];
  const nextCurrency: CurrencyCode = patch.currency ?? onlyTrade.currency;
  const tradeDate = assertTradeDate(patch.tradeDate ?? current.tradeDate ?? onlyTrade.tradeDate);
  const fxAtTradeDate = assertPositive(
    String(patch.fxAtTradeDate ?? onlyTrade.fxAtTradeDate ?? current.fxAtTradeDate ?? usdTryRate),
    "USD/TRY kuru",
    6,
  );
  const quantity = assertPositive(String(patch.quantity ?? onlyTrade.quantity), "Adet", 8);
  const costChanged =
    patch.costTry !== undefined && !sameNumber(String(patch.costTry), String(current.costTry));
  const unitChanged =
    patch.unitPrice !== undefined && !sameNumber(String(patch.unitPrice), String(onlyTrade.unitPrice));
  const currencyChanged = patch.currency !== undefined && patch.currency !== onlyTrade.currency;

  let unitPrice = onlyTrade.unitPrice;
  let feeAmount = onlyTrade.feeAmount;
  if (unitChanged) {
    unitPrice = assertPositive(String(patch.unitPrice), "Birim fiyat", 8);
    if (currencyChanged) feeAmount = "0";
  } else if (costChanged) {
    const explicitCost = assertPositive(String(patch.costTry), "Maliyet", 2);
    unitPrice = suggestUnitPrice(explicitCost, quantity, nextCurrency, fxAtTradeDate);
    feeAmount = "0";
  } else if (currencyChanged) {
    if (patch.unitPrice !== undefined) {
      unitPrice = assertPositive(String(patch.unitPrice), "Birim fiyat", 8);
    } else {
      unitPrice = suggestUnitPrice(String(current.costTry), quantity, nextCurrency, fxAtTradeDate);
    }
    feeAmount = "0";
  }

  const nowIso = new Date().toISOString();
  const updatedTrade: PortfolioTradeInput = {
    id: onlyTrade.id,
    side: onlyTrade.side,
    tradeDate,
    quantity,
    unitPrice,
    feeAmount,
    currency: nextCurrency,
    fxAtTradeDate,
    ...(onlyTrade.note ? { note: onlyTrade.note } : {}),
    updatedAt: nowIso,
  };
  const replay = replayHoldingTrades(current.id, [updatedTrade]);
  const model = createAssetHolding({
    ...current,
    symbol: patch.symbol ?? current.symbol,
    name: patch.name ?? current.name,
    assetClass: patch.assetClass ?? current.assetClass,
    subType: patch.subType ?? current.subType,
    currency: nextCurrency,
    quantity: replay.openQuantity,
    marketValueTry,
    costTry: replay.openCostTry,
  });
  return {
    ...current,
    id: model.id,
    symbol: model.symbol,
    name: model.name,
    assetClass: model.assetClass,
    subType: model.subType,
    currency: model.currency,
    quantity: replay.openQuantity,
    marketValueTry: model.marketValueTry,
    costTry: replay.openCostTry,
    costUsdHistorical: replay.openCostUsdHistorical,
    averageCostTry: replay.averageCostTry,
    averageCostUsdHistorical: replay.averageCostUsdHistorical,
    realizedPnlTry: replay.totalRealizedPnlTry,
    realizedPnlUsd: replay.totalRealizedPnlUsd,
    tradeDate: replay.lastTradeDate,
    unitPrice: replay.lastUnitPrice,
    fxAtTradeDate: replay.lastFxAtTradeDate,
    trades: replay.trades,
    ...(patch.portfolioId ? { portfolioId: patch.portfolioId } : {}),
    updatedAt: nowIso,
  };
}

function storeHolding(current: HoldingRecord, patch: HoldingEditPatch, usdTryRate: string): HoldingRecord {
  const marketValueTry = assertPositive(String(patch.marketValueTry ?? current.marketValueTry), "Piyasa değeri", 2);
  if (Array.isArray(current.trades) && current.trades.length === 1) {
    return storeSingleTradeHolding(current, patch, marketValueTry, usdTryRate);
  }
  const cost = resolveHoldingCost(current, patch, usdTryRate);
  const model = createAssetHolding({
    ...current,
    symbol: patch.symbol ?? current.symbol,
    name: patch.name ?? current.name,
    assetClass: patch.assetClass ?? current.assetClass,
    subType: patch.subType ?? current.subType,
    currency: patch.currency ?? current.currency,
    quantity: cost.quantity,
    marketValueTry,
    costTry: cost.costTry,
  });
  return {
    ...current,
    id: model.id,
    symbol: model.symbol,
    name: model.name,
    assetClass: model.assetClass,
    subType: model.subType,
    currency: model.currency,
    quantity: model.quantity,
    marketValueTry: model.marketValueTry,
    costTry: model.costTry,
    tradeDate: cost.tradeDate,
    unitPrice: cost.unitPrice,
    fxAtTradeDate: cost.fxAtTradeDate,
    costUsdHistorical: cost.costUsdHistorical,
    ...(patch.portfolioId ? { portfolioId: patch.portfolioId } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function syncQuick(entries: QuickEntryRecord[] | undefined, holding: HoldingRecord): QuickEntryRecord[] | undefined {
  return entries?.map((entry) =>
    entry.holdingId === holding.id
      ? {
          ...entry,
          amount: holding.marketValueTry,
          tradeDate: holding.tradeDate ?? entry.tradeDate,
          quantity: holding.quantity,
          unitPrice: holding.unitPrice ?? entry.unitPrice,
          fxAtTradeDate: holding.fxAtTradeDate ?? entry.fxAtTradeDate,
          costTry: holding.costTry,
          costUsdHistorical: holding.costUsdHistorical ?? entry.costUsdHistorical,
          updatedAt: holding.updatedAt ?? new Date().toISOString(),
        }
      : entry,
  );
}

export function applyHoldingUpdate(state: StoredAppState, id: string, patch: HoldingEditPatch): StoredAppState {
  const index = state.holdings.findIndex((item) => item.id === id);
  if (index < 0) {
    throw new Error("Varlık kaydı bulunamadı.");
  }
  const stored = storeHolding(state.holdings[index], patch, state.usdTryRate);
  const holdings = state.holdings.slice();
  holdings[index] = stored;
  return { ...state, holdings, quickEntries: syncQuick(state.quickEntries, stored) };
}

export function applyCashflowUpdate(state: StoredAppState, id: string, patch: CashflowEditPatch): StoredAppState {
  const index = state.cashflows.findIndex((item) => item.id === id);
  if (index < 0) {
    throw new Error("Gelir-gider kaydı bulunamadı.");
  }
  const current = state.cashflows[index];
  const safePatch = buildSafeCashflowPatch(patch);
  const model = createCashflowEntry({ ...current, ...safePatch, id: current.id });
  assertLinkedCashflowDateWithinStartMonth(state.recurringTemplates, current.id, model.flowDate);
  const cashflows = state.cashflows.slice();
  cashflows[index] = {
    id: model.id,
    flowType: model.flowType,
    category: model.category,
    amount: model.amount,
    currency: model.currency,
    flowDate: model.flowDate,
    isRecurring: model.isRecurring,
    note: model.note,
    updatedAt: new Date().toISOString(),
  };
  return { ...state, cashflows };
}

export function applySnapshotUpdate(
  state: StoredAppState,
  fingerprint: string,
  patch: SnapshotEditPatch,
): StoredAppState {
  const index = state.netWorthSnapshots.findIndex((item) => item.fingerprint === fingerprint);
  if (index < 0) {
    throw new Error("Aylık net varlık kaydı bulunamadı.");
  }
  const current = state.netWorthSnapshots[index];
  const netWorth = patch.netWorth !== undefined ? assertPositive(patch.netWorth, "Net varlık", 2) : current.netWorth;
  const next = createNetWorthSnapshot(patch.month ?? current.month, netWorth, patch.currency ?? current.currency);
  const others = state.netWorthSnapshots.filter((_, itemIndex) => itemIndex !== index);
  if (others.some((item) => item.month === next.month)) {
    throw new Error("Bu ay için başka bir anlık görüntü var.");
  }
  return { ...state, netWorthSnapshots: insertAt(others, index, next) };
}

export function applyQuickEntryUpdate(state: StoredAppState, id: string, patch: QuickEntryEditPatch): StoredAppState {
  const entries = state.quickEntries ?? [];
  const index = entries.findIndex((item) => item.id === id);
  if (index < 0) {
    throw new Error("Hızlı giriş kaydı bulunamadı.");
  }
  const current = entries[index];
  const amount = assertPositive(String(patch.amount ?? current.amount), "Tutar", 2);
  const tradeDate = assertTradeDate(patch.tradeDate ?? current.tradeDate);
  const fxAtTradeDate = assertPositive(String(patch.fxAtTradeDate ?? current.fxAtTradeDate), "USD/TRY kuru", 6);
  const kind = patch.kind ?? current.kind;
  const draft = buildQuickHolding(kind, amount);
  const holdingIndex = state.holdings.findIndex((item) => item.id === current.holdingId);
  const base: HoldingRecord =
    holdingIndex >= 0
      ? state.holdings[holdingIndex]
      : {
          id: current.holdingId,
          symbol: draft.symbol,
          name: draft.name,
          assetClass: draft.assetClass,
          subType: draft.subType,
          currency: "TRY",
          quantity: current.quantity,
          marketValueTry: current.amount,
          costTry: current.costTry,
          unitPrice: current.unitPrice,
          tradeDate: current.tradeDate,
          fxAtTradeDate: current.fxAtTradeDate,
        };
  const stored = storeHolding(
    { ...base, ...draft, id: current.holdingId, currency: "TRY" },
    {
      quantity: "1",
      unitPrice: draft.marketValueTry,
      costTry: draft.costTry,
      marketValueTry: draft.marketValueTry,
      tradeDate,
      fxAtTradeDate,
    },
    fxAtTradeDate,
  );
  const quickEntries = entries.slice();
  quickEntries[index] = {
    ...current,
    kind,
    amount: stored.marketValueTry,
    tradeDate: stored.tradeDate ?? tradeDate,
    quantity: stored.quantity,
    unitPrice: stored.unitPrice ?? draft.marketValueTry,
    fxAtTradeDate: stored.fxAtTradeDate ?? fxAtTradeDate,
    costTry: stored.costTry,
    costUsdHistorical: stored.costUsdHistorical ?? current.costUsdHistorical,
    updatedAt: stored.updatedAt ?? new Date().toISOString(),
  };
  const holdings = state.holdings.slice();
  if (holdingIndex >= 0) {
    holdings[holdingIndex] = stored;
  }
  return { ...state, holdings, quickEntries };
}

export function appendQuickEntry(
  state: StoredAppState,
  input: {
    quickId: string;
    holdingId: string;
    kind: QuickEntryRecord["kind"];
    amount: string;
    tradeDate: string;
    fxAtTradeDate: string;
    portfolioId?: string;
  },
): StoredAppState {
  const amount = assertPositive(input.amount, "Tutar", 2);
  const draft = buildQuickHolding(input.kind, amount);
  const safePortfolios = sanitizeCustomPortfolios(state.portfolios);
  const targetPortfolioId =
    input.portfolioId && safePortfolios.some((item) => item.id === input.portfolioId)
      ? input.portfolioId
      : resolveFallbackPortfolioId(safePortfolios);
  const created = storeHolding(
    {
      id: input.holdingId,
      symbol: draft.symbol,
      name: draft.name,
      assetClass: draft.assetClass,
      subType: draft.subType,
      currency: "TRY",
      quantity: "1",
      marketValueTry: draft.marketValueTry,
      costTry: draft.costTry,
      unitPrice: draft.marketValueTry,
      tradeDate: input.tradeDate,
      fxAtTradeDate: input.fxAtTradeDate,
      portfolioId: targetPortfolioId,
    },
    {
      quantity: "1",
      unitPrice: draft.marketValueTry,
      marketValueTry: draft.marketValueTry,
      costTry: draft.costTry,
      tradeDate: input.tradeDate,
      fxAtTradeDate: input.fxAtTradeDate,
      portfolioId: targetPortfolioId,
    },
    input.fxAtTradeDate,
  );
  if (!created.tradeDate || !created.unitPrice || !created.fxAtTradeDate || !created.costUsdHistorical) {
    throw new Error("Tarihsel maliyet hesaplanamadı.");
  }
  return {
    ...state,
    holdings: [...state.holdings, created],
    quickEntries: [
      ...(state.quickEntries ?? []),
      {
        id: input.quickId,
        holdingId: input.holdingId,
        kind: input.kind,
        amount: created.marketValueTry,
        tradeDate: created.tradeDate,
        quantity: created.quantity,
        unitPrice: created.unitPrice,
        fxAtTradeDate: created.fxAtTradeDate,
        costTry: created.costTry,
        costUsdHistorical: created.costUsdHistorical,
        updatedAt: created.updatedAt ?? new Date().toISOString(),
      },
    ],
  };
}
