// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { createAssetHolding, formatMoney } from "@/core/finance";
import {
  fetchDailyChangesBatch,
  parseDailyChangeItems,
} from "@/core/market/dailyChangesService";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function mount(node: ReactNode): Promise<{ root: Root; host: HTMLDivElement }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root, host };
}

async function clickTestId(host: ParentNode, testId: string) {
  const button = host.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  if (!button) throw new Error(`${testId} bulunamadı`);
  await act(async () => {
    button.click();
  });
}

const ARB_HOLDING: HoldingRecord = createAssetHolding({
  id: "h-arb",
  symbol: "ARBUSDT",
  name: "Arbitrum",
  assetClass: "CRYPTO",
  currency: "USD",
  quantity: "1000",
  marketValueTry: "11000.00",
  costTry: "20000.00",
});

const THY_HOLDING: HoldingRecord = createAssetHolding({
  id: "h-thy",
  symbol: "THYAO.IS",
  name: "Türk Hava Yolları",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "100",
  marketValueTry: "10500.00",
  costTry: "8000.00",
});

describe("Portföy Günlük Değişim (Canlı API + Değer/Bugün ve K/Z Görünümleri)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("parseDailyChangeItems geçerli sembolleri tekilleştirir ve geçersiz girdileri eler", () => {
    const items = parseDailyChangeItems("CRYPTO:ARB,CRYPTO:ARBUSDT,BIST:THYAO,US:VOO,INVALID,BAD:$$$");
    expect(items).toEqual([
      { market: "CRYPTO", symbol: "ARBUSDT" },
      { market: "BIST", symbol: "THYAO.IS" },
      { market: "US", symbol: "VOO" },
    ]);
  });

  it("fetchDailyChangesBatch CRYPTO (Binance 24hr), BIST (Yahoo), GRAM-ALTIN (bileşik) ve TEFAS için günlük % hesaplar", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("binance.vision/api/v3/ticker/24hr")) {
        return new Response(
          JSON.stringify([
            { symbol: "ARBUSDT", priceChangePercent: "10.00", lastPrice: "0.55", prevClosePrice: "0.50" },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("yahoo.com/v8/finance/chart/THYAO.IS")) {
        return new Response(
          JSON.stringify({
            chart: {
              result: [
                {
                  meta: { regularMarketPrice: 105, previousClose: 100 },
                  indicators: { quote: [{ close: [98, 100, 105] }] },
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("yahoo.com/v8/finance/chart/GC%3DF")) {
        return new Response(
          JSON.stringify({
            chart: { result: [{ meta: { regularMarketPrice: 2020, previousClose: 2000 }, indicators: { quote: [{ close: [2000, 2020] }] } }] },
          }),
          { status: 200 },
        );
      }
      if (url.includes("yahoo.com/v8/finance/chart/USDTRY%3DX")) {
        return new Response(
          JSON.stringify({
            chart: { result: [{ meta: { regularMarketPrice: 40.4, previousClose: 40 }, indicators: { quote: [{ close: [40, 40.4] }] } }] },
          }),
          { status: 200 },
        );
      }
      if (url.includes("tefas.gov.tr/api/DB/BindHistoryInfo")) {
        return new Response(
          JSON.stringify({
            data: [
              { TARIH: "1733356800000", FIYAT: 10 },
              { TARIH: "1733443200000", FIYAT: 10.2 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const quotes = await fetchDailyChangesBatch(
      [
        { market: "CRYPTO", symbol: "ARBUSDT" },
        { market: "BIST", symbol: "THYAO.IS" },
        { market: "COMMODITY", symbol: "GRAM-ALTIN" },
        { market: "TEFAS", symbol: "AFT" },
      ],
      mockFetch,
    );

    const byKey = new Map(quotes.map((q) => [`${q.market}:${q.symbol}`, q.changePct]));
    expect(byKey.get("CRYPTO:ARBUSDT")).toBe("10.0000");
    expect(byKey.get("BIST:THYAO.IS")).toBe("5.0000");
    // (1.01 * 1.01 - 1) * 100 = 2.0100%
    expect(byKey.get("COMMODITY:GRAM-ALTIN")).toBe("2.0100");
    expect(byKey.get("TEFAS:AFT")).toBe("2.0000");
  });

  it("/api/market-prices changePct dönmese bile /api/market-prices/daily-changes üzerinden hem Değer hem K/Z görünümünde Bugün verisini gösterir", async () => {
    const calledUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.startsWith("/api/market-prices/daily-changes")) {
          return new Response(
            JSON.stringify({
              assets: [
                { symbol: "ARBUSDT", market: "CRYPTO", changePct: "10" },
                { symbol: "THYAO.IS", market: "BIST", changePct: "5" },
              ],
            }),
            { status: 200 },
          );
        }
        // Gercek uretimdeki gibi /api/market-prices yalnizca lastPrice doner (changePct yok)
        return new Response(
          JSON.stringify({
            configured: true,
            assets: [
              { symbol: "ARBUSDT", market: "CRYPTO", lastPrice: "11.00" },
              { symbol: "THYAO.IS", market: "BIST", lastPrice: "105.00" },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    const { root, host } = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: [ARB_HOLDING, THY_HOLDING],
          usdTryRate: "40.00",
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    expect(calledUrls.some((u) => u.startsWith("/api/market-prices/daily-changes?items="))).toBe(true);

    // Görünüm seçici (Değer · Bugün / Kâr / Zarar) liste araç çubuğunun içinde yer alır
    const marketList = host.querySelector('[data-testid="holdings-market-list"]');
    expect(marketList?.querySelector('[data-testid="portfolio-view-switch"]')).not.toBeNull();

    // Değer / Bugün modu: grup başlığı ve satırda gerçek günlük değişim
    const cryptoHeader = host.querySelector('[data-testid="category-group-daily-CRYPTO"]');
    expect(cryptoHeader?.textContent).toContain("+10,00%");
    expect(cryptoHeader?.textContent).toContain(formatMoney("1000.00", "TRY", false));

    await clickTestId(host, "category-group-toggle-CRYPTO");
    expect(host.querySelector('[data-testid="holding-daily-pct-h-arb"]')?.textContent).toBe("+10,00%");
    expect(host.querySelector('[data-testid="holding-daily-amt-h-arb"]')?.textContent).toContain(
      formatMoney("1000.00", "TRY", false),
    );

    // Kâr / Zarar (Genel Portföy) modu: hem toplam K/Z hem günlük değişim birlikte görünür
    await clickTestId(host, "portfolio-view-pnl");
    expect(host.querySelector('[data-testid="category-group-pnl-CRYPTO"]')?.textContent).toContain("Net K/Z");
    expect(host.querySelector('[data-testid="category-group-daily-CRYPTO"]')?.textContent).toContain("+10,00%");
    expect(host.querySelector('[data-testid="holding-pnl-h-arb"]')?.textContent).toBe("-45,00%");
    expect(host.querySelector('[data-testid="holding-pnl-daily-h-arb"]')?.textContent).toContain("+10,00%");

    await act(async () => {
      root.unmount();
    });
  });
});
