import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { GET as getHistoryRoute } from "@/app/api/market-prices/history/route";
import { PortfolioWatchlistChart } from "@/components/charts/PortfolioWatchlistChart";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { HoldingSparkline } from "@/components/portfolio/HoldingSparkline";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { groupPortfolioHoldings } from "@/core/finance";
import { fetchHistoricalKlines } from "@/core/market/historicalKlinesService";

const SAMPLE_HOLDINGS: HoldingRecord[] = [
  {
    id: "h-btc",
    symbol: "BTC",
    name: "Bitcoin",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "0.5",
    marketValueTry: "180000.00",
    costTry: "120000.00",
  },
  {
    id: "h-eth",
    symbol: "ETH",
    name: "Ethereum",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "2",
    marketValueTry: "220000.00",
    costTry: "200000.00",
  },
  {
    id: "h-mac",
    symbol: "MAC",
    name: "Marmara Capital",
    assetClass: "FUND",
    subType: "MENKUL_KIYMET",
    currency: "TRY",
    quantity: "1000",
    marketValueTry: "100000.00",
    costTry: "60000.00",
  },
  {
    id: "h-cash",
    symbol: "VADESIZ",
    name: "TL Vadesiz",
    assetClass: "TL_CASH",
    subType: "VADESIZ_MEVDUAT",
    currency: "TRY",
    quantity: "1",
    marketValueTry: "50000.00",
    costTry: "50000.00",
  },
  {
    id: "h-closed",
    symbol: "GARAN.IS",
    name: "Garanti",
    assetClass: "BIST",
    currency: "TRY",
    quantity: "0",
    marketValueTry: "0.00",
    costTry: "0.00",
  },
];

describe("Faz 13D — Kategorili Portfoy, Sparkline ve Gercek Grafik", () => {
  it("groupPortfolioHoldings kategorilere ayirir, Decimal toplamlari/agirliklari ve siralamalari dogrular", () => {
    const groups = groupPortfolioHoldings(SAMPLE_HOLDINGS, { sortBy: "value_desc" });
    expect(groups).toHaveLength(3);
    expect(groups[0]?.assetClass).toBe("CRYPTO");
    expect(groups[0]?.totalValueTry).toBe("400000.00");
    expect(groups[0]?.totalCostTry).toBe("320000.00");
    expect(groups[0]?.pnlTry).toBe("80000.00");
    expect(groups[0]?.pnlPct).toBe("25.00");
    // 400k / 550k = 72.73%
    expect(groups[0]?.allocationPct).toBe("72.73");
    expect(groups[0]?.holdings.map((h) => h.symbol)).toEqual(["ETH", "BTC"]);

    const byPnl = groupPortfolioHoldings(SAMPLE_HOLDINGS, { sortBy: "pnl_pct_desc" });
    // FUND pnlPct = 66.67%, CRYPTO = 25%, TL_CASH = 0%
    expect(byPnl.map((g) => g.assetClass)).toEqual(["FUND", "CRYPTO", "TL_CASH"]);
    expect(byPnl[1]?.holdings.map((h) => h.symbol)).toEqual(["BTC", "ETH"]);

    const bySymbol = groupPortfolioHoldings(SAMPLE_HOLDINGS, { sortBy: "symbol_asc" });
    expect(bySymbol[0]?.holdings.map((h) => h.symbol)).toBeDefined();
    const cryptoGroup = bySymbol.find((g) => g.assetClass === "CRYPTO");
    expect(cryptoGroup?.holdings.map((h) => h.symbol)).toEqual(["BTC", "ETH"]);
  });

  it("HoldingSparkline acik modda yon rengini, Gizlilik Modunda duz gizli cizgiyi cizer", () => {
    const upHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(HoldingSparkline, { points: [100, 105, 112], symbol: "BTC" }),
      ),
    );
    expect(upHtml).toContain('data-sparkline-state="active"');
    expect(upHtml).toContain('data-trend="positive"');
    expect(upHtml).toContain("var(--positive)");

    const downHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(HoldingSparkline, { points: [120, 110, 95], symbol: "ETH" }),
      ),
    );
    expect(downHtml).toContain('data-trend="negative"');
    expect(downHtml).toContain("var(--negative)");

    const maskedHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(HoldingSparkline, { points: [100, 105, 112], symbol: "BTC" }),
      ),
    );
    expect(maskedHtml).toContain('data-sparkline-state="masked"');
    expect(maskedHtml).not.toContain("<polyline");
    expect(maskedHtml).not.toContain("var(--positive)");
  });

  it("/api/market-prices/history gecersiz parametreleri 400 ile reddeder ve mocked Binance klines yanitini donusturur", async () => {
    const badReq = new Request("http://localhost:3000/api/market-prices/history?symbol=BTC&market=INVALID&timeframe=1G");
    const badRes = await getHistoryRoute(badReq);
    expect(badRes.status).toBe(400);
    expect(badRes.headers.get("Cache-Control")).toBe("no-store");

    const badTfReq = new Request("http://localhost:3000/api/market-prices/history?symbol=BTC&market=CRYPTO&timeframe=10Y");
    const badTfRes = await getHistoryRoute(badTfReq);
    expect(badTfRes.status).toBe(400);

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          [1733270400000, "95000.00", "96200.00", "94800.00", "96000.00", "123.4"],
          [1733274000000, "96000.00", "97100.00", "95900.00", "96850.00", "98.2"],
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const klines = await fetchHistoricalKlines("BTCUSDT", "CRYPTO", "1G", mockFetch);
    expect(klines.found).toBe(true);
    expect(klines.defaultChartMode).toBe("candlestick");
    expect(klines.points).toHaveLength(2);
    expect(klines.points[0]).toMatchObject({
      open: 95000,
      high: 96200,
      low: 94800,
      close: 96000,
      value: 96000,
    });

    const cashResult = await fetchHistoricalKlines("VADESIZ", "TL_CASH", "1A", mockFetch);
    expect(cashResult.found).toBe(false);
    expect(cashResult.points).toEqual([]);
  });

  it("PortfolioWatchlistChart portfoy varliklarini otomatik liste olarak render eder", () => {
    const html = renderToStaticMarkup(
      createElement(
        ThemeProvider,
        null,
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(PortfolioWatchlistChart, {
            holdings: SAMPLE_HOLDINGS,
            usdTryRate: "36.00",
          }),
        ),
      ),
    );
    expect(html).toContain("watchlist-symbol-ETHUSDT");
    expect(html).toContain("watchlist-symbol-BTCUSDT");
    expect(html).toContain("watchlist-symbol-MAC");
    expect(html).not.toContain("VADESIZ");
    expect(html).not.toContain("GARAN");
  });
});
