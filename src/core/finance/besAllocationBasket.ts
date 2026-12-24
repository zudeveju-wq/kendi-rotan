import Decimal from "decimal.js";
import type { AssetClass, AssetSubType } from "./assetClasses";
import { getBesStateMatchRateForDate } from "./besYearRules";
import { parseFiniteDecimal } from "./fireEngine";
import type { DecimalInput } from "./index";
import { formatScale, requireIsoDate, requirePositiveDecimal, requireSymbolOrId } from "./trValidation";
import type { CurrencyCode, NumericString } from "./types";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export const BES_MONEY_SCALE = 2;
export const BES_SHARE_SCALE = 6;

export interface BesAllocationFundInput {
  symbol: string;
  name?: string;
  weightPercent: DecimalInput;
  unitPrice: DecimalInput;
  priceDate?: string;
}

export interface BesStateContributionInput {
  symbol: string;
  name?: string;
  unitPrice: DecimalInput;
  priceDate?: string;
}

export interface BesMonthlyContributionInput {
  contributionDate: string;
  katkiTL: DecimalInput;
  funds: ReadonlyArray<BesAllocationFundInput>;
  includeStateContribution?: boolean;
  stateContribution?: BesStateContributionInput;
}

export interface BesAllocationSlice {
  symbol: string;
  name: string;
  weightPercent: NumericString;
  amountTry: NumericString;
  unitPrice: NumericString;
  priceDate: string | null;
  shareQuantity: NumericString;
  isStateContribution: boolean;
}

export interface BesMonthlyContributionPlan {
  contributionDate: string;
  katkiTL: NumericString;
  stateMatchRate: NumericString;
  stateMatchTry: NumericString;
  participantTotalTry: NumericString;
  lines: BesAllocationSlice[];
  stateContributionLine: BesAllocationSlice | null;
}

export interface BesExistingFundPosition {
  id: string;
  symbol: string;
  name?: string;
  quantity: DecimalInput;
}

export interface BesRebalanceInput {
  tradeDate: string;
  toplamMevcutBirikimTL: DecimalInput;
  funds: ReadonlyArray<BesAllocationFundInput>;
  existingPositions?: ReadonlyArray<BesExistingFundPosition>;
}

export interface BesRebalanceCloseLeg {
  id: string;
  symbol: string;
  name: string;
  previousQuantity: NumericString;
  closeQuantity: NumericString;
  remainingQuantity: NumericString;
}

export interface BesRebalanceUpdateLeg extends BesAllocationSlice {
  id: string;
  previousQuantity: NumericString;
}

export interface BesRebalancePlan {
  tradeDate: string;
  toplamMevcutBirikimTL: NumericString;
  targets: BesAllocationSlice[];
  closes: BesRebalanceCloseLeg[];
  updates: BesRebalanceUpdateLeg[];
  opens: BesAllocationSlice[];
  allocatedTotalTry: NumericString;
}

export interface BesSuggestedTrade {
  holdingId?: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType: AssetSubType;
  currency: CurrencyCode;
  side: "buy";
  tradeDate: string;
  quantity: NumericString;
  unitPrice: NumericString;
  amountTry: NumericString;
  isStateContribution: boolean;
  note: string;
}

export interface BesWeightSummary {
  totalPercent: NumericString;
  isHundred: boolean;
}

interface PreparedFund {
  symbol: string;
  name: string;
  weight: Decimal;
  unitPrice: Decimal;
  priceDate: string | null;
}

function rejectLooseNumber(value: DecimalInput, label: string): void {
  if (typeof value === "number") {
    throw new Error(`${label} metin olarak girilmelidir.`);
  }
}

function readMoney(value: DecimalInput, label: string): Decimal {
  rejectLooseNumber(value, label);
  return requirePositiveDecimal(value, label).toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP);
}

function readUnitPrice(value: DecimalInput, label: string): Decimal {
  rejectLooseNumber(value, label);
  return requirePositiveDecimal(value, label).toDecimalPlaces(BES_SHARE_SCALE, Decimal.ROUND_HALF_UP);
}

function readWeight(value: DecimalInput, label: string): Decimal {
  rejectLooseNumber(value, label);
  const parsed = parseFiniteDecimal(value, label);
  if (parsed.lte(ZERO) || parsed.gt(HUNDRED)) {
    throw new Error(`${label} (0, 100] aralığında olmalıdır.`);
  }
  return parsed;
}

function normalizeSymbol(raw: string, label: string): string {
  return requireSymbolOrId(raw, label).toUpperCase();
}

export function summarizeBesWeights(weights: ReadonlyArray<DecimalInput>): BesWeightSummary {
  let sum = ZERO;
  for (let index = 0; index < weights.length; index += 1) {
    const label = `Fon ${index + 1} yüzdesi`;
    rejectLooseNumber(weights[index], label);
    const parsed = parseFiniteDecimal(weights[index], label);
    if (parsed.isNegative()) {
      throw new Error(`${label} negatif olamaz.`);
    }
    sum = sum.plus(parsed);
  }
  return {
    totalPercent: formatScale(sum, BES_MONEY_SCALE),
    isHundred: sum.eq(HUNDRED),
  };
}

/** adet = tutar / birimFiyat, 6 ondalık, ROUND_HALF_UP. */
export function calculateShareQuantityFromTryAmount(
  amountTry: DecimalInput,
  unitPrice: DecimalInput,
): NumericString {
  const amount = readMoney(amountTry, "Tutar");
  const price = readUnitPrice(unitPrice, "Birim fiyat");
  return formatScale(amount.div(price), BES_SHARE_SCALE);
}

function shareQuantityForSlice(amount: Decimal, unitPrice: Decimal): NumericString {
  if (amount.isZero()) {
    return formatScale(ZERO, BES_SHARE_SCALE);
  }
  return calculateShareQuantityFromTryAmount(amount, unitPrice);
}

function prepareFunds(funds: ReadonlyArray<BesAllocationFundInput>): PreparedFund[] {
  if (!Array.isArray(funds) || funds.length === 0) {
    throw new Error("En az bir BES fonu girilmelidir.");
  }
  const seen = new Set<string>();
  const prepared: PreparedFund[] = [];
  for (let index = 0; index < funds.length; index += 1) {
    const fund = funds[index];
    const symbol = normalizeSymbol(fund.symbol, `Fon ${index + 1} sembolü`);
    if (seen.has(symbol)) {
      throw new Error(`BES fonu tekrar edemez: ${symbol}.`);
    }
    seen.add(symbol);
    const priceDate = fund.priceDate
      ? requireIsoDate(fund.priceDate, `${symbol} fiyat tarihi`)
      : null;
    prepared.push({
      symbol,
      name: fund.name?.trim() || symbol,
      weight: readWeight(fund.weightPercent, `${symbol} yüzdesi`),
      unitPrice: readUnitPrice(fund.unitPrice, `${symbol} birim fiyatı`),
      priceDate,
    });
  }
  const summary = summarizeBesWeights(prepared.map((fund) => fund.weight));
  if (!summary.isHundred) {
    throw new Error(`BES fon dağılımı toplamı %100 olmalıdır (şu an %${summary.totalPercent}).`);
  }
  return prepared;
}

/** Ara tutarlar 2 ondalığa yuvarlanır; kuruş farkı son fona eklenir. */
function allocateTry(total: Decimal, weights: Decimal[]): Decimal[] {
  let remaining = total;
  const amounts: Decimal[] = [];
  for (let index = 0; index < weights.length; index += 1) {
    if (index === weights.length - 1) {
      amounts.push(remaining);
      break;
    }
    let part = total.mul(weights[index]).div(HUNDRED).toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP);
    if (part.gt(remaining)) {
      part = remaining;
    }
    amounts.push(part);
    remaining = remaining.minus(part);
  }
  const allocated = amounts.reduce((sum, amount) => sum.plus(amount), ZERO);
  if (!allocated.eq(total) || amounts.some((amount) => amount.isNegative())) {
    throw new Error("Kuruş dağıtımı girilen tutarla eşleşmedi.");
  }
  return amounts;
}

function toSlice(fund: PreparedFund, amount: Decimal, isStateContribution: boolean): BesAllocationSlice {
  return {
    symbol: fund.symbol,
    name: fund.name,
    weightPercent: formatScale(fund.weight, BES_MONEY_SCALE),
    amountTry: formatScale(amount, BES_MONEY_SCALE),
    unitPrice: formatScale(fund.unitPrice, BES_SHARE_SCALE),
    priceDate: fund.priceDate,
    shareQuantity: shareQuantityForSlice(amount, fund.unitPrice),
    isStateContribution,
  };
}

function buildStateLine(
  katki: Decimal,
  funds: ReadonlyArray<PreparedFund>,
  state: BesStateContributionInput | undefined,
  matchRate: Decimal,
): BesAllocationSlice | null {
  if (!state) {
    throw new Error("Devlet katkısı için fon sembolü ve birim fiyatı girilmelidir.");
  }
  const symbol = normalizeSymbol(state.symbol, "Devlet katkısı fonu");
  if (funds.some((fund) => fund.symbol === symbol)) {
    throw new Error("Devlet katkısı fonu dağılım listesinde tekrar edemez.");
  }
  const amount = katki.mul(matchRate).toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP);
  const priceDate = state.priceDate ? requireIsoDate(state.priceDate, "Devlet katkısı fiyat tarihi") : null;
  return toSlice(
    {
      symbol,
      name: state.name?.trim() || symbol,
      weight: matchRate.mul(HUNDRED),
      unitPrice: readUnitPrice(state.unitPrice, "Devlet katkısı birim fiyatı"),
      priceDate,
    },
    amount,
    true,
  );
}

export function calculateMonthlyBesContribution(
  input: BesMonthlyContributionInput,
): BesMonthlyContributionPlan {
  const contributionDate = requireIsoDate(input.contributionDate, "Katkı tarihi");
  const stateMatchRate = getBesStateMatchRateForDate(contributionDate);
  const matchRate = new Decimal(stateMatchRate);
  const katki = readMoney(input.katkiTL, "Katkı tutarı");
  const funds = prepareFunds(input.funds);
  const amounts = allocateTry(katki, funds.map((fund) => fund.weight));
  const lines = funds.map((fund, index) => toSlice(fund, amounts[index], false));
  const participantTotal = lines.reduce((sum, line) => sum.plus(new Decimal(line.amountTry)), ZERO);
  if (!participantTotal.eq(katki)) {
    throw new Error("Katkı dağıtımı kuruş mutabakatını sağlamadı.");
  }
  const stateContributionLine = input.includeStateContribution
    ? buildStateLine(katki, funds, input.stateContribution, matchRate)
    : null;
  return {
    contributionDate,
    katkiTL: formatScale(katki, BES_MONEY_SCALE),
    stateMatchRate,
    stateMatchTry: formatScale(stateContributionLine ? new Decimal(stateContributionLine.amountTry) : ZERO, BES_MONEY_SCALE),
    participantTotalTry: formatScale(participantTotal, BES_MONEY_SCALE),
    lines,
    stateContributionLine,
  };
}

export function buildBesContributionBuys(plan: BesMonthlyContributionPlan): BesSuggestedTrade[] {
  const slices = plan.stateContributionLine
    ? [...plan.lines, plan.stateContributionLine]
    : plan.lines;
  return slices
    .filter((slice) => new Decimal(slice.amountTry).gt(ZERO))
    .map((slice) => ({
      symbol: slice.symbol,
      name: slice.name,
      assetClass: "FUND",
      subType: "EMEKLILIK",
      currency: "TRY",
      side: "buy",
      tradeDate: plan.contributionDate,
      quantity: slice.shareQuantity,
      unitPrice: slice.unitPrice,
      amountTry: slice.amountTry,
      isStateContribution: slice.isStateContribution,
      note: slice.isStateContribution ? "BES devlet katkısı" : "BES aylık katkı",
    }));
}

export function calculateBesRebalance(input: BesRebalanceInput): BesRebalancePlan {
  const tradeDate = requireIsoDate(input.tradeDate, "Rebalance tarihi");
  const total = readMoney(input.toplamMevcutBirikimTL, "Toplam BES bakiyesi");
  const funds = prepareFunds(input.funds);
  const amounts = allocateTry(total, funds.map((fund) => fund.weight));
  const targets = funds.map((fund, index) => toSlice(fund, amounts[index], false));
  const targetBySymbol = new Map(targets.map((slice) => [slice.symbol, slice]));
  const existing = input.existingPositions ?? [];
  const seenIds = new Set<string>();
  const seenSymbols = new Set<string>();
  const closes: BesRebalanceCloseLeg[] = [];
  const updates: BesRebalanceUpdateLeg[] = [];
  const consumed = new Set<string>();

  for (let index = 0; index < existing.length; index += 1) {
    const position = existing[index];
    const id = requireSymbolOrId(position.id, "Pozisyon kimliği");
    if (seenIds.has(id)) {
      throw new Error("Mevcut BES pozisyon kimliği tekrar edemez.");
    }
    seenIds.add(id);
    const symbol = normalizeSymbol(position.symbol, "Mevcut fon");
    if (seenSymbols.has(symbol)) {
      throw new Error(`Mevcut BES fonu tekrar edemez: ${symbol}.`);
    }
    seenSymbols.add(symbol);
    rejectLooseNumber(position.quantity, `${symbol} pay adedi`);
    const quantity = requirePositiveDecimal(position.quantity, `${symbol} pay adedi`);
    const previousQuantity = formatScale(quantity, BES_SHARE_SCALE);
    const target = targetBySymbol.get(symbol);
    if (!target) {
      closes.push({
        id,
        symbol,
        name: position.name?.trim() || symbol,
        previousQuantity,
        closeQuantity: previousQuantity,
        remainingQuantity: formatScale(ZERO, BES_SHARE_SCALE),
      });
      continue;
    }
    consumed.add(symbol);
    updates.push({ ...target, id, previousQuantity });
  }

  const opens = targets.filter((slice) => !consumed.has(slice.symbol));
  const allocated = targets.reduce((sum, slice) => sum.plus(new Decimal(slice.amountTry)), ZERO);
  if (!allocated.eq(total)) {
    throw new Error("Rebalance dağıtımı kuruş mutabakatını sağlamadı.");
  }
  return {
    tradeDate,
    toplamMevcutBirikimTL: formatScale(total, BES_MONEY_SCALE),
    targets,
    closes,
    updates,
    opens,
    allocatedTotalTry: formatScale(allocated, BES_MONEY_SCALE),
  };
}
