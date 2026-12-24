"use client";

import Decimal from "decimal.js";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  isBesHolding,
  type BesAllocationChangeMode,
  type BesAnnualContributionEntry,
  type BesContract,
  type BesContractFundInput,
  type BesContractInput,
  type BesPaymentMethod,
  type BesPendingContribution,
  type DecimalInput,
} from "@/core/finance";
import { loadMarketPriceCache, resolveBefasUnitPrice } from "./besFundPrice";

export interface BesContractsActions {
  addBesContract: (input: Omit<BesContractInput, "id"> & { id?: string }) => BesContract;
  updateBesContract: (contractId: string, patch: Partial<Omit<BesContractInput, "id">>) => void;
  removeBesContract: (contractId: string) => void;
  toggleBesContractPause: (contractId: string, paused?: boolean) => void;
  changeBesContractAllocation: (input: {
    contractId: string;
    nextFunds: ReadonlyArray<BesContractFundInput>;
    mode: BesAllocationChangeMode;
    tradeDate?: string;
    totalBalanceTry?: DecimalInput;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
  }) => void;
  applyBesContractOpeningBalance: (input: {
    contractId: string;
    asOfDate?: string;
    participantBalanceTry: DecimalInput;
    participantPrincipalTry?: DecimalInput | null;
    stateContributionBalanceTry?: DecimalInput;
    statePrincipalTry?: DecimalInput | null;
    trackStateWithBefas?: boolean;
    stateSymbol?: string | null;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
  }) => void;
  updateBesContractStateContribution?: (input: {
    contractId: string;
    asOfDate?: string;
    stateContributionBalanceTry: DecimalInput;
    statePrincipalTry?: DecimalInput | null;
    trackWithBefas?: boolean;
    stateSymbol?: string | null;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
  }) => void;
  addExtraBesContribution: (input: {
    contractId: string;
    amountTry: DecimalInput;
    paymentDate?: string;
    paymentMethod?: BesPaymentMethod;
    settlementDays?: number;
    settleImmediately?: boolean;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
    includeStateContribution?: boolean;
    note?: string;
  }) => string;
  settlePendingBesContribution: (input: {
    pendingId: string;
    asOfDate?: string;
    forceSettle?: boolean;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
    includeStateContribution?: boolean;
  }) => void;
}

export function pickBesActions(source: BesContractsActions): BesContractsActions {
  return {
    addBesContract: source.addBesContract,
    updateBesContract: source.updateBesContract,
    removeBesContract: source.removeBesContract,
    toggleBesContractPause: source.toggleBesContractPause,
    changeBesContractAllocation: source.changeBesContractAllocation,
    applyBesContractOpeningBalance: source.applyBesContractOpeningBalance,
    updateBesContractStateContribution: source.updateBesContractStateContribution,
    addExtraBesContribution: source.addExtraBesContribution,
    settlePendingBesContribution: source.settlePendingBesContribution,
  };
}

/** Fon kodu adın başında yineleniyorsa `LKT · LKT` tekrarını tek etikete indirir. */
export function formatBesFundLabel(symbol: string, name?: string | null): string {
  const code = symbol.trim().toUpperCase();
  const raw = (name ?? "").trim();
  if (!code) return raw;
  if (!raw || raw.toUpperCase() === code) return code;
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const duplicated = raw.match(new RegExp(`^${escaped}\\s*[·\\-–—:]\\s*${escaped}(?:\\s*[·\\-–—:]\\s*|\\s+)?(.*)$`, "i"));
  if (duplicated) {
    const tail = (duplicated[1] ?? "").trim();
    return tail && tail.toUpperCase() !== code ? `${code} · ${tail}` : code;
  }
  if (raw.toUpperCase().startsWith(code)) {
    const tail = raw.slice(code.length).replace(/^[\s·\-–—:]+/, "").trim();
    if (!tail || tail.toUpperCase() === code) return code;
    return `${code} · ${tail}`;
  }
  return `${code} · ${raw}`;
}

export function getTodayIso(): string {
  return getTodayIsoDate();
}

export function formatIsoToTrDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

export function startDateFromTenureMonths(months: number, todayIso: string = getTodayIso()): string {
  const safeMonths = Number.isFinite(months) && months >= 0 ? Math.floor(months) : 0;
  const year = Number(todayIso.slice(0, 4));
  const monthIndex = Number(todayIso.slice(5, 7)) - 1;
  const day = Number(todayIso.slice(8, 10));
  const target = new Date(Date.UTC(year, monthIndex - safeMonths, 1));
  const lastDayOfMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDayOfMonth));
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, "0");
  const d = String(target.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parsePositiveAmount(raw: string): Decimal | null {
  const clean = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  try {
    const dec = new Decimal(clean);
    return dec.isFinite() && dec.gt(0) ? dec : null;
  } catch {
    return null;
  }
}

export function parseNonNegativeAmount(raw: string): Decimal | null {
  const clean = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  try {
    const dec = new Decimal(clean);
    return dec.isFinite() && dec.gte(0) ? dec : null;
  } catch {
    return null;
  }
}

export function summarizePendingContributionTry(
  contract: Pick<BesContract, "pendingContributionTry">,
  pendingItems: readonly BesPendingContribution[],
): string {
  let total = new Decimal(0);
  if (contract.pendingContributionTry) {
    try {
      const manual = new Decimal(contract.pendingContributionTry);
      if (manual.isFinite() && manual.gt(0)) {
        total = total.plus(manual);
      }
    } catch {
      // Bozuk tutar atlanir
    }
  }
  for (const item of pendingItems) {
    if (item.status !== "PENDING") continue;
    try {
      const amt = new Decimal(item.amountTry);
      if (amt.isFinite() && amt.gt(0)) {
        total = total.plus(amt);
      }
    } catch {
      // Bozuk kayit atlanir
    }
  }
  return total.toFixed(2);
}

export function summarizeContractBalances(
  contractId: string,
  holdings: readonly HoldingRecord[],
): { participantTry: string; stateTry: string; totalTry: string } {
  let participant = new Decimal(0);
  let state = new Decimal(0);
  for (const item of holdings) {
    if (!isBesHolding(item) || item.besContractId !== contractId) continue;
    try {
      const qty = new Decimal(item.quantity);
      if (qty.lte(0)) continue;
      const val = new Decimal(item.marketValueTry);
      if (item.isBesStateContribution) {
        state = state.plus(val);
      } else {
        participant = participant.plus(val);
      }
    } catch {
      // Bozuk kaydi atla
    }
  }
  return {
    participantTry: participant.toFixed(2),
    stateTry: state.toFixed(2),
    totalTry: participant.plus(state).toFixed(2),
  };
}

export function collectAnnualBesContributions(
  pending: readonly BesPendingContribution[],
  year: number,
): BesAnnualContributionEntry[] {
  const entries: BesAnnualContributionEntry[] = [];
  for (const item of pending) {
    if (item.status === "CANCELLED") continue;
    const itemYear = Number(item.paymentDate.slice(0, 4));
    if (itemYear !== year) continue;
    entries.push({
      contractId: item.contractId,
      amountTry: item.amountTry,
      contributionDate: item.paymentDate,
      year: itemYear,
    });
  }
  return entries;
}

export async function collectUnitPricesForSymbols(
  symbols: readonly string[],
): Promise<Record<string, string>> {
  const unique = Array.from(
    new Set(symbols.map((s) => s.trim().toUpperCase()).filter((s) => s.length >= 2)),
  );
  if (unique.length === 0) return {};
  const cache = await loadMarketPriceCache();
  const result: Record<string, string> = {};
  for (const symbol of unique) {
    const price = await resolveBefasUnitPrice(symbol, { cache });
    if (price) {
      result[symbol] = price;
    }
  }
  return result;
}
