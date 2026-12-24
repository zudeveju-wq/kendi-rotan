import Decimal from "decimal.js";
import {
  calculateContractContributionPlan,
  calculateContractRebalancePlan,
  createAssetHolding,
  isBesHolding,
  settlePendingBesContribution,
  validateBesContractFunds,
  type BesAllocationChangeMode,
  type BesContract,
  type BesContractContributionPlan,
  type BesContractFundInput,
  type BesContractSlice,
  type DecimalInput,
} from "@/core/finance";
import { BES_MONEY_SCALE, BES_SHARE_SCALE } from "@/core/finance/besAllocationBasket";
import {
  applyBesContractStateContributionUpdateToState,
  applyParticipantPrincipalCostToHoldings,
  patchContractMetadata,
  resolveBesContractPortfolioId,
} from "./besStateContributionWrites";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { applyPortfolioTrade } from "./recordTrade";
import type { HoldingRecord } from "./recordTypes";

function money(raw: string): string {
  return new Decimal(raw).toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP).toFixed(BES_MONEY_SCALE);
}

function share(raw: string): string {
  return new Decimal(raw).toDecimalPlaces(BES_SHARE_SCALE, Decimal.ROUND_HALF_UP).toFixed(BES_SHARE_SCALE);
}

function isPositive(raw: string): boolean {
  try {
    return new Decimal(raw).gt(0);
  } catch {
    return false;
  }
}

function sameSymbol(left: string, right: string): boolean {
  return left.trim().toLocaleUpperCase("tr-TR") === right.trim().toLocaleUpperCase("tr-TR");
}

function nextId(prefix: string, index: number): string {
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 1000).toString(36);
  return `${prefix}-${time}-${rand}-${index}`;
}

function closeUnitPrice(holding: HoldingRecord): string {
  if (holding.unitPrice && isPositive(holding.unitPrice)) {
    return holding.unitPrice;
  }
  if (isPositive(holding.costTry) && isPositive(holding.quantity)) {
    return new Decimal(holding.costTry).div(holding.quantity).toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
  }
  return "1.00000000";
}

function findContractBesIndex(
  holdings: readonly HoldingRecord[],
  contractId: string,
  symbol: string,
  holdingId?: string,
): number {
  if (holdingId) {
    const byId = holdings.findIndex((item) => item.id === holdingId && item.besContractId === contractId);
    if (byId >= 0) {
      return byId;
    }
  }
  return holdings.findIndex(
    (item) => isBesHolding(item) && item.besContractId === contractId && sameSymbol(item.symbol, symbol),
  );
}

function stampContractHolding(
  input: {
    id: string;
    contractId: string;
    symbol: string;
    name: string;
    quantity: string;
    marketValueTry: string;
    costTry: string;
    unitPrice?: string;
    tradeDate?: string;
    isBesStateContribution: boolean;
    portfolioId?: string;
  },
  previous?: HoldingRecord,
): HoldingRecord {
  const validated = createAssetHolding({
    id: input.id,
    symbol: input.symbol,
    name: input.name.trim() || input.symbol,
    assetClass: "FUND",
    subType: "EMEKLILIK",
    currency: "TRY",
    quantity: input.quantity,
    marketValueTry: input.marketValueTry,
    costTry: input.costTry,
  });
  const portfolioId = input.portfolioId ?? previous?.portfolioId;
  return {
    id: previous?.id ?? validated.id,
    symbol: validated.symbol,
    name: validated.name,
    assetClass: validated.assetClass,
    subType: validated.subType,
    currency: validated.currency,
    quantity: share(input.quantity),
    marketValueTry: money(input.marketValueTry),
    costTry: money(input.costTry),
    unitPrice: input.unitPrice ?? previous?.unitPrice,
    tradeDate: input.tradeDate ?? previous?.tradeDate,
    priceSource: previous?.priceSource ?? validated.priceSource,
    priceAsOf: previous?.priceAsOf,
    staleSince: previous?.staleSince,
    lastError: previous?.lastError,
    isBesStateContribution: previous?.isBesStateContribution === true || input.isBesStateContribution,
    besContractId: input.contractId,
    ...(portfolioId ? { portfolioId } : {}),
  };
}

function upsertContractSlice(
  holdings: HoldingRecord[],
  slice: BesContractSlice,
  tradeDate: string,
  indexSeed: number,
  mode: "ADD" | "REPLACE",
  targetId?: string,
  portfolioId?: string,
): HoldingRecord[] {
  if (!isPositive(slice.shareQuantity) || !isPositive(slice.amountTry)) {
    return holdings;
  }
  const existingIndex = findContractBesIndex(holdings, slice.contractId, slice.symbol, targetId);
  if (existingIndex >= 0) {
    const existing = holdings[existingIndex];
    const nextQty =
      mode === "ADD"
        ? new Decimal(existing.quantity).plus(slice.shareQuantity).toFixed(BES_SHARE_SCALE)
        : slice.shareQuantity;
    const nextValue =
      mode === "ADD"
        ? new Decimal(existing.marketValueTry).plus(slice.amountTry).toFixed(BES_MONEY_SCALE)
        : slice.amountTry;
    const nextCost =
      mode === "ADD"
        ? new Decimal(existing.costTry).plus(slice.amountTry).toFixed(BES_MONEY_SCALE)
        : slice.amountTry;
    const next = stampContractHolding(
      {
        id: existing.id,
        contractId: slice.contractId,
        symbol: slice.symbol,
        name: slice.name || existing.name,
        quantity: nextQty,
        marketValueTry: nextValue,
        costTry: nextCost,
        unitPrice: slice.unitPrice,
        tradeDate,
        isBesStateContribution: slice.isStateContribution,
        portfolioId: portfolioId ?? existing.portfolioId,
      },
      existing,
    );
    const copy = holdings.slice();
    copy[existingIndex] = next;
    return copy;
  }
  return [
    ...holdings,
    stampContractHolding({
      id: targetId ?? nextId("besc", indexSeed),
      contractId: slice.contractId,
      symbol: slice.symbol,
      name: slice.name,
      quantity: slice.shareQuantity,
      marketValueTry: slice.amountTry,
      costTry: slice.amountTry,
      unitPrice: slice.unitPrice,
      tradeDate,
      isBesStateContribution: slice.isStateContribution,
      portfolioId,
    }),
  ];
}

export function applyBesContractContributionToState(
  state: StoredAppState,
  plan: BesContractContributionPlan,
  mode: "ADD" | "REPLACE" = "ADD",
): StoredAppState {
  const contract = (state.besContracts ?? []).find((c) => c.id === plan.contractId);
  const validIds = state.portfolios?.length ? new Set(state.portfolios.map((p) => p.id)) : undefined;
  const pid = resolveBesContractPortfolioId(contract, state.holdings, validIds);
  const slices = plan.stateContributionLine ? [...plan.lines, plan.stateContributionLine] : plan.lines;
  let holdings = state.holdings.slice();
  slices.forEach((slice, index) => {
    holdings = upsertContractSlice(holdings, slice, plan.contributionDate, index, mode, undefined, pid);
  });
  return { ...state, holdings };
}

export function applyBesContractOpeningBalanceToState(
  state: StoredAppState,
  input: {
    contract: BesContract;
    asOfDate: string;
    participantBalanceTry: DecimalInput;
    participantPrincipalTry?: DecimalInput | null;
    stateContributionBalanceTry?: DecimalInput;
    statePrincipalTry?: DecimalInput | null;
    trackStateWithBefas?: boolean;
    stateSymbol?: string | null;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
  },
): StoredAppState {
  const participantPlan = calculateContractContributionPlan({
    contract: input.contract,
    contributionDate: input.asOfDate,
    amountTry: input.participantBalanceTry,
    unitPricesBySymbol: input.unitPricesBySymbol,
    fundNamesBySymbol: input.fundNamesBySymbol,
    includeStateContribution: false,
  });
  let nextState = applyBesContractContributionToState(state, participantPlan, "REPLACE");
  if (input.participantPrincipalTry !== undefined) {
    nextState = {
      ...nextState,
      holdings: applyParticipantPrincipalCostToHoldings(
        nextState.holdings,
        input.contract.id,
        input.participantPrincipalTry,
      ),
      besContracts: patchContractMetadata(
        nextState.besContracts ?? [],
        input.contract.id,
        { participantPrincipalTry: input.participantPrincipalTry },
      ),
    };
  }
  if (input.stateContributionBalanceTry !== undefined) {
    nextState = applyBesContractStateContributionUpdateToState(nextState, {
      contractId: input.contract.id,
      asOfDate: input.asOfDate,
      stateContributionBalanceTry: input.stateContributionBalanceTry,
      statePrincipalTry: input.statePrincipalTry,
      trackWithBefas: input.trackStateWithBefas,
      stateSymbol: input.stateSymbol,
      unitPricesBySymbol: input.unitPricesBySymbol,
      fundNamesBySymbol: input.fundNamesBySymbol,
    });
  }
  return nextState;
}

export function applyBesContractAllocationChangeToState(
  state: StoredAppState,
  input: {
    contractId: string;
    nextFunds: ReadonlyArray<BesContractFundInput>;
    mode: BesAllocationChangeMode;
    tradeDate?: string;
    totalBalanceTry?: DecimalInput;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
  },
): StoredAppState {
  const contracts = state.besContracts ?? [];
  const contractIndex = contracts.findIndex((item) => item.id === input.contractId);
  if (contractIndex < 0) {
    throw new Error("BES sözleşmesi bulunamadı.");
  }
  const validatedFunds = validateBesContractFunds(input.nextFunds);
  const updatedContract: BesContract = { ...contracts[contractIndex], funds: validatedFunds };
  const nextContracts = contracts.slice();
  nextContracts[contractIndex] = updatedContract;

  if (input.mode === "FUTURE_ONLY") {
    return { ...state, besContracts: nextContracts };
  }

  const contractHoldings = state.holdings.filter(
    (item) => item.besContractId === input.contractId && isBesHolding(item) && !item.isBesStateContribution && isPositive(item.quantity),
  );
  const resolvedTotal =
    input.totalBalanceTry !== undefined
      ? input.totalBalanceTry
      : contractHoldings
          .reduce((sum, item) => sum.plus(new Decimal(item.marketValueTry)), new Decimal(0))
          .toFixed(BES_MONEY_SCALE);

  const plan = calculateContractRebalancePlan({
    contract: updatedContract,
    tradeDate: input.tradeDate ?? updatedContract.startDate,
    totalBalanceTry: resolvedTotal,
    nextFunds: validatedFunds,
    existingPositions: contractHoldings.map((item) => ({
      id: item.id,
      contractId: item.besContractId,
      symbol: item.symbol,
      name: item.name,
      quantity: item.quantity,
      isBesStateContribution: item.isBesStateContribution,
    })),
    unitPricesBySymbol: input.unitPricesBySymbol,
    fundNamesBySymbol: input.fundNamesBySymbol,
  });

  let holdings = state.holdings.slice();
  plan.closes.forEach((close, index) => {
    const existingIndex = findContractBesIndex(holdings, input.contractId, close.symbol, close.id);
    if (existingIndex < 0 || !isPositive(holdings[existingIndex].quantity)) {
      return;
    }
    const existing = holdings[existingIndex];
    const closed = applyPortfolioTrade(
      { ...state, holdings },
      {
        holdingId: existing.id,
        symbol: existing.symbol,
        name: existing.name,
        assetClass: existing.assetClass,
        subType: existing.subType,
        currency: existing.currency,
        side: "sell",
        tradeDate: plan.tradeDate,
        quantity: existing.quantity,
        unitPrice: closeUnitPrice(existing),
        fxAtTradeDate: existing.fxAtTradeDate ?? state.usdTryRate,
        note: "BES sözleşme rebalance kapanış",
      },
      { tradeId: nextId("besc-close", index), holdingId: existing.id },
    );
    holdings = closed.state.holdings.map((item) =>
      item.id === existing.id ? { ...item, besContractId: input.contractId } : item,
    );
  });

  plan.updates.forEach((update, index) => {
    holdings = upsertContractSlice(holdings, update, plan.tradeDate, index, "REPLACE", update.id);
  });
  plan.opens.forEach((open, index) => {
    holdings = upsertContractSlice(holdings, open, plan.tradeDate, plan.updates.length + index, "REPLACE");
  });
  return { ...state, besContracts: nextContracts, holdings };
}

export function settlePendingBesContributionToState(
  state: StoredAppState,
  input: {
    pendingId: string;
    asOfDate: string;
    forceSettle?: boolean;
    unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
    fundNamesBySymbol?: Record<string, string>;
    includeStateContribution?: boolean;
  },
): StoredAppState {
  const pendingList = state.besPendingContributions ?? [];
  const pendingIndex = pendingList.findIndex((item) => item.id === input.pendingId);
  if (pendingIndex < 0) {
    throw new Error("Bekleyen BES katkısı bulunamadı.");
  }
  const settledItem = settlePendingBesContribution({
    pendingItem: pendingList[pendingIndex],
    asOfDate: input.asOfDate,
    forceSettle: input.forceSettle,
  });
  const contract = (state.besContracts ?? []).find((item) => item.id === settledItem.contractId);
  if (!contract) {
    throw new Error("Bekleyen katkıya ait BES sözleşmesi bulunamadı.");
  }
  const plan = calculateContractContributionPlan({
    contract,
    contributionDate: input.asOfDate,
    paymentDate: settledItem.paymentDate,
    amountTry: settledItem.amountTry,
    unitPricesBySymbol: input.unitPricesBySymbol,
    fundNamesBySymbol: input.fundNamesBySymbol,
    includeStateContribution: input.includeStateContribution,
  });
  const contributedState = applyBesContractContributionToState(state, plan);
  const nextPending = pendingList.slice();
  nextPending[pendingIndex] = settledItem;
  return {
    ...contributedState,
    besPendingContributions: nextPending,
  };
}
