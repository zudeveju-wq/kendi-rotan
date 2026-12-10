import Decimal from "decimal.js";
import type { AssetClass, AssetSubType } from "./assetClasses";
import { calculateContractVesting, type BesContract } from "./besContractEngine";
import {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  BES_2026_ANNUAL_STATE_MATCH_CAP,
  BES_2026_MONTHLY_GROSS_MIN_WAGE,
  BES_STATE_MATCH_RATE,
  getBesVestingRate,
} from "./besEngine";

export {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  BES_2026_ANNUAL_STATE_MATCH_CAP,
  BES_2026_MONTHLY_GROSS_MIN_WAGE,
  BES_STATE_MATCH_RATE,
};
import type { DecimalInput } from "./index";
import { formatScale, requireNonNegativeDecimal } from "./trValidation";
import type { NumericString } from "./types";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

/**
 * Turkiye BEFAS (Bireysel Emeklilik) sisteminde yaygin Devlet Katkisi EYF kodlari.
 * Kullanici acikca isBesStateContribution belirtmezse kod veya fon adi uzerinden otomatik taninir.
 */
export const BEFAS_STATE_CONTRIBUTION_CODES = new Set<string>([
  "GHK", // Garanti Emeklilik Katki EYF
  "GEK", // Garanti Emeklilik Katilim Devlet Katkisi EYF
  "AEK", // Anadolu Hayat Emeklilik Katki EYF
  "AGK", // AgeSA Hayat ve Emeklilik Katki EYF
  "AHK", // AgeSA / Allianz Katki EYF
  "ALK", // Allianz Hayat ve Emeklilik Katki EYF
  "AMK", // Allianz Yasam Katki EYF
  "ANK", // Anadolu Hayat Katilim Katki EYF
  "BHK", // Bereket Emeklilik Katki EYF
  "FEK", // Fiba Emeklilik Katki EYF
  "HEK", // HDI Fiba / Halk Emeklilik Katki EYF
  "KEK", // Katilim Emeklilik Katki EYF
  "MHK", // MetLife Emeklilik Katki EYF
  "NEK", // NN Hayat ve Emeklilik Katki EYF
  "TEK", // Turkiye Hayat ve Emeklilik Katki EYF
  "VEK", // Turkiye Hayat Katilim Katki EYF
  "ZHK", // Ziraat / Turkiye Hayat Katki EYF
  "GJK", // Garanti Emeklilik Katilim Katki EYF
  "VHK", // Vakif Emeklilik Katki EYF
  "AKK", // Aksa / AgeSA Katilim Katki EYF
  "HKK", // Halk Emeklilik Katilim Katki EYF
  "ZKK", // Ziraat Emeklilik Katilim Katki EYF
]);

export interface BesHoldingLike {
  id: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  marketValueTry: DecimalInput;
  costTry?: DecimalInput;
  isBesStateContribution?: boolean;
  besContractId?: string;
}

export interface BesStateFundBreakdownItem {
  id: string;
  symbol: string;
  name: string;
  grossValueTry: NumericString;
  vestedValueTry: NumericString;
  unvestedValueTry: NumericString;
}

export interface BesNetWorthBreakdown {
  grossPortfolioTry: NumericString;
  netVestedPortfolioTry: NumericString;
  besPersonalFundsTry: NumericString;
  besPersonalCostTry: NumericString;
  stateContributionGrossTry: NumericString;
  vestingRate: NumericString;
  vestingRatePct: NumericString;
  vestedStateContributionTry: NumericString;
  unvestedStateContributionTry: NumericString;
  hasBesHoldings: boolean;
  hasStateContributionFunds: boolean;
  stateContributionHoldings: BesStateFundBreakdownItem[];
}

function foldTurkish(text: string): string {
  return text
    .trim()
    .replace(/[çÇ]/g, "c")
    .replace(/[ğĞ]/g, "g")
    .replace(/[ıİ]/g, "i")
    .replace(/[öÖ]/g, "o")
    .replace(/[şŞ]/g, "s")
    .replace(/[üÜ]/g, "u")
    .toLowerCase();
}

/**
 * Verilen varligin BES / BEFAS kapsaminda olup olmadigini belirler.
 */
export function isBesHolding(holding: Pick<BesHoldingLike, "assetClass" | "subType">): boolean {
  return (
    (holding.assetClass === "FUND" && holding.subType === "EMEKLILIK") ||
    (holding.assetClass === "TL_CASH" && holding.subType === "BES")
  );
}

/**
 * Verilen varligin BEFAS Devlet Katkisi fonu (GHK, GEK vb.) olup olmadigini tespit eder.
 */
export function isBefasStateContributionFund(
  holding: Pick<BesHoldingLike, "symbol" | "name" | "assetClass" | "subType" | "isBesStateContribution">,
): boolean {
  if (holding.isBesStateContribution !== undefined) {
    return holding.isBesStateContribution;
  }
  const normalizedSymbol = holding.symbol.trim().toUpperCase();
  if (BEFAS_STATE_CONTRIBUTION_CODES.has(normalizedSymbol)) {
    return holding.assetClass === "FUND" || isBesHolding(holding);
  }
  if (!isBesHolding(holding)) {
    return false;
  }
  const foldedName = foldTurkish(holding.name);
  return (
    foldedName.includes("devlet katki") ||
    foldedName.includes("katki eyf") ||
    foldedName.includes("katki emeklilik") ||
    foldedName.includes("katki fonu")
  );
}

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function resolveStateVestingRate(
  holding: BesHoldingLike,
  contracts: readonly BesContract[],
  asOfDate: string,
  fallbackRate: Decimal,
): Decimal {
  const contractId = holding.besContractId?.trim();
  if (!contractId) {
    return fallbackRate;
  }
  const contract = contracts.find((item) => item.id === contractId);
  if (!contract) {
    return fallbackRate;
  }
  const vesting = calculateContractVesting({
    startDate: contract.startDate,
    asOfDate,
    retirementEligible: contract.retirementEligible,
  });
  return new Decimal(vesting.vestingRate);
}

function headlineVestingRate(
  rates: ReadonlyArray<Decimal>,
  fallbackRate: Decimal,
  gross: Decimal,
  vested: Decimal,
): Decimal {
  const first = rates[0];
  if (!first) {
    return fallbackRate;
  }
  if (rates.every((rate) => rate.eq(first))) {
    return first;
  }
  return gross.gt(ZERO) ? vested.div(gross) : first;
}

/**
 * Portfoydeki BEFAS devlet katkisi fonlarini hak edis (vesting) oranina gore ayristirir.
 * Eslesen BES sozlesmesi varsa oran ay bazli sozlesme suresinden, yoksa yearsInSystem varsayilanindan gelir.
 */
export function calculateBesNetWorthBreakdown(
  holdings: ReadonlyArray<BesHoldingLike>,
  options: {
    tenureYears?: DecimalInput;
    isRetired?: boolean;
    besContracts?: readonly BesContract[];
    asOfDate?: string;
  } = {},
): BesNetWorthBreakdown {
  const fallbackRate = new Decimal(
    getBesVestingRate(options.tenureYears ?? "0", options.isRetired ?? false),
  );
  const contracts = options.besContracts ?? [];
  const asOfDate = options.asOfDate ?? todayIsoDate();

  let grossPortfolio = ZERO;
  let besPersonalFunds = ZERO;
  let besPersonalCost = ZERO;
  let stateContributionGross = ZERO;
  let vestedState = ZERO;
  let unvestedState = ZERO;
  let hasBesHoldings = false;
  const appliedRates: Decimal[] = [];

  const stateContributionHoldings: BesStateFundBreakdownItem[] = [];

  for (const h of holdings) {
    const val = requireNonNegativeDecimal(h.marketValueTry, "Piyasa degeri");
    const cost =
      h.costTry !== undefined ? requireNonNegativeDecimal(h.costTry, "Maliyet") : ZERO;
    grossPortfolio = grossPortfolio.plus(val);

    if (isBefasStateContributionFund(h)) {
      hasBesHoldings = true;
      stateContributionGross = stateContributionGross.plus(val);
      const rate = resolveStateVestingRate(h, contracts, asOfDate, fallbackRate);
      appliedRates.push(rate);
      const vested = val.mul(rate);
      const unvested = val.minus(vested);
      vestedState = vestedState.plus(vested);
      unvestedState = unvestedState.plus(unvested);
      stateContributionHoldings.push({
        id: h.id,
        symbol: h.symbol.trim().toUpperCase(),
        name: h.name,
        grossValueTry: formatScale(val, 2),
        vestedValueTry: formatScale(vested, 2),
        unvestedValueTry: formatScale(unvested, 2),
      });
    } else if (isBesHolding(h)) {
      hasBesHoldings = true;
      besPersonalFunds = besPersonalFunds.plus(val);
      besPersonalCost = besPersonalCost.plus(cost);
    }
  }

  const vestingRate = headlineVestingRate(
    appliedRates,
    fallbackRate,
    stateContributionGross,
    vestedState,
  );
  const netVestedPortfolio = Decimal.max(ZERO, grossPortfolio.minus(unvestedState));

  return {
    grossPortfolioTry: formatScale(grossPortfolio, 2),
    netVestedPortfolioTry: formatScale(netVestedPortfolio, 2),
    besPersonalFundsTry: formatScale(besPersonalFunds, 2),
    besPersonalCostTry: formatScale(besPersonalCost, 2),
    stateContributionGrossTry: formatScale(stateContributionGross, 2),
    vestingRate: formatScale(vestingRate, 2),
    vestingRatePct: formatScale(vestingRate.mul(HUNDRED), 2),
    vestedStateContributionTry: formatScale(vestedState, 2),
    unvestedStateContributionTry: formatScale(unvestedState, 2),
    hasBesHoldings,
    hasStateContributionFunds: stateContributionHoldings.length > 0,
    stateContributionHoldings,
  };
}
