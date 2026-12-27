import {
  DEBT_KIND_LABELS,
  toDecimal,
  type BesContract,
  type BesPendingContribution,
  type CashflowEntryInput,
  type CorporateActionRecord,
  type CurrencyCode,
  type CustomPortfolio,
  type DebtRecord,
  type DividendRecordInput,
  type NetWorthSnapshot,
  type PortfolioTradeRecord,
  type RecurringCashflowTemplate,
  type TermDepositRecord,
} from "@/core/finance";
import { cashflowCategoryLabel } from "@/components/fire/cashflowLabels";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import type {
  BesBasketTemplate,
} from "@/components/dashboard/portfolioStoreDefaults";
import type { HoldingRecord, QuickEntryRecord } from "@/components/dashboard/recordTypes";
import { trTools } from "@/content/trTools";
import type { BackupDiffAmountValue } from "./backupDiffTypes";

export const BES_PENDING_STATUS_LABELS: Record<BesPendingContribution["status"], string> = {
  PENDING: "Fona geçmesi bekleniyor",
  SETTLED: "Fona geçti",
  CANCELLED: "İptal edildi",
};

export const CORPORATE_ACTION_LABELS: Record<CorporateActionRecord["kind"], string> = {
  bonus: "Bedelsiz",
  split: "Bölünme",
  rights: "Bedelli",
};

export function portfolioTypeLabel(type: CustomPortfolio["portfolioType"]): string {
  return trTools.portfolioTypes[type ?? "genel"];
}

export function normalizeDecimalForDiff(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  try {
    return toDecimal(raw).toDecimalPlaces(8).toString();
  } catch {
    return raw;
  }
}

export function decimalsEqual(a: unknown, b: unknown): boolean {
  return normalizeDecimalForDiff(a) === normalizeDecimalForDiff(b);
}

export function formatCashflowLabel(
  cf: CashflowEntryInput,
  customCategories: ReadonlyArray<CustomCashflowCategory>,
): { kindLabel: string; name: string; amount: BackupDiffAmountValue } {
  const ft = String(cf.flowType).toUpperCase();
  const isIncome = ft === "INCOME" || ft === "FIXED_INCOME";
  const category = cashflowCategoryLabel(cf.category, customCategories);
  const note = cf.note?.trim();
  const name = note ? `${category} (${note})` : category;
  return {
    kindLabel: isIncome ? "Gelir" : "Gider",
    name,
    amount: { amount: String(cf.amount), currency: cf.currency },
  };
}

export function formatHoldingSummary(h: HoldingRecord): {
  name: string;
  amount: BackupDiffAmountValue;
  date: string | null;
} {
  const displayName =
    h.name && h.name.trim().toUpperCase() !== h.symbol.trim().toUpperCase()
      ? `${h.symbol} — ${h.name.trim()}`
      : h.symbol;
  return {
    name: displayName,
    amount: { amount: h.marketValueTry, currency: "TRY" },
    date: h.tradeDate ?? null,
  };
}

export function formatTradeSummary(
  holdingSymbol: string,
  trade: PortfolioTradeRecord,
): { name: string; quantity: string; amount: BackupDiffAmountValue; date: string } {
  const sideLabel = String(trade.side).toLowerCase() === "buy" ? "Alış" : "Satış";
  let totalAmount = "0";
  try {
    totalAmount = toDecimal(trade.quantity).mul(toDecimal(trade.unitPrice)).toFixed(2);
  } catch {
    totalAmount = String(trade.unitPrice);
  }
  return {
    name: `${holdingSymbol} ${sideLabel}`,
    quantity: normalizeDecimalForDiff(trade.quantity),
    amount: { amount: totalAmount, currency: trade.currency },
    date: trade.tradeDate,
  };
}

export function formatCorporateActionSummary(
  holdingSymbol: string,
  action: CorporateActionRecord,
): { name: string; date: string; valueText: string } {
  const ratioText = `${normalizeDecimalForDiff(action.ratioNumerator)}/${normalizeDecimalForDiff(action.ratioDenominator)}`;
  return {
    name: `${holdingSymbol} (${CORPORATE_ACTION_LABELS[action.kind]})`,
    date: action.effectiveDate,
    valueText: `Oran: ${ratioText}`,
  };
}

export function formatDebtSummary(debt: DebtRecord): {
  name: string;
  amount: BackupDiffAmountValue;
  date: string | null;
} {
  const kindText = DEBT_KIND_LABELS[debt.kind] ?? debt.kind;
  const inst = debt.institution?.trim();
  const title = debt.title.trim() || kindText;
  return {
    name: inst ? `${title} (${inst})` : title,
    amount: { amount: debt.remainingAmount, currency: debt.currency },
    date: debt.firstDueDate ?? null,
  };
}

export function formatTermDepositSummary(td: TermDepositRecord): {
  name: string;
  amount: BackupDiffAmountValue;
  date: string;
} {
  const bank = td.bankName?.trim() || "Vadeli Hesap";
  return {
    name: `${bank} (%${normalizeDecimalForDiff(td.annualGrossRate)})`,
    amount: { amount: td.principal, currency: td.currency },
    date: td.maturityDate,
  };
}

export function formatBesContractSummary(c: BesContract): {
  name: string;
  amount: BackupDiffAmountValue | null;
  date: string;
} {
  const name = c.label?.trim() ? `${c.provider} — ${c.label.trim()}` : c.provider;
  const principal = c.participantPrincipalTry ?? c.pendingContributionTry ?? null;
  return {
    name,
    amount: principal ? { amount: principal, currency: "TRY" } : null,
    date: c.startDate,
  };
}

export function formatBesPendingSummary(
  p: BesPendingContribution,
  contracts: ReadonlyArray<BesContract>,
): { name: string; amount: BackupDiffAmountValue; date: string } {
  const contract = contracts.find((c) => c.id === p.contractId);
  const label = contract ? `${contract.provider} (${contract.label})` : p.contractId;
  return {
    name: `${label} — ${BES_PENDING_STATUS_LABELS[p.status]}`,
    amount: { amount: p.amountTry, currency: "TRY" },
    date: p.paymentDate,
  };
}

export function formatRecurringTemplateSummary(t: RecurringCashflowTemplate): {
  name: string;
  amount: BackupDiffAmountValue | null;
  date: string;
} {
  const lastRev = t.revisions.length > 0 ? t.revisions[t.revisions.length - 1] : null;
  return {
    name: t.title.trim() || t.category,
    amount: lastRev ? { amount: lastRev.amount, currency: t.currency } : null,
    date: t.startMonth,
  };
}

export function formatDividendSummary(d: DividendRecordInput): {
  name: string;
  amount: BackupDiffAmountValue;
  date: string;
} {
  return {
    name: d.symbol,
    amount: { amount: String(d.grossAmount), currency: d.currency },
    date: d.payDate,
  };
}

export function formatPortfolioSummary(p: CustomPortfolio): {
  name: string;
  valueText: string;
} {
  return {
    name: p.name,
    valueText: portfolioTypeLabel(p.portfolioType),
  };
}

export function formatQuickEntrySummary(q: QuickEntryRecord): {
  name: string;
  amount: BackupDiffAmountValue;
  date: string;
} {
  return {
    name: q.kind === "CASH_ADD" ? "Nakit Ekleme" : "Hızlı Varlık Alımı",
    amount: { amount: q.amount, currency: "TRY" },
    date: q.tradeDate,
  };
}

export function formatSnapshotSummary(s: NetWorthSnapshot): {
  name: string;
  amount: BackupDiffAmountValue;
  date: string;
} {
  return {
    name: `${s.month} Net Varlık`,
    amount: { amount: s.netWorth, currency: s.currency as CurrencyCode },
    date: s.month,
  };
}

export function formatFundsText(funds: ReadonlyArray<{ symbol: string; weightPercent: unknown }>): string {
  return funds.map((f) => `${f.symbol} %${normalizeDecimalForDiff(f.weightPercent)}`).join(", ");
}

export function formatBesBasketText(basket: BesBasketTemplate | null | undefined): string {
  if (!basket || basket.funds.length === 0) return "Tanımlı değil";
  const list = formatFundsText(basket.funds);
  if (!basket.includeStateContribution) return list;
  const stateSym = basket.stateSymbol?.trim();
  return stateSym ? `${list} (+DK: ${stateSym})` : `${list} (+DK)`;
}
