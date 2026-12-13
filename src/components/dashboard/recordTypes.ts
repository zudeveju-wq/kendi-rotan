import type {
  AssetClass,
  AssetSubType,
  CashflowEntryInput,
  CashflowType,
  CorporateActionRecord,
  CurrencyCode,
  CustomPortfolio,
  NetWorthSnapshot,
  PortfolioTradeRecord,
  QuickEntryKind,
  QuoteSourceType,
  TradeSide,
} from "@/core/finance";

/** Portföy kaydı. Alış tarihi, işlem geçmişi ve tarihsel USD maliyet burada durur. */
export interface HoldingRecord {
  id: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
  quantity: string;
  marketValueTry: string;
  costTry: string;
  priceSource?: QuoteSourceType;
  priceAsOf?: string | null;
  staleSince?: string | null;
  lastError?: string | null;
  tradeDate?: string;
  unitPrice?: string;
  fxAtTradeDate?: string;
  costUsdHistorical?: string;
  averageCostTry?: string;
  averageCostUsdHistorical?: string;
  realizedPnlTry?: string;
  realizedPnlUsd?: string;
  trades?: PortfolioTradeRecord[];
  corporateActions?: CorporateActionRecord[];
  importFingerprints?: string[];
  isBesStateContribution?: boolean;
  besContractId?: string;
  portfolioId?: string;
  updatedAt?: string;
}

export interface PortfolioTradeSubmitInput {
  holdingId?: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
  side: TradeSide;
  tradeDate: string;
  quantity: string;
  unitPrice: string;
  feeAmount?: string;
  fxAtTradeDate: string;
  liveUnitPrice?: string;
  livePriceCurrency?: CurrencyCode;
  note?: string;
  portfolioId?: string;
}

export interface PortfolioTradeEditPatch {
  tradeDate?: string;
  quantity?: string;
  unitPrice?: string;
  feeAmount?: string;
  currency?: CurrencyCode;
  fxAtTradeDate?: string;
  note?: string;
}

export interface QuickEntryRecord {
  id: string;
  holdingId: string;
  kind: Extract<QuickEntryKind, "CASH_ADD" | "ASSET_BUY">;
  amount: string;
  tradeDate: string;
  quantity: string;
  unitPrice: string;
  fxAtTradeDate: string;
  costTry: string;
  costUsdHistorical: string;
  updatedAt?: string;
}

export interface HoldingEditPatch {
  symbol?: string;
  name?: string;
  assetClass?: AssetClass;
  subType?: AssetSubType;
  currency?: CurrencyCode;
  quantity?: string;
  unitPrice?: string;
  marketValueTry?: string;
  costTry?: string;
  tradeDate?: string;
  fxAtTradeDate?: string;
  portfolioId?: string;
}

export interface CashflowEditPatch {
  flowType?: CashflowType;
  category?: string;
  amount?: string;
  currency?: CurrencyCode;
  flowDate?: string;
  isRecurring?: boolean;
  note?: string;
}

export interface SnapshotEditPatch {
  month?: string;
  netWorth?: string;
  currency?: CurrencyCode;
}

export interface QuickEntryEditPatch {
  kind?: QuickEntryRecord["kind"];
  amount?: string;
  tradeDate?: string;
  fxAtTradeDate?: string;
  portfolioId?: string;
}

export type UndoEntry =
  | {
      kind: "holding";
      index: number;
      holding: HoldingRecord;
      quickEntry: QuickEntryRecord | null;
      quickIndex: number;
    }
  | { kind: "cashflow"; index: number; cashflow: CashflowEntryInput }
  | { kind: "snapshot"; index: number; snapshot: NetWorthSnapshot }
  | {
      kind: "quickEntry";
      index: number;
      quickEntry: QuickEntryRecord;
      holding: HoldingRecord | null;
      holdingIndex: number;
    }
  | {
      kind: "portfolioAction";
      actionType: "clear" | "delete";
      portfolioName: string;
      removedCount: number;
      previousPortfolios: CustomPortfolio[];
      previousHoldings: HoldingRecord[];
      previousQuickEntries?: QuickEntryRecord[];
      previousDeletedRecords?: Record<string, string>;
      expiresInMs: number;
    }
  | {
      kind: "corporateAction";
      index: number;
      holdingId: string;
      previousHolding: HoldingRecord;
      actionLabel: string;
    };

export function undoAmount(undo: UndoEntry): { amount: string; currency: CurrencyCode } {
  if (undo.kind === "holding") {
    return { amount: undo.holding.marketValueTry, currency: undo.holding.currency };
  }
  if (undo.kind === "corporateAction") {
    return { amount: undo.previousHolding.marketValueTry, currency: undo.previousHolding.currency };
  }
  if (undo.kind === "cashflow") {
    return { amount: String(undo.cashflow.amount), currency: undo.cashflow.currency };
  }
  if (undo.kind === "snapshot") {
    return { amount: undo.snapshot.netWorth, currency: undo.snapshot.currency };
  }
  if (undo.kind === "portfolioAction") {
    return { amount: "0", currency: "TRY" };
  }
  return { amount: undo.quickEntry.amount, currency: "TRY" };
}
