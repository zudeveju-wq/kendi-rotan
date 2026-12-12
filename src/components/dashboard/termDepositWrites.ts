import {
  buildTermDepositRenewal,
  createTermDepositRecord,
  sanitizeTermDeposits,
  type TermDepositInput,
  type TermDepositRecord,
  type TermDepositRenewalMode,
} from "@/core/finance";
import type { DecimalInput } from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { isDeletedRecord, markDeletedRecords, unmarkDeletedRecords } from "./recordTombstones";

export function makeTermDepositId(prefix = "td"): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.floor(Math.random() * 1_000_000).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function addTermDepositToState(
  state: StoredAppState,
  input: Omit<TermDepositInput, "id"> & { id?: string },
  nowIso = new Date().toISOString(),
): { state: StoredAppState; created: TermDepositRecord } {
  const created = createTermDepositRecord({
    ...input,
    id: input.id ?? makeTermDepositId("td"),
    status: input.status ?? "active",
    updatedAt: nowIso,
  });
  const current = state.termDeposits ?? [];
  return {
    state: {
      ...state,
      isDemoData: false,
      termDeposits: [...current, created],
      deletedRecords: unmarkDeletedRecords(state.deletedRecords, [
        { kind: "termDeposit", id: created.id },
      ]),
    },
    created,
  };
}

export function updateTermDepositInState(
  state: StoredAppState,
  id: string,
  patch: Partial<Omit<TermDepositInput, "id">>,
  nowIso = new Date().toISOString(),
): StoredAppState {
  const current = state.termDeposits ?? [];
  const idx = current.findIndex((item) => item.id === id);
  if (idx < 0) return state;
  const existing = current[idx]!;
  const updated = createTermDepositRecord({
    ...existing,
    ...patch,
    id: existing.id,
    updatedAt: nowIso,
  });
  const next = [...current];
  next[idx] = updated;
  return { ...state, isDemoData: false, termDeposits: next };
}

export function closeTermDepositInState(
  state: StoredAppState,
  id: string,
  nowIso = new Date().toISOString(),
): StoredAppState {
  const current = state.termDeposits ?? [];
  const idx = current.findIndex((item) => item.id === id);
  if (idx < 0) return state;
  const next = [...current];
  next[idx] = {
    ...current[idx]!,
    status: "closed",
    closedAt: nowIso,
    updatedAt: nowIso,
  };
  return { ...state, isDemoData: false, termDeposits: next };
}

export function deleteTermDepositFromState(
  state: StoredAppState,
  id: string,
  nowIso = new Date().toISOString(),
): StoredAppState {
  const current = state.termDeposits ?? [];
  if (!current.some((item) => item.id === id)) return state;
  return {
    ...state,
    isDemoData: false,
    termDeposits: current.filter((item) => item.id !== id),
    deletedRecords: markDeletedRecords(
      state.deletedRecords,
      [{ kind: "termDeposit", id }],
      nowIso,
    ),
  };
}

export interface RenewTermDepositPayload {
  mode: TermDepositRenewalMode;
  newStartDate?: string;
  newTermDays?: number;
  newAnnualGrossRate?: DecimalInput;
  newWithholdingTaxRate?: DecimalInput;
  bankName?: string;
  note?: string;
}

export function renewTermDepositInState(
  state: StoredAppState,
  id: string,
  payload: RenewTermDepositPayload,
  nowIso = new Date().toISOString(),
): { state: StoredAppState; renewed: TermDepositRecord | null } {
  const current = state.termDeposits ?? [];
  const idx = current.findIndex((item) => item.id === id);
  if (idx < 0) return { state, renewed: null };
  const target = current[idx]!;
  const { closedRecord, renewedRecord } = buildTermDepositRenewal(target, {
    newId: makeTermDepositId("td"),
    mode: payload.mode,
    newStartDate: payload.newStartDate,
    newTermDays: payload.newTermDays,
    newAnnualGrossRate: payload.newAnnualGrossRate,
    newWithholdingTaxRate: payload.newWithholdingTaxRate,
    bankName: payload.bankName,
    note: payload.note,
    updatedAt: nowIso,
  });
  const next = [...current];
  next[idx] = closedRecord;
  next.push(renewedRecord);
  return {
    state: { ...state, isDemoData: false, termDeposits: next },
    renewed: renewedRecord,
  };
}

/**
 * vaultConflictMerge için id + updatedAt + deletedAt/tombstone bazlı deterministik birleştirme.
 */
export function mergeTermDepositsDeterministically(
  localItems: readonly TermDepositRecord[] | undefined,
  remoteItems: readonly TermDepositRecord[] | undefined,
  deletedRecords?: Record<string, string>,
): TermDepositRecord[] {
  const merged = new Map<string, TermDepositRecord>();
  const pickNewer = (a: TermDepositRecord, b: TermDepositRecord): TermDepositRecord => {
    const aKey = a.deletedAt && a.deletedAt > a.updatedAt ? a.deletedAt : a.updatedAt;
    const bKey = b.deletedAt && b.deletedAt > b.updatedAt ? b.deletedAt : b.updatedAt;
    return aKey >= bKey ? a : b;
  };
  for (const item of remoteItems ?? []) {
    merged.set(item.id, item);
  }
  for (const item of localItems ?? []) {
    const existing = merged.get(item.id);
    merged.set(item.id, existing ? pickNewer(item, existing) : item);
  }
  const activeOrClosed = Array.from(merged.values()).filter((item) => {
    const tombstoneTs = deletedRecords ? deletedRecords[`termDeposit:${item.id}`] : undefined;
    if (isDeletedRecord(deletedRecords, "termDeposit", item.id)) {
      if (!tombstoneTs) return false;
      return item.updatedAt > tombstoneTs && !item.deletedAt;
    }
    return !item.deletedAt;
  });
  return sanitizeTermDeposits(activeOrClosed);
}
