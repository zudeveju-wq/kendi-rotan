import type {
  CashflowEntryInput,
  CorporateActionRecord,
  DebtRecord,
  PortfolioTradeRecord,
  TermDepositRecord,
} from "@/core/finance";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  formatCashflowLabel,
  formatCorporateActionSummary,
  formatDebtSummary,
  formatHoldingSummary,
  formatTermDepositSummary,
  formatTradeSummary,
} from "./backupDiffFormatters";
import {
  areHoldingsSemanticallyEqual,
  areRecordsSemanticallyEqual,
  DIFF_IGNORED_KEYS,
  DIFF_NUMERIC_KEYS,
  isActiveRecord,
} from "./backupDiffEquality";
import {
  describeCashflowChanges,
  describeCorporateActionChanges,
  describeDebtChanges,
  describeHoldingChanges,
  describeTermDepositChanges,
  describeTradeChanges,
  type DiffNameContext,
} from "./backupDiffFieldChanges";
import type { BackupDiffEntry } from "./backupDiffTypes";

export interface DiffAccumulator {
  added: BackupDiffEntry[];
  removed: BackupDiffEntry[];
  changed: BackupDiffEntry[];
  unchangedCount: number;
  names: DiffNameContext;
}

export function diffByKey<T>(
  acc: DiffAccumulator,
  currentList: ReadonlyArray<T>,
  targetList: ReadonlyArray<T>,
  getKey: (item: T) => string,
  areEqual: (a: T, b: T) => boolean,
  toAddedOrRemoved: (item: T) => BackupDiffEntry,
  toChanged: (prev: T, next: T) => BackupDiffEntry,
): void {
  const currentMap = new Map<string, T>();
  for (const item of currentList) {
    if (isActiveRecord(item)) currentMap.set(getKey(item), item);
  }
  const targetMap = new Map<string, T>();
  for (const item of targetList) {
    if (isActiveRecord(item)) targetMap.set(getKey(item), item);
  }

  for (const [key, next] of targetMap.entries()) {
    const prev = currentMap.get(key);
    if (!prev) {
      acc.added.push(toAddedOrRemoved(next));
    } else if (areEqual(prev, next)) {
      acc.unchangedCount += 1;
    } else {
      acc.changed.push(toChanged(prev, next));
    }
  }
  for (const [key, prev] of currentMap.entries()) {
    if (!targetMap.has(key)) {
      acc.removed.push(toAddedOrRemoved(prev));
    }
  }
}

export function diffCashflows(
  acc: DiffAccumulator,
  current: ReadonlyArray<CashflowEntryInput>,
  target: ReadonlyArray<CashflowEntryInput>,
): void {
  const allCategories = acc.names.categories;
  diffByKey(
    acc,
    current,
    target,
    (c) => c.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.cashflow, DIFF_NUMERIC_KEYS.cashflow),
    (cf) => {
      const f = formatCashflowLabel(cf, allCategories);
      return {
        key: `cashflow:${cf.id}`,
        kind: "cashflow",
        kindLabel: f.kindLabel,
        name: f.name,
        date: cf.flowDate,
        amount: f.amount,
      };
    },
    (prev, next) => {
      const fPrev = formatCashflowLabel(prev, allCategories);
      const fNext = formatCashflowLabel(next, allCategories);
      return {
        key: `cashflow:${next.id}`,
        kind: "cashflow",
        kindLabel: fNext.kindLabel,
        name: fNext.name,
        date: next.flowDate,
        previousAmount: fPrev.amount,
        amount: fNext.amount,
        fieldChanges: describeCashflowChanges(prev, next, acc.names),
      };
    },
  );
}

function diffHoldingTradesAndActions(
  acc: DiffAccumulator,
  current: ReadonlyArray<HoldingRecord>,
  target: ReadonlyArray<HoldingRecord>,
): void {
  const curTrades: Array<{ holdingId: string; symbol: string; trade: PortfolioTradeRecord }> = [];
  const tgtTrades: Array<{ holdingId: string; symbol: string; trade: PortfolioTradeRecord }> = [];
  const curActions: Array<{ holdingId: string; symbol: string; action: CorporateActionRecord }> = [];
  const tgtActions: Array<{ holdingId: string; symbol: string; action: CorporateActionRecord }> = [];

  for (const h of current) {
    for (const trade of h.trades ?? []) curTrades.push({ holdingId: h.id, symbol: h.symbol, trade });
    for (const action of h.corporateActions ?? []) curActions.push({ holdingId: h.id, symbol: h.symbol, action });
  }
  for (const h of target) {
    for (const trade of h.trades ?? []) tgtTrades.push({ holdingId: h.id, symbol: h.symbol, trade });
    for (const action of h.corporateActions ?? []) tgtActions.push({ holdingId: h.id, symbol: h.symbol, action });
  }

  diffByKey(
    acc,
    curTrades,
    tgtTrades,
    (x) => `${x.holdingId}:${x.trade.id}`,
    (a, b) => areRecordsSemanticallyEqual(a.trade, b.trade, DIFF_IGNORED_KEYS.holdingTrade, DIFF_NUMERIC_KEYS.holdingTrade),
    (x) => {
      const s = formatTradeSummary(x.symbol, x.trade);
      return {
        key: `trade:${x.holdingId}:${x.trade.id}`,
        kind: "holding_trade",
        kindLabel: "Varlık İşlemi",
        name: s.name,
        date: s.date,
        quantity: s.quantity,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatTradeSummary(prev.symbol, prev.trade);
      const sNext = formatTradeSummary(next.symbol, next.trade);
      return {
        key: `trade:${next.holdingId}:${next.trade.id}`,
        kind: "holding_trade",
        kindLabel: "Varlık İşlemi",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeTradeChanges(prev.trade, next.trade),
      };
    },
  );

  diffByKey(
    acc,
    curActions,
    tgtActions,
    (x) => `${x.holdingId}:${x.action.id}`,
    (a, b) => areRecordsSemanticallyEqual(a.action, b.action, DIFF_IGNORED_KEYS.corporateAction, DIFF_NUMERIC_KEYS.corporateAction),
    (x) => {
      const s = formatCorporateActionSummary(x.symbol, x.action);
      return {
        key: `corp:${x.holdingId}:${x.action.id}`,
        kind: "corporate_action",
        kindLabel: "Kurumsal İşlem",
        name: s.name,
        date: s.date,
        valueText: s.valueText,
      };
    },
    (prev, next) => {
      const sNext = formatCorporateActionSummary(next.symbol, next.action);
      return {
        key: `corp:${next.holdingId}:${next.action.id}`,
        kind: "corporate_action",
        kindLabel: "Kurumsal İşlem",
        name: sNext.name,
        date: sNext.date,
        fieldChanges: describeCorporateActionChanges(prev.action, next.action),
      };
    },
  );
}

export function diffHoldings(
  acc: DiffAccumulator,
  current: ReadonlyArray<HoldingRecord>,
  target: ReadonlyArray<HoldingRecord>,
): void {
  diffByKey(
    acc,
    current,
    target,
    (h) => h.id,
    areHoldingsSemanticallyEqual,
    (h) => {
      const s = formatHoldingSummary(h);
      return {
        key: `holding:${h.id}`,
        kind: "holding",
        kindLabel: "Varlık",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatHoldingSummary(prev);
      const sNext = formatHoldingSummary(next);
      return {
        key: `holding:${next.id}`,
        kind: "holding",
        kindLabel: "Varlık",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeHoldingChanges(prev, next, acc.names),
      };
    },
  );
  diffHoldingTradesAndActions(acc, current, target);
}

export function diffDebtsAndTermDeposits(
  acc: DiffAccumulator,
  curDebts: ReadonlyArray<DebtRecord>,
  tgtDebts: ReadonlyArray<DebtRecord>,
  curTermDeposits: ReadonlyArray<TermDepositRecord>,
  tgtTermDeposits: ReadonlyArray<TermDepositRecord>,
): void {
  diffByKey(
    acc,
    curDebts,
    tgtDebts,
    (d) => d.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.debt, DIFF_NUMERIC_KEYS.debt),
    (d) => {
      const s = formatDebtSummary(d);
      return {
        key: `debt:${d.id}`,
        kind: "debt",
        kindLabel: "Borç",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatDebtSummary(prev);
      const sNext = formatDebtSummary(next);
      return {
        key: `debt:${next.id}`,
        kind: "debt",
        kindLabel: "Borç",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeDebtChanges(prev, next, acc.names),
      };
    },
  );

  diffByKey(
    acc,
    curTermDeposits,
    tgtTermDeposits,
    (td) => td.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.termDeposit, DIFF_NUMERIC_KEYS.termDeposit),
    (td) => {
      const s = formatTermDepositSummary(td);
      return {
        key: `td:${td.id}`,
        kind: "term_deposit",
        kindLabel: "Vadeli Hesap",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatTermDepositSummary(prev);
      const sNext = formatTermDepositSummary(next);
      return {
        key: `td:${next.id}`,
        kind: "term_deposit",
        kindLabel: "Vadeli Hesap",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeTermDepositChanges(prev, next),
      };
    },
  );
}
