import Decimal from "decimal.js";
import {
  createAssetHolding,
  isBesHolding,
  type BesContract,
  type BesContractSlice,
  type BesStateContributionMode,
  type DecimalInput,
} from "@/core/finance";
import { BES_MONEY_SCALE, BES_SHARE_SCALE } from "@/core/finance/besAllocationBasket";
import { requireNonNegativeDecimal, requirePositiveDecimal } from "@/core/finance/trValidation";
import type { StoredAppState } from "./portfolioStoreDefaults";
import type { HoldingRecord } from "./recordTypes";

function money(raw: Decimal | string): string {
  return new Decimal(raw)
    .toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP)
    .toFixed(BES_MONEY_SCALE);
}

function share(raw: Decimal | string): string {
  return new Decimal(raw)
    .toDecimalPlaces(BES_SHARE_SCALE, Decimal.ROUND_HALF_UP)
    .toFixed(BES_SHARE_SCALE);
}

function parseOptionalPositive(raw: DecimalInput | null | undefined): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const text = String(raw).trim();
  if (!text) return undefined;
  const dec = requireNonNegativeDecimal(raw, "BES tutarı");
  return dec.gt(0) ? money(dec) : undefined;
}

export function applyParticipantPrincipalCostToHoldings(
  holdings: readonly HoldingRecord[],
  contractId: string,
  participantPrincipalTry: DecimalInput | null | undefined,
): HoldingRecord[] {
  const principal = parseOptionalPositive(participantPrincipalTry);
  if (!principal) {
    return holdings.slice();
  }
  const targetIndices: number[] = [];
  let totalMarket = new Decimal(0);
  holdings.forEach((h, idx) => {
    if (isBesHolding(h) && h.besContractId === contractId && !h.isBesStateContribution) {
      const val = new Decimal(h.marketValueTry);
      if (val.gt(0)) {
        targetIndices.push(idx);
        totalMarket = totalMarket.plus(val);
      }
    }
  });
  if (targetIndices.length === 0 || totalMarket.lte(0)) {
    return holdings.slice();
  }
  const out = holdings.slice();
  let remaining = new Decimal(principal);
  targetIndices.forEach((holdingIdx, pos) => {
    const h = out[holdingIdx];
    const partCost =
      pos === targetIndices.length - 1
        ? remaining
        : Decimal.min(
            remaining,
            new Decimal(principal)
              .mul(h.marketValueTry)
              .div(totalMarket)
              .toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP),
          );
    remaining = remaining.minus(partCost);
    out[holdingIdx] = { ...h, costTry: money(partCost) };
  });
  return out;
}

export function patchContractMetadata(
  contracts: readonly BesContract[],
  contractId: string,
  patch: {
    participantPrincipalTry?: DecimalInput | null;
    statePrincipalTry?: DecimalInput | null;
    stateContributionMode?: BesStateContributionMode;
    stateSymbol?: string | null;
  },
): BesContract[] {
  return contracts.map((c) => {
    if (c.id !== contractId) return c;
    const next: BesContract = { ...c };
    if (patch.participantPrincipalTry !== undefined) {
      const parsed = parseOptionalPositive(patch.participantPrincipalTry);
      if (parsed) next.participantPrincipalTry = parsed;
      else delete next.participantPrincipalTry;
    }
    if (patch.statePrincipalTry !== undefined) {
      const parsed = parseOptionalPositive(patch.statePrincipalTry);
      if (parsed) next.statePrincipalTry = parsed;
      else delete next.statePrincipalTry;
    }
    if (patch.stateContributionMode !== undefined) {
      next.stateContributionMode = patch.stateContributionMode;
    }
    if (patch.stateSymbol !== undefined) {
      const cleaned = patch.stateSymbol?.trim().toUpperCase();
      if (cleaned) next.stateSymbol = cleaned;
      else delete next.stateSymbol;
    }
    return next;
  });
}

export interface BesStateContributionUpdateInput {
  contractId: string;
  asOfDate: string;
  stateContributionBalanceTry: DecimalInput;
  statePrincipalTry?: DecimalInput | null;
  trackWithBefas?: boolean;
  stateSymbol?: string | null;
  unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
  fundNamesBySymbol?: Record<string, string>;
}

export function applyBesContractStateContributionUpdateToState(
  state: StoredAppState,
  input: BesStateContributionUpdateInput,
): StoredAppState {
  const contracts = state.besContracts ?? [];
  const contract = contracts.find((item) => item.id === input.contractId);
  if (!contract) {
    throw new Error("BES sözleşmesi bulunamadı.");
  }

  const stateAmount = requireNonNegativeDecimal(
    input.stateContributionBalanceTry,
    "Devlet katkısı bakiyesi",
  ).toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP);

  const trackWithBefas = input.trackWithBefas ?? contract.stateContributionMode === "FUND_UNIT";
  const requestedSymbol =
    input.stateSymbol !== undefined
      ? input.stateSymbol?.trim().toUpperCase() || undefined
      : contract.stateSymbol?.trim().toUpperCase() || undefined;

  const nextMode: BesStateContributionMode =
    trackWithBefas && requestedSymbol ? "FUND_UNIT" : "AMOUNT_ONLY";
  const nextContracts = patchContractMetadata(contracts, contract.id, {
    statePrincipalTry: input.statePrincipalTry,
    stateContributionMode: nextMode,
    stateSymbol: trackWithBefas ? (requestedSymbol ?? null) : null,
  });

  const nonStateHoldings = state.holdings.filter(
    (h) => !(h.besContractId === contract.id && isBesHolding(h) && h.isBesStateContribution),
  );

  if (stateAmount.lte(0)) {
    return { ...state, besContracts: nextContracts, holdings: nonStateHoldings };
  }

  const rawPrice = requestedSymbol ? input.unitPricesBySymbol?.[requestedSymbol] : undefined;
  const hasPrice =
    nextMode === "FUND_UNIT" &&
    Boolean(requestedSymbol) &&
    rawPrice !== undefined &&
    rawPrice !== null &&
    String(rawPrice).trim().length > 0;

  const unitPrice = hasPrice
    ? requirePositiveDecimal(rawPrice as DecimalInput, `${requestedSymbol} birim fiyatı`).toDecimalPlaces(
        BES_SHARE_SCALE,
        Decimal.ROUND_HALF_UP,
      )
    : stateAmount;
  const effectiveSymbol = hasPrice && requestedSymbol ? requestedSymbol : "BES-DK";
  const shareQuantity = hasPrice
    ? share(stateAmount.div(unitPrice))
    : "1.000000";

  const stateCost = parseOptionalPositive(input.statePrincipalTry) ?? money(stateAmount);
  const existingStateHolding = state.holdings.find(
    (h) =>
      h.besContractId === contract.id &&
      isBesHolding(h) &&
      h.isBesStateContribution &&
      h.symbol.trim().toUpperCase() === effectiveSymbol,
  );

  const slice: BesContractSlice = {
    contractId: contract.id,
    symbol: effectiveSymbol,
    name:
      input.fundNamesBySymbol?.[effectiveSymbol]?.trim() ||
      existingStateHolding?.name ||
      `${contract.label} Devlet Katkısı`,
    weightPercent: "100.00",
    amountTry: money(stateAmount),
    unitPrice: share(unitPrice),
    shareQuantity,
    isStateContribution: true,
    valuationMode: hasPrice ? "UNIT_PRICE" : "AMOUNT_FALLBACK",
  };

  const validated = createAssetHolding({
    id: existingStateHolding?.id ?? `besc-dk-${contract.id}-${Date.now().toString(36)}`,
    symbol: slice.symbol,
    name: slice.name,
    assetClass: "FUND",
    subType: "EMEKLILIK",
    currency: "TRY",
    quantity: slice.shareQuantity,
    marketValueTry: slice.amountTry,
    costTry: stateCost,
  });

  const nextStateHolding: HoldingRecord = {
    id: validated.id,
    symbol: validated.symbol,
    name: validated.name,
    assetClass: validated.assetClass,
    subType: validated.subType,
    currency: validated.currency,
    quantity: share(slice.shareQuantity),
    marketValueTry: money(slice.amountTry),
    costTry: stateCost,
    unitPrice: slice.unitPrice,
    tradeDate: input.asOfDate,
    priceSource: existingStateHolding?.priceSource ?? validated.priceSource,
    priceAsOf: existingStateHolding?.priceAsOf,
    staleSince: existingStateHolding?.staleSince,
    lastError: existingStateHolding?.lastError,
    isBesStateContribution: true,
    besContractId: contract.id,
  };

  return {
    ...state,
    besContracts: nextContracts,
    holdings: [...nonStateHoldings, nextStateHolding],
  };
}
