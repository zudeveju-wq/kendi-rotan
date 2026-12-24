import Decimal from "decimal.js";
import { BES_MONEY_SCALE, BES_SHARE_SCALE } from "./besAllocationBasket";
import { getBesStateMatchRateForDate } from "./besYearRules";
import {
  DEFAULT_BANK_SETTLEMENT_DAYS,
  DEFAULT_CARD_SETTLEMENT_DAYS,
  type BesContract,
  type BesContractContributionPlan,
  type BesContractExistingPosition,
  type BesContractFund,
  type BesContractFundInput,
  type BesContractRebalanceCloseLeg,
  type BesContractRebalancePlan,
  type BesContractRebalanceUpdateLeg,
  type BesContractSlice,
  type BesPaymentMethod,
  type BesPendingContribution,
} from "./besContractTypes";
import type { DecimalInput } from "./index";
import {
  formatScale,
  requireIsoDate,
  requirePositiveDecimal,
  requireSymbolOrId,
} from "./trValidation";

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);

export function requireBesPaymentMethod(method: string): BesPaymentMethod {
  if (method !== "BANK_ACCOUNT" && method !== "CREDIT_CARD") {
    throw new Error("Ödeme yöntemi BANK_ACCOUNT veya CREDIT_CARD olmalıdır.");
  }
  return method;
}

export function requireBesSettlementDays(days: number | undefined, method: BesPaymentMethod): number {
  const defaultDays = method === "CREDIT_CARD" ? DEFAULT_CARD_SETTLEMENT_DAYS : DEFAULT_BANK_SETTLEMENT_DAYS;
  const resolved = days === undefined ? defaultDays : days;
  if (!Number.isInteger(resolved) || resolved < 0 || resolved > 90) {
    throw new Error("Valör/blokaj gün sayısı 0 ile 90 arasında tamsayı olmalıdır.");
  }
  return resolved;
}

function formatUtcIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function calculateBesSettlementDate(
  paymentDate: string,
  paymentMethod: BesPaymentMethod,
  settlementDays?: number,
): string {
  const validDate = requireIsoDate(paymentDate, "Ödeme tarihi");
  const method = requireBesPaymentMethod(paymentMethod);
  const days = requireBesSettlementDays(settlementDays, method);
  const cursor = new Date(
    Date.UTC(Number(validDate.slice(0, 4)), Number(validDate.slice(5, 7)) - 1, Number(validDate.slice(8, 10))),
  );
  if (method === "CREDIT_CARD") {
    cursor.setUTCDate(cursor.getUTCDate() + days);
    return formatUtcIsoDate(cursor);
  }
  let added = 0;
  while (added < days) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) added += 1;
  }
  return formatUtcIsoDate(cursor);
}

export function generateDueBesContributions(
  contracts: ReadonlyArray<BesContract>,
  pending: ReadonlyArray<BesPendingContribution>,
  asOfDate: string,
): {
  created: BesPendingContribution[];
  pending: BesPendingContribution[];
  contracts: BesContract[];
} {
  const validAsOf = requireIsoDate(asOfDate, "Kontrol tarihi");
  const monthKey = validAsOf.slice(0, 7);
  const asOfDay = Number(validAsOf.slice(8, 10));
  const existingKeys = new Set(pending.map((item) => item.idempotencyKey));
  const created: BesPendingContribution[] = [];

  const nextContracts = contracts.map((contract) => {
    const plan = contract.recurringPlan;
    if (!plan.enabled || plan.paused || validAsOf < contract.startDate || asOfDay < plan.dayOfMonth) {
      return contract;
    }
    const idempotencyKey = `${contract.id}:${monthKey}`;
    if (plan.processedMonths.includes(monthKey) || existingKeys.has(idempotencyKey)) {
      return contract;
    }
    const amount = requirePositiveDecimal(plan.amountTry, "Düzenli ödeme tutarı");
    const paymentDate = `${monthKey}-${String(plan.dayOfMonth).padStart(2, "0")}`;
    const expectedSettlementDate = calculateBesSettlementDate(paymentDate, plan.paymentMethod, plan.settlementDays);
    const item: BesPendingContribution = {
      id: `bes-rec-${contract.id}-${monthKey}`,
      contractId: contract.id,
      kind: "RECURRING",
      monthKey,
      idempotencyKey,
      amountTry: formatScale(amount, BES_MONEY_SCALE),
      paymentDate,
      expectedSettlementDate,
      paymentMethod: plan.paymentMethod,
      settlementDays: plan.settlementDays,
      status: "PENDING",
      settledDate: null,
      note: `${contract.label} düzenli aylık katkı (${monthKey})`,
    };
    existingKeys.add(idempotencyKey);
    created.push(item);
    return { ...contract, recurringPlan: { ...plan, processedMonths: [...plan.processedMonths, monthKey].sort() } };
  });

  return { created, pending: [...pending, ...created], contracts: nextContracts };
}

export function createExtraBesContribution(input: {
  id: string;
  contract: Pick<BesContract, "id" | "label" | "recurringPlan">;
  amountTry: DecimalInput;
  paymentDate: string;
  paymentMethod?: BesPaymentMethod;
  settlementDays?: number;
  settleImmediately?: boolean;
  note?: string;
}): BesPendingContribution {
  const id = requireSymbolOrId(input.id, "Ek ödeme kimliği");
  const amount = requirePositiveDecimal(input.amountTry, "Ek ödeme tutarı");
  const paymentDate = requireIsoDate(input.paymentDate, "Ek ödeme tarihi");
  const paymentMethod = requireBesPaymentMethod(
    input.paymentMethod ?? input.contract.recurringPlan.paymentMethod,
  );
  const settlementDays = input.settleImmediately
    ? 0
    : requireBesSettlementDays(input.settlementDays, paymentMethod);
  const expectedSettlementDate = input.settleImmediately
    ? paymentDate
    : calculateBesSettlementDate(paymentDate, paymentMethod, settlementDays);
  return {
    id,
    contractId: input.contract.id,
    kind: "EXTRA",
    idempotencyKey: `${input.contract.id}:EXTRA:${id}`,
    amountTry: formatScale(amount, BES_MONEY_SCALE),
    paymentDate,
    expectedSettlementDate,
    paymentMethod,
    settlementDays,
    status: "PENDING",
    settledDate: null,
    note: input.note?.trim() || `${input.contract.label} ek ödeme`,
  };
}

export function settlePendingBesContribution(input: {
  pendingItem: BesPendingContribution;
  asOfDate: string;
  forceSettle?: boolean;
}): BesPendingContribution {
  const validAsOf = requireIsoDate(input.asOfDate, "İşleme tarihi");
  if (input.pendingItem.status !== "PENDING") {
    throw new Error("Bu bekleyen BES katkısı zaten işlendi veya iptal edildi.");
  }
  if (!input.forceSettle && validAsOf < input.pendingItem.expectedSettlementDate) {
    throw new Error("Katkı valör/blokaj tarihi henüz dolmadı.");
  }
  return {
    ...input.pendingItem,
    status: "SETTLED",
    settledDate: validAsOf,
  };
}

function allocateByWeights(total: Decimal, funds: ReadonlyArray<BesContractFund>): Decimal[] {
  let remaining = total;
  const out: Decimal[] = [];
  for (let i = 0; i < funds.length; i += 1) {
    if (i === funds.length - 1) {
      out.push(remaining);
      break;
    }
    const weight = new Decimal(funds[i].weightPercent);
    let part = total
      .mul(weight)
      .div(HUNDRED)
      .toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP);
    if (part.gt(remaining)) {
      part = remaining;
    }
    out.push(part);
    remaining = remaining.minus(part);
  }
  return out;
}

function buildContractSlice(params: {
  contractId: string;
  symbol: string;
  name: string;
  weightPercent: Decimal;
  amount: Decimal;
  rawUnitPrice: DecimalInput | null | undefined;
  isStateContribution: boolean;
  allowUnitPrice: boolean;
}): BesContractSlice {
  const hasPrice =
    params.allowUnitPrice &&
    params.rawUnitPrice !== undefined &&
    params.rawUnitPrice !== null &&
    String(params.rawUnitPrice).trim().length > 0;
  if (hasPrice) {
    const unitPrice = requirePositiveDecimal(
      params.rawUnitPrice as DecimalInput,
      `${params.symbol} birim fiyatı`,
    ).toDecimalPlaces(BES_SHARE_SCALE, Decimal.ROUND_HALF_UP);
    return {
      contractId: params.contractId,
      symbol: params.symbol,
      name: params.name,
      weightPercent: formatScale(params.weightPercent, BES_MONEY_SCALE),
      amountTry: formatScale(params.amount, BES_MONEY_SCALE),
      unitPrice: formatScale(unitPrice, BES_SHARE_SCALE),
      shareQuantity: formatScale(params.amount.div(unitPrice), BES_SHARE_SCALE),
      isStateContribution: params.isStateContribution,
      valuationMode: "UNIT_PRICE",
    };
  }
  return {
    contractId: params.contractId,
    symbol: params.symbol,
    name: params.name,
    weightPercent: formatScale(params.weightPercent, BES_MONEY_SCALE),
    amountTry: formatScale(params.amount, BES_MONEY_SCALE),
    unitPrice: formatScale(params.amount, BES_SHARE_SCALE),
    shareQuantity: formatScale(ONE, BES_SHARE_SCALE),
    isStateContribution: params.isStateContribution,
    valuationMode: "AMOUNT_FALLBACK",
  };
}

export function calculateContractContributionPlan(
  input: {
    contract: BesContract;
    contributionDate: string;
    paymentDate?: string;
    amountTry: DecimalInput;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
    includeStateContribution?: boolean;
  },
  validateFunds: (funds: ReadonlyArray<BesContractFundInput>) => BesContractFund[],
): BesContractContributionPlan {
  const contributionDate = requireIsoDate(input.contributionDate, "Katkı tarihi");
  const rateDate = input.paymentDate ? requireIsoDate(input.paymentDate, "Ödeme tarihi") : contributionDate;
  const stateMatchRate = getBesStateMatchRateForDate(rateDate);
  const matchRate = new Decimal(stateMatchRate);
  const total = requirePositiveDecimal(input.amountTry, "Katkı tutarı").toDecimalPlaces(
    BES_MONEY_SCALE,
    Decimal.ROUND_HALF_UP,
  );
  const funds = validateFunds(input.contract.funds);
  const amounts = allocateByWeights(total, funds);
  const lines = funds.map((fund, index) =>
    buildContractSlice({
      contractId: input.contract.id,
      symbol: fund.symbol,
      name: input.fundNamesBySymbol?.[fund.symbol]?.trim() || fund.symbol,
      weightPercent: new Decimal(fund.weightPercent),
      amount: amounts[index],
      rawUnitPrice: input.unitPricesBySymbol?.[fund.symbol],
      isStateContribution: false,
      allowUnitPrice: true,
    }),
  );
  const includeState = input.includeStateContribution !== false;
  let stateContributionLine: BesContractSlice | null = null;
  if (includeState) {
    const stateAmount = total
      .mul(matchRate)
      .toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP);
    const stateSymbol = input.contract.stateSymbol?.trim().toUpperCase() || "BES-DK";
    stateContributionLine = buildContractSlice({
      contractId: input.contract.id,
      symbol: stateSymbol,
      name: input.fundNamesBySymbol?.[stateSymbol]?.trim() || `${input.contract.label} Devlet Katkısı`,
      weightPercent: matchRate.mul(HUNDRED),
      amount: stateAmount,
      rawUnitPrice: input.unitPricesBySymbol?.[stateSymbol],
      isStateContribution: true,
      allowUnitPrice: input.contract.stateContributionMode === "FUND_UNIT",
    });
  }
  return {
    contractId: input.contract.id,
    contributionDate,
    amountTry: formatScale(total, BES_MONEY_SCALE),
    stateMatchRate,
    stateMatchTry: stateContributionLine
      ? stateContributionLine.amountTry
      : formatScale(ZERO, BES_MONEY_SCALE),
    participantTotalTry: formatScale(total, BES_MONEY_SCALE),
    lines,
    stateContributionLine,
  };
}

export function calculateContractRebalancePlan(
  input: {
    contract: BesContract;
    tradeDate: string;
    totalBalanceTry: DecimalInput;
    nextFunds?: ReadonlyArray<BesContractFundInput>;
    existingPositions: ReadonlyArray<BesContractExistingPosition>;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
  },
  validateFunds: (funds: ReadonlyArray<BesContractFundInput>) => BesContractFund[],
): BesContractRebalancePlan {
  const tradeDate = requireIsoDate(input.tradeDate, "Rebalance tarihi");
  const total = requirePositiveDecimal(input.totalBalanceTry, "Sözleşme bakiyesi").toDecimalPlaces(
    BES_MONEY_SCALE,
    Decimal.ROUND_HALF_UP,
  );
  const funds = validateFunds(input.nextFunds ?? input.contract.funds);
  const amounts = allocateByWeights(total, funds);
  const targets = funds.map((fund, index) =>
    buildContractSlice({
      contractId: input.contract.id,
      symbol: fund.symbol,
      name: input.fundNamesBySymbol?.[fund.symbol]?.trim() || fund.symbol,
      weightPercent: new Decimal(fund.weightPercent),
      amount: amounts[index],
      rawUnitPrice: input.unitPricesBySymbol?.[fund.symbol],
      isStateContribution: false,
      allowUnitPrice: true,
    }),
  );
  const targetBySymbol = new Map(targets.map((slice) => [slice.symbol, slice]));
  const closes: BesContractRebalanceCloseLeg[] = [];
  const updates: BesContractRebalanceUpdateLeg[] = [];
  const consumed = new Set<string>();

  for (const pos of input.existingPositions) {
    if (pos.contractId !== input.contract.id || pos.isBesStateContribution) {
      continue;
    }
    const symbol = requireSymbolOrId(pos.symbol, "Mevcut fon").toUpperCase();
    const qty = requirePositiveDecimal(pos.quantity, `${symbol} pay adedi`);
    const previousQuantity = formatScale(qty, BES_SHARE_SCALE);
    const target = targetBySymbol.get(symbol);
    if (!target) {
      closes.push({
        id: requireSymbolOrId(pos.id, "Pozisyon kimliği"),
        contractId: input.contract.id,
        symbol,
        name: pos.name?.trim() || symbol,
        previousQuantity,
      });
      continue;
    }
    consumed.add(symbol);
    updates.push({
      ...target,
      id: requireSymbolOrId(pos.id, "Pozisyon kimliği"),
      previousQuantity,
    });
  }
  const opens = targets.filter((slice) => !consumed.has(slice.symbol));
  return {
    contractId: input.contract.id,
    tradeDate,
    totalBalanceTry: formatScale(total, BES_MONEY_SCALE),
    targets,
    closes,
    updates,
    opens,
    allocatedTotalTry: formatScale(total, BES_MONEY_SCALE),
  };
}
