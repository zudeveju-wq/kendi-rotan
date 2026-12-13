import {
  DEBT_MAX_AUTOPAY_CATCHUP_MONTHS,
  applyDebtPayment,
  closeDebtEarly,
  createCashflowEntry,
  createDebtRecord,
  defaultCashflowCategoryForDebt,
  isValidIsoDate,
  normalizeProcessedMonths,
  resolveDueDateInMonth,
  sanitizeDebts,
  shiftYearMonth,
  type CashflowEntryInput,
  type DecimalInput,
  type DebtInput,
  type DebtRecord,
} from "@/core/finance";
import Decimal from "decimal.js";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { isDeletedRecord, markDeletedRecords, unmarkDeletedRecords } from "./recordTombstones";

export function makeDebtId(prefix = "debt"): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.floor(Math.random() * 1_000_000).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function makeDeterministicDebtCashflowId(debtId: string, yearMonth: string): string {
  return `debt-pay:${debtId}:${yearMonth}`;
}

export function isDebtPaymentCashflowId(id: string): boolean {
  return id.startsWith("debt-pay:") || id.startsWith("debt-pay-");
}

export function isDebtPaymentForRecord(id: string, debtId: string): boolean {
  return id.startsWith(`debt-pay:${debtId}:`) || id.startsWith(`debt-pay-${debtId}`);
}

function resolveManualDebtCashflowId(
  cashflows: ReadonlyArray<Pick<CashflowEntryInput, "id">>,
  debt: DebtRecord,
  yearMonth: string,
): string | null {
  const baseId = makeDeterministicDebtCashflowId(debt.id, yearMonth);
  const exists = cashflows.some((c) => c.id === baseId);
  if (!exists) return baseId;
  if (debt.kind !== "credit_card") return null;
  let seq = 2;
  while (cashflows.some((c) => c.id === `${baseId}:p${seq}`)) {
    seq += 1;
  }
  return `${baseId}:p${seq}`;
}

function buildDebtCashflowEntry(
  debt: DebtRecord,
  amount: string,
  flowDate: string,
  yearMonth: string,
  usdTryRate: string,
  nowIso: string,
  options?: { id?: string; isRecurring?: boolean },
): CashflowEntryInput {
  let amountTry = amount;
  if (debt.currency === "USD") {
    try {
      const rate = new Decimal(usdTryRate);
      if (rate.isFinite() && rate.gt(0)) {
        amountTry = new Decimal(amount).mul(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
      }
    } catch {
      amountTry = amount;
    }
  }
  const currency = debt.currency === "USD" && amountTry !== amount ? "TRY" : debt.currency;
  const isCard = debt.kind === "credit_card";
  const isRecurring = options?.isRecurring ?? !isCard;
  const validated = createCashflowEntry({
    id: options?.id ?? makeDeterministicDebtCashflowId(debt.id, yearMonth),
    flowType: isCard ? "VARIABLE_EXPENSE" : "FIXED_EXPENSE",
    category: debt.categoryId || defaultCashflowCategoryForDebt(debt.kind),
    amount: amountTry,
    currency,
    flowDate,
    isRecurring,
    note: `${debt.title} (${yearMonth})`,
    updatedAt: nowIso,
  });
  return {
    id: validated.id,
    flowType: validated.flowType,
    category: validated.category,
    amount: validated.amount,
    currency: validated.currency,
    flowDate: validated.flowDate,
    isRecurring: validated.isRecurring,
    note: validated.note,
    updatedAt: validated.updatedAt,
  };
}

export function addDebtToState(
  state: StoredAppState,
  input: Omit<DebtInput, "id"> & { id?: string },
  nowIso = new Date().toISOString(),
): { state: StoredAppState; created: DebtRecord } {
  const created = createDebtRecord({
    ...input,
    id: input.id ?? makeDebtId("debt"),
    status: input.status ?? "active",
    updatedAt: nowIso,
  });
  const current = state.debts ?? [];
  return {
    state: {
      ...state,
      isDemoData: false,
      debts: [...current, created],
      deletedRecords: unmarkDeletedRecords(state.deletedRecords, [
        { kind: "debt", id: created.id },
      ]),
    },
    created,
  };
}

export function updateDebtInState(
  state: StoredAppState,
  id: string,
  patch: Partial<Omit<DebtInput, "id">>,
  nowIso = new Date().toISOString(),
): StoredAppState {
  const current = state.debts ?? [];
  const idx = current.findIndex((item) => item.id === id);
  if (idx < 0) return state;
  const existing = current[idx]!;
  const updated = createDebtRecord({
    ...existing,
    ...patch,
    id: existing.id,
    updatedAt: nowIso,
  });
  const next = [...current];
  next[idx] = updated;
  return { ...state, isDemoData: false, debts: next };
}

export interface PayDebtOptions {
  amount?: DecimalInput;
  yearMonth: string;
  flowDate: string;
  postToCashflow?: boolean;
  nowIso?: string;
}

export function payDebtInState(
  state: StoredAppState,
  id: string,
  options: PayDebtOptions,
): { state: StoredAppState; effectivePayment: string | null; paidOff: boolean } {
  const current = state.debts ?? [];
  const idx = current.findIndex((item) => item.id === id);
  if (idx < 0) return { state, effectivePayment: null, paidOff: false };
  const target = current[idx]!;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const paymentAmount = options.amount ?? target.monthlyPayment ?? target.remainingAmount;
  const result = applyDebtPayment(target, paymentAmount, {
    yearMonth: options.yearMonth,
    nowIso,
  });
  const nextDebts = [...current];
  nextDebts[idx] = result.record;

  let nextCashflows = state.cashflows;
  if (options.postToCashflow) {
    const cfId = resolveManualDebtCashflowId(state.cashflows, target, options.yearMonth);
    if (cfId) {
      const cf = buildDebtCashflowEntry(
        target,
        result.effectivePayment,
        options.flowDate,
        options.yearMonth,
        state.usdTryRate,
        nowIso,
        { id: cfId, isRecurring: false },
      );
      nextCashflows = [...state.cashflows, cf];
    }
  }

  return {
    state: { ...state, isDemoData: false, debts: nextDebts, cashflows: nextCashflows },
    effectivePayment: result.effectivePayment,
    paidOff: result.paidOff,
  };
}

export function closeDebtEarlyInState(
  state: StoredAppState,
  id: string,
  reason: "early_closed" | "refunded",
  nowIso = new Date().toISOString(),
): StoredAppState {
  const current = state.debts ?? [];
  const idx = current.findIndex((item) => item.id === id);
  if (idx < 0) return state;
  const next = [...current];
  next[idx] = closeDebtEarly(current[idx]!, reason, nowIso);
  return { ...state, isDemoData: false, debts: next };
}

export function deleteDebtFromState(
  state: StoredAppState,
  id: string,
  nowIso = new Date().toISOString(),
): StoredAppState {
  const current = state.debts ?? [];
  if (!current.some((item) => item.id === id)) return state;
  return {
    ...state,
    isDemoData: false,
    debts: current.filter((item) => item.id !== id),
    deletedRecords: markDeletedRecords(state.deletedRecords, [{ kind: "debt", id }], nowIso),
  };
}

function resolveAutoPayStartMonth(debt: DebtRecord, currentYm: string): string {
  if (debt.processedMonths.length > 0) {
    const lastProcessed = debt.processedMonths[debt.processedMonths.length - 1]!;
    return shiftYearMonth(lastProcessed, 1);
  }
  if (debt.firstDueDate && isValidIsoDate(debt.firstDueDate)) {
    return debt.firstDueDate.slice(0, 7);
  }
  const updatedYm = debt.updatedAt.slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(updatedYm) && updatedYm <= currentYm) {
    return updatedYm;
  }
  return currentYm;
}

/**
 * Vadesi gelmiş otomatik taksitleri (autoPayEnabled === true) kronolojik ve tam idempotent olarak işler.
 * Güvenlik sınırı: tek geçişte borç başına en fazla DEBT_MAX_AUTOPAY_CATCHUP_MONTHS (24) ay.
 */
export function processDueAutoPayDebts(
  state: StoredAppState,
  asOfIsoDate: string,
  nowIso = new Date().toISOString(),
): { state: StoredAppState; processedCount: number; addedCashflowCount: number } {
  const debts = state.debts ?? [];
  if (debts.length === 0 || !isValidIsoDate(asOfIsoDate)) {
    return { state, processedCount: 0, addedCashflowCount: 0 };
  }

  const currentYm = asOfIsoDate.slice(0, 7);
  let changed = false;
  let processedCount = 0;
  let addedCashflowCount = 0;
  const existingCfIds = new Set(state.cashflows.map((c) => c.id));
  const appendedCashflows: CashflowEntryInput[] = [];

  const nextDebts = debts.map((rawDebt) => {
    if (
      rawDebt.status !== "active" ||
      rawDebt.deletedAt ||
      !rawDebt.autoPayEnabled ||
      !rawDebt.monthlyPayment ||
      !rawDebt.dueDay
    ) {
      return rawDebt;
    }

    if (
      rawDebt.processedMonths.length === 0 &&
      rawDebt.firstDueDate &&
      isValidIsoDate(rawDebt.firstDueDate) &&
      rawDebt.firstDueDate > asOfIsoDate
    ) {
      return rawDebt;
    }

    let debt = rawDebt;
    let cursorYm = resolveAutoPayStartMonth(debt, currentYm);
    let iterations = 0;

    while (cursorYm <= currentYm && iterations < DEBT_MAX_AUTOPAY_CATCHUP_MONTHS) {
      iterations += 1;
      if (debt.status !== "active") break;
      const dueDate = resolveDueDateInMonth(cursorYm, debt.dueDay!);
      if (dueDate > asOfIsoDate) break;

      if (!debt.processedMonths.includes(cursorYm)) {
        const result = applyDebtPayment(debt, debt.monthlyPayment!, {
          yearMonth: cursorYm,
          nowIso,
        });
        debt = result.record;
        changed = true;
        processedCount += 1;

        if (rawDebt.autoPostToCashflow) {
          const cfId = makeDeterministicDebtCashflowId(rawDebt.id, cursorYm);
          if (!existingCfIds.has(cfId)) {
            existingCfIds.add(cfId);
            appendedCashflows.push(
              buildDebtCashflowEntry(rawDebt, result.effectivePayment, dueDate, cursorYm, state.usdTryRate, nowIso),
            );
            addedCashflowCount += 1;
          }
        }
      }
      cursorYm = shiftYearMonth(cursorYm, 1);
    }

    return debt;
  });

  if (!changed && appendedCashflows.length === 0) {
    return { state, processedCount: 0, addedCashflowCount: 0 };
  }

  return {
    state: {
      ...state,
      debts: nextDebts,
      cashflows: appendedCashflows.length > 0 ? [...state.cashflows, ...appendedCashflows] : state.cashflows,
    },
    processedCount,
    addedCashflowCount,
  };
}

/**
 * vaultConflictMerge için id + updatedAt + tombstone + processedMonths UNION birleştirmesi.
 */
export function mergeDebtsDeterministically(
  localItems: readonly DebtRecord[] | undefined,
  remoteItems: readonly DebtRecord[] | undefined,
  deletedRecords?: Record<string, string>,
): DebtRecord[] {
  const merged = new Map<string, DebtRecord>();
  const mergePair = (a: DebtRecord, b: DebtRecord): DebtRecord => {
    const aKey = a.deletedAt && a.deletedAt > a.updatedAt ? a.deletedAt : a.updatedAt;
    const bKey = b.deletedAt && b.deletedAt > b.updatedAt ? b.deletedAt : b.updatedAt;
    const winner = aKey >= bKey ? a : b;
    const unionMonths = normalizeProcessedMonths([...a.processedMonths, ...b.processedMonths]);
    return {
      ...winner,
      processedMonths: unionMonths,
    };
  };

  for (const item of remoteItems ?? []) {
    merged.set(item.id, item);
  }
  for (const item of localItems ?? []) {
    const existing = merged.get(item.id);
    merged.set(item.id, existing ? mergePair(item, existing) : item);
  }

  const surviving = Array.from(merged.values()).filter((item) => {
    const tombstoneTs = deletedRecords ? deletedRecords[`debt:${item.id}`] : undefined;
    if (isDeletedRecord(deletedRecords, "debt", item.id)) {
      if (!tombstoneTs) return false;
      return item.updatedAt > tombstoneTs && !item.deletedAt;
    }
    return !item.deletedAt;
  });

  return sanitizeDebts(surviving);
}
