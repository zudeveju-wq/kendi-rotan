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

/**
 * Bir BES sözleşmesinin yetkili portföyünü belirler:
 * 1) `contract.portfolioId` tanımlıysa (ve portföy listesi verildiyse mevcutsa) onu kullanır.
 * 2) Aksi halde sözleşmeye bağlı katılımcı fonlarının çoğunluk/ilk portföyünü miras alır.
 * 3) Son çare olarak mevcut DK kaydının portföyünü korur.
 */
export function resolveBesContractPortfolioId(
  contract: Pick<BesContract, "id" | "portfolioId"> | undefined,
  holdings: readonly HoldingRecord[],
  validPortfolioIds?: ReadonlySet<string>,
  existingStatePortfolioId?: string,
): string | undefined {
  const isAllowed = (id: string | undefined): id is string =>
    Boolean(id && id.trim().length > 0 && (!validPortfolioIds || validPortfolioIds.has(id.trim())));

  if (contract && isAllowed(contract.portfolioId)) {
    return contract.portfolioId.trim();
  }
  if (contract) {
    const counts = new Map<string, number>();
    for (const h of holdings) {
      if (
        h.besContractId === contract.id &&
        isBesHolding(h) &&
        !h.isBesStateContribution &&
        isAllowed(h.portfolioId)
      ) {
        const pid = h.portfolioId.trim();
        counts.set(pid, (counts.get(pid) ?? 0) + 1);
      }
    }
    let bestId: string | undefined;
    let bestCount = -1;
    for (const [pid, count] of counts.entries()) {
      if (count > bestCount || (count === bestCount && (!bestId || pid < bestId))) {
        bestId = pid;
        bestCount = count;
      }
    }
    if (bestId) return bestId;
  }
  return isAllowed(existingStatePortfolioId) ? existingStatePortfolioId.trim() : undefined;
}

/**
 * Sözleşmesine bağlı Devlet Katkısı (BES-DK vb.) kayıtlarının portföyünü
 * deterministik şekilde sözleşmenin yetkili portföyüne onarır.
 */
export function repairBesStateContributionPortfolios(
  holdings: readonly HoldingRecord[],
  contracts: readonly BesContract[] | undefined,
  portfolios?: ReadonlyArray<{ id: string }>,
): HoldingRecord[] {
  if (!contracts || contracts.length === 0 || holdings.length === 0) {
    return holdings.slice();
  }
  const byId = new Map(contracts.map((c) => [c.id, c]));
  const validPortfolioIds =
    portfolios && portfolios.length > 0 ? new Set(portfolios.map((p) => p.id)) : undefined;

  let changed = false;
  const repaired = holdings.map((h) => {
    if (!h.besContractId || !isBesHolding(h) || !h.isBesStateContribution) {
      return h;
    }
    const contract = byId.get(h.besContractId);
    if (!contract) return h;
    const targetPortfolioId = resolveBesContractPortfolioId(
      contract,
      holdings,
      validPortfolioIds,
      h.portfolioId,
    );
    if (!targetPortfolioId || h.portfolioId === targetPortfolioId) {
      return h;
    }
    changed = true;
    return { ...h, portfolioId: targetPortfolioId };
  });
  return changed ? repaired : holdings.slice();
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

  const validPortfolioIds =
    state.portfolios && state.portfolios.length > 0
      ? new Set(state.portfolios.map((p) => p.id))
      : undefined;
  const inheritedPortfolioId = resolveBesContractPortfolioId(
    contract,
    state.holdings,
    validPortfolioIds,
    existingStateHolding?.portfolioId,
  );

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
    ...(inheritedPortfolioId ? { portfolioId: inheritedPortfolioId } : {}),
  };

  return {
    ...state,
    besContracts: nextContracts,
    holdings: [...nonStateHoldings, nextStateHolding],
  };
}
