import { describe, expect, it } from "vitest";
import { resolveHoldingCost } from "@/components/dashboard/recordCost";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { buildLiveDashboardInsights } from "@/components/dashboard/dashboardInsights";
import { tickerChangePct } from "@/components/charts/useCryptoLiveFeed";
import { changePctFromDailyCloses } from "@/components/charts/usePortfolioChartFeed";
import {
  CHART_INTERVAL_LABELS,
  buildOpeningSeedTrade,
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  quotePeriodChangePct,
  reconcileOpenCost,
  replayHoldingTrades,
  toDecimal,
  type PortfolioTradeInput,
} from "@/core/finance";

function trade(partial: PortfolioTradeInput): PortfolioTradeInput {
  return { feeAmount: "0", ...partial };
}

const btcTrades: PortfolioTradeInput[] = [
  trade({
    id: "btc-1",
    side: "buy",
    tradeDate: "2024-02-01",
    quantity: "0.05",
    unitPrice: "40000",
    currency: "USD",
    fxAtTradeDate: "34",
  }),
  trade({
    id: "btc-2",
    side: "buy",
    tradeDate: "2024-06-01",
    quantity: "0.05",
    unitPrice: "60000",
    currency: "USD",
    fxAtTradeDate: "36",
  }),
  trade({
    id: "btc-3",
    side: "sell",
    tradeDate: "2024-11-01",
    quantity: "0.02",
    unitPrice: "55000",
    currency: "USD",
    fxAtTradeDate: "36",
  }),
];

const bistTrades: PortfolioTradeInput[] = [
  trade({
    id: "thyao-1",
    side: "buy",
    tradeDate: "2024-03-01",
    quantity: "100",
    unitPrice: "200",
    currency: "TRY",
    fxAtTradeDate: "35",
  }),
  trade({
    id: "thyao-2",
    side: "buy",
    tradeDate: "2024-08-01",
    quantity: "50",
    unitPrice: "300",
    currency: "TRY",
    fxAtTradeDate: "40",
  }),
];

const befasTrades: PortfolioTradeInput[] = [
  trade({
    id: "befas-1",
    side: "buy",
    tradeDate: "2024-01-15",
    quantity: "1000",
    unitPrice: "1.25",
    currency: "TRY",
    fxAtTradeDate: "36",
  }),
  trade({
    id: "befas-2",
    side: "buy",
    tradeDate: "2024-09-15",
    quantity: "500",
    unitPrice: "1.40",
    currency: "TRY",
    fxAtTradeDate: "38",
  }),
];

function holding(
  partial: Pick<HoldingRecord, "id" | "symbol" | "assetClass"> & Partial<HoldingRecord>,
  trades: PortfolioTradeInput[],
): HoldingRecord {
  const replay = replayHoldingTrades(partial.id, trades);
  return {
    name: partial.symbol,
    currency: "TRY",
    marketValueTry: "1000.00",
    costTry: "999999999.99",
    unitPrice: trades[trades.length - 1]?.unitPrice,
    fxAtTradeDate: "36",
    ...partial,
    quantity: replay.openQuantity,
    trades: replay.trades,
  };
}

describe("Faz 15A — net maliyet tabanı kripto + BIST + BEFAS", () => {
  it("şişmiş costTry ve son fiyat yerine işlem defterindeki açık WAC kullanılır", () => {
    const btcReplay = replayHoldingTrades("h-btc", btcTrades);
    const bistReplay = replayHoldingTrades("h-bist", bistTrades);
    const befasReplay = replayHoldingTrades("h-befas", befasTrades);
    expect(btcReplay.openCostTry).toBe("140800.00");
    expect(bistReplay.openCostTry).toBe("35000.00");
    expect(befasReplay.openCostTry).toBe("1950.00");

    const rows = [
      holding(
        {
          id: "h-btc",
          symbol: "BTC",
          assetClass: "CRYPTO",
          currency: "USD",
          costTry: "5068800.00",
          marketValueTry: "400000.00",
        },
        btcTrades,
      ),
      holding(
        {
          id: "h-bist",
          symbol: "THYAO",
          assetClass: "BIST",
          costTry: "140000.00",
          marketValueTry: "300000.00",
        },
        bistTrades,
      ),
      holding(
        {
          id: "h-befas",
          symbol: "AEU",
          name: "Katılımcı EYF",
          assetClass: "FUND",
          subType: "EMEKLILIK",
          costTry: "7800.00",
          marketValueTry: "189763.55",
        },
        befasTrades,
      ),
    ];

    const reconciled = rows.map((row) => reconcileOpenCost(row, "36"));
    const netCost = reconciled
      .reduce((acc, row) => acc.plus(toDecimal(row.costTry)), toDecimal("0"))
      .toFixed(2);
    expect(netCost).toBe("177750.00");
    expect(reconciled[0]?.costTry).toBe("140800.00");

    const market = "889763.55";
    const xray = calculateFinancialXRay({
      totalPortfolioTry: market,
      totalCostTry: netCost,
      totalCostUsdHistorical: reconciled
        .reduce((acc, row) => acc.plus(toDecimal(row.costUsdHistorical ?? "0")), toDecimal("0"))
        .toFixed(2),
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "10000000",
      fireProgressPct: "8.90",
      fireYearsPart: 12,
      fireMonthsPart: 0,
    });
    expect(xray.ownContributionTry).toBe("177750.00");
    expect(xray.marketGrowthTry).toBe(
      toDecimal(market).minus(netCost).toDecimalPlaces(2).toFixed(2),
    );

    const insights = buildLiveDashboardInsights({
      annualExpense: "420000",
      holdings: reconciled.map((row) => ({
        ...row,
        label: row.symbol,
        pnlTry: "0.00",
        priceSource: "manual" as const,
        isDelayed: false,
        delayMinutes: 0,
        delayLabel: null,
        priceAsOf: null,
        staleSince: null,
        lastError: null,
      })),
      cashflows: [],
    });
    expect(insights.realReturn.initialValueTry).toBe("177750.00");

    const curve = buildPortfolioValueHistory(market, netCost, "TÜMÜ", "2026-12-05");
    expect(curve[0]?.value).toBe(177750);
    expect(curve[curve.length - 1]?.value).toBe(889763.55);
    expect(quotePeriodChangePct(curve[0]!.value, curve[curve.length - 1]!.value)).toBe(
      quotePeriodChangePct(netCost, market),
    );
    expect(quotePeriodChangePct(netCost, market)).toBe(xray.nominalReturnPct);
  });

  it("açılış tohumu ve düzenleme, son fiyat × adet × kur ile maliyeti ikinci kez çarpmaz", () => {
    const seed = buildOpeningSeedTrade(
      {
        id: "h-usd",
        quantity: "2",
        costTry: "7200",
        currency: "USD",
        unitPrice: "3600",
        fxAtTradeDate: "36",
        tradeDate: "2024-05-01",
      },
      "36",
    );
    expect(seed.unitPrice).toBe("100.00000000");
    const replay = replayHoldingTrades("h-usd", [seed]);
    expect(replay.openCostTry).toBe("7200.00");

    const current: HoldingRecord = {
      id: "h-usd",
      symbol: "AAPL",
      name: "Apple",
      assetClass: "US_EQUITY",
      currency: "USD",
      quantity: "2",
      marketValueTry: "8000",
      costTry: "7200.00",
      unitPrice: "3600",
      fxAtTradeDate: "36",
      tradeDate: "2024-05-01",
    };
    const kept = resolveHoldingCost(
      current,
      {
        quantity: current.quantity,
        unitPrice: current.unitPrice,
        costTry: current.costTry,
        fxAtTradeDate: current.fxAtTradeDate,
        tradeDate: current.tradeDate,
      },
      "36",
    );
    expect(kept.costTry).toBe("7200.00");

    const doubled = reconcileOpenCost(
      { ...current, trades: undefined, unitPrice: "100", costTry: "259200.00" },
      "36",
    );
    expect(doubled.costTry).toBe("7200.00");
  });
});

describe("Faz 15A — 24s değişim aralıktan bağımsız", () => {
  it("Binance ticker P alanını kullanır; günlük şerit son iki kapanıştır", () => {
    expect(tickerChangePct({ c: "100", o: "90", P: "-0.28" })).toBe("-0.28");
    expect(tickerChangePct({ c: "110", o: "100" })).toBe("10.00");
    expect(
      changePctFromDailyCloses([
        { close: 80 },
        { close: 90 },
        { close: 99 },
      ]),
    ).toBe("10.00");
    expect(CHART_INTERVAL_LABELS["1G"]).toBe("1G · 15dk mum");
    expect(CHART_INTERVAL_LABELS["1H"]).toBe("1H · 1s mum");
    expect(CHART_INTERVAL_LABELS["1A"]).toBe("1A · 4s mum");
    expect(CHART_INTERVAL_LABELS["1Y"]).toBe("1Y · 1g mum");
    expect(CHART_INTERVAL_LABELS["TÜMÜ"]).toBe("TÜMÜ · 1h mum");
  });
});
