import Decimal from "decimal.js";
import { createAssetHolding, isBesHolding } from "@/core/finance";
import {
  BES_MONEY_SCALE,
  BES_SHARE_SCALE,
  buildBesContributionBuys,
  type BesExistingFundPosition,
  type BesMonthlyContributionPlan,
  type BesRebalancePlan,
  type BesSuggestedTrade,
} from "@/core/finance/besAllocationBasket";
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

function findBesIndex(
  holdings: readonly HoldingRecord[],
  id: string | undefined,
  symbol: string,
): number {
  if (id) {
    const byId = holdings.findIndex((item) => item.id === id);
    if (byId >= 0) {
      return byId;
    }
  }
  return holdings.findIndex((item) => isBesHolding(item) && sameSymbol(item.symbol, symbol));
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

function nextId(prefix: string, index: number): string {
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 1000).toString(36);
  return `${prefix}-${time}-${rand}-${index}`;
}

function stampHolding(
  input: {
    id: string;
    symbol: string;
    name: string;
    quantity: string;
    marketValueTry: string;
    costTry: string;
    isBesStateContribution: boolean;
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
    priceSource: previous?.priceSource ?? validated.priceSource,
    priceAsOf: previous?.priceAsOf,
    staleSince: previous?.staleSince,
    lastError: previous?.lastError,
    isBesStateContribution: previous?.isBesStateContribution === true || input.isBesStateContribution,
  };
}

export function listBesExistingPositions(
  holdings: readonly HoldingRecord[],
  contractId?: string,
): BesExistingFundPosition[] {
  return holdings
    .filter(
      (item) =>
        isBesHolding(item) &&
        isPositive(item.quantity) &&
        (contractId === undefined || item.besContractId === contractId),
    )
    .map((item) => ({
      id: item.id,
      symbol: item.symbol,
      name: item.name,
      quantity: item.quantity,
    }));
}

export function applyBesContributionToState(
  state: StoredAppState,
  plan: BesMonthlyContributionPlan,
  trades: readonly BesSuggestedTrade[],
): StoredAppState {
  const buys = trades.length > 0 ? trades : buildBesContributionBuys(plan);
  let holdings = state.holdings.slice();
  buys.forEach((trade, index) => {
    if (!isPositive(trade.quantity) || !isPositive(trade.amountTry)) {
      return;
    }
    const existingIndex = findBesIndex(holdings, trade.holdingId, trade.symbol);
    if (existingIndex >= 0) {
      const existing = holdings[existingIndex];
      const next = stampHolding(
        {
          id: existing.id,
          symbol: trade.symbol,
          name: trade.name || existing.name,
          quantity: new Decimal(existing.quantity).plus(trade.quantity).toFixed(BES_SHARE_SCALE),
          marketValueTry: new Decimal(existing.marketValueTry).plus(trade.amountTry).toFixed(BES_MONEY_SCALE),
          costTry: new Decimal(existing.costTry).plus(trade.amountTry).toFixed(BES_MONEY_SCALE),
          isBesStateContribution: trade.isStateContribution,
        },
        existing,
      );
      holdings = holdings.slice();
      holdings[existingIndex] = next;
      return;
    }
    holdings = [
      ...holdings,
      stampHolding({
        id: nextId("bes", index),
        symbol: trade.symbol,
        name: trade.name,
        quantity: trade.quantity,
        marketValueTry: trade.amountTry,
        costTry: trade.amountTry,
        isBesStateContribution: trade.isStateContribution,
      }),
    ];
  });
  return { ...state, holdings };
}

export function applyBesRebalanceToState(
  state: StoredAppState,
  plan: BesRebalancePlan,
): StoredAppState {
  let holdings = state.holdings.slice();

  plan.closes.forEach((close, index) => {
    const existingIndex = findBesIndex(holdings, close.id, close.symbol);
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
        note: "BES rebalance kapanış",
      },
      { tradeId: nextId("bes-close", index), holdingId: existing.id },
    );
    holdings = closed.state.holdings;
  });

  const writeTarget = (
    target: {
      id?: string;
      symbol: string;
      name: string;
      shareQuantity: string;
      amountTry: string;
      isStateContribution: boolean;
    },
    indexSeed: number,
  ) => {
    if (!isPositive(target.shareQuantity) || !isPositive(target.amountTry)) {
      return;
    }
    const index = findBesIndex(holdings, target.id, target.symbol);
    const previous = index >= 0 ? holdings[index] : undefined;
    const next = stampHolding(
      {
        id: previous?.id ?? target.id ?? nextId("bes-rb", indexSeed),
        symbol: target.symbol,
        name: target.name || previous?.name || target.symbol,
        quantity: target.shareQuantity,
        marketValueTry: target.amountTry,
        costTry: target.amountTry,
        isBesStateContribution: target.isStateContribution,
      },
      previous,
    );
    if (index >= 0) {
      holdings = holdings.slice();
      holdings[index] = next;
      return;
    }
    holdings = [...holdings, next];
  };

  plan.updates.forEach((update, index) => writeTarget(update, index));
  plan.opens.forEach((open, index) => writeTarget(open, plan.updates.length + index));
  return { ...state, holdings };
}

export {
  applyBesContractAllocationChangeToState,
  applyBesContractContributionToState,
  applyBesContractOpeningBalanceToState,
  settlePendingBesContributionToState,
} from "./besContractWrites";
export { applyBesContractStateContributionUpdateToState } from "./besStateContributionWrites";
