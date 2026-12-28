import fs from "node:fs";
import path from "node:path";
import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";
import type { SqlExecutor } from "@/core/db";
import {
  PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS,
  TROY_OUNCE_GRAMS,
} from "@/core/market/commodityCatalog";
import { fetchDailyChangesBatch } from "@/core/market/dailyChangesService";
import { lookupAndCacheAssetQuote } from "@/core/market/liveQuoteFetcher";
import { fetchDerivedCommodityQuote } from "@/core/market/providerQuotes";

describe("PAXG Altin Yedek Katmani ve Cron Workflow Sozlesme Kilidi", () => {
  it("GC=F 429/0/NaN dondugunde Binance PAXGUSDT x USDTTRY / 31.1034768 ile 6 altin turunu besler", async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes("finance.yahoo.com")) {
        return new Response("Too Many Requests", { status: 429 });
      }
      if (url.includes("tcmb.gov.tr")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (url.includes("data-api.binance.vision") && url.includes("symbol=PAXGUSDT")) {
        return new Response(JSON.stringify({ symbol: "PAXGUSDT", price: "2700.00" }), { status: 200 });
      }
      if (url.includes("data-api.binance.vision") && url.includes("symbol=USDTTRY")) {
        return new Response(JSON.stringify({ symbol: "USDTTRY", price: "36.50" }), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    });

    const expectedGram = new Decimal("2700").mul("36.50").div(TROY_OUNCE_GRAMS);
    for (const [symbol, mult] of Object.entries(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS)) {
      const quote = await fetchDerivedCommodityQuote(symbol, fetchFn as unknown as typeof fetch);
      const expected = expectedGram.mul(mult).toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
      expect(quote, `PAXG yedegi ${symbol} icin basarisiz`).toEqual({
        price: expected,
        currency: "TRY",
        priceSource: "binance",
      });
    }
  });

  it("Binance de cokerse OKX PAXG-USDT / USDT-TRY uzerinden altin fiyati uretir", async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes("finance.yahoo.com")) {
        return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: "NaN" } }] } }), {
          status: 200,
        });
      }
      if (url.includes("binance")) {
        return new Response("Forbidden", { status: 451 });
      }
      if (url.includes("okx.com") && url.includes("instId=PAXG-USDT")) {
        return new Response(JSON.stringify({ data: [{ last: "2680.00" }] }), { status: 200 });
      }
      if (url.includes("okx.com") && url.includes("instId=USDT-TRY")) {
        return new Response(JSON.stringify({ data: [{ last: "36.00" }] }), { status: 200 });
      }
      return new Response("error", { status: 500 });
    });

    const res = await fetchDerivedCommodityQuote("CUMHURIYET-ALTIN", fetchFn as unknown as typeof fetch);
    const expected = new Decimal("2680")
      .mul("36")
      .div(TROY_OUNCE_GRAMS)
      .mul("6.615")
      .toDecimalPlaces(8, Decimal.ROUND_HALF_UP)
      .toFixed(8);
    expect(res).toEqual({
      price: expected,
      currency: "TRY",
      priceSource: "binance",
    });
  });

  it("Poka-Yoke kirmizi-yesil: PAXGUSDT asiri sapma (10x) uretirse onceki fiyat korunur ve staleSince damgalanir", async () => {
    const mockExecutor: SqlExecutor = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT symbol")) {
        return {
          rows: [
            {
              symbol: "GRAM-ALTIN",
              market: "COMMODITY",
              currency: "TRY",
              last_price: "3100.00000000",
              price_source: "yahoo",
              is_delayed: false,
              delay_minutes: 0,
              price_as_of: "2026-12-08T08:00:00.000Z",
              stale_since: null,
            },
          ],
        };
      }
      return { rows: [] };
    }) as unknown as SqlExecutor;

    const deviantPaxgFetch = vi.fn(async (url: string) => {
      if (url.includes("finance.yahoo.com")) {
        return new Response("Rate Limit", { status: 429 });
      }
      if (url.includes("data-api.binance.vision") && url.includes("symbol=PAXGUSDT")) {
        // 10x asiri sapma (27000 USD/ons -> ~31000 TL/gr)
        return new Response(JSON.stringify({ symbol: "PAXGUSDT", price: "27000.00" }), { status: 200 });
      }
      if (url.includes("data-api.binance.vision") && url.includes("symbol=USDTTRY")) {
        return new Response(JSON.stringify({ symbol: "USDTTRY", price: "36.00" }), { status: 200 });
      }
      return new Response("err", { status: 500 });
    });

    const result = await lookupAndCacheAssetQuote("GRAM-ALTIN", "COMMODITY", {
      executorOverride: mockExecutor,
      fetchFn: deviantPaxgFetch as unknown as typeof fetch,
      now: new Date("2026-12-08T12:00:00.000Z"),
    });

    expect(result.found).toBe(true);
    expect(result.source).toBe("cache");
    expect(result.asset?.lastPrice).toBe("3100.00000000");
    expect(result.asset?.staleSince).toBe("2026-12-08T12:00:00.000Z");
  });

  it("gunluk degisimde GC=F basarisiz olursa PAXGUSDT + USDTRY bilesik degisimi kullanilir; ikisi de bozuksa 0 uretmez", async () => {
    const paxgDailyFetch = vi.fn(async (url: string) => {
      if (url.includes("GC%3DF") || url.includes("GC=F")) {
        return new Response("Too Many Requests", { status: 429 });
      }
      if (url.includes("USDTRY%3DX") || url.includes("USDTRY=X")) {
        return new Response(
          JSON.stringify({
            chart: {
              result: [
                {
                  meta: { regularMarketPrice: 36.36, previousClose: 36.0, chartPreviousClose: 36.0 },
                  timestamp: [1796601600, 1796688000],
                  indicators: { quote: [{ close: [36.0, 36.36] }] },
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("ticker/24hr")) {
        return new Response(
          JSON.stringify([
            { symbol: "PAXGUSDT", priceChangePercent: "2.0000", lastPrice: "2754", prevClosePrice: "2700" },
            { symbol: "USDTTRY", priceChangePercent: "1.0000", lastPrice: "36.36", prevClosePrice: "36.00" },
          ]),
          { status: 200 },
        );
      }
      return new Response("err", { status: 500 });
    });

    const quotes = await fetchDailyChangesBatch(
      [
        { market: "COMMODITY", symbol: "YARIM-ALTIN" },
        { market: "COMMODITY", symbol: "ALTIN-22-AYAR" },
      ],
      paxgDailyFetch as unknown as typeof fetch,
      new Date("2026-12-08T12:00:00.000Z"),
    );

    // (1 + 0.02) * (1 + 0.01) - 1 = 3.0200%
    expect(quotes).toHaveLength(2);
    expect(quotes.find((q) => q.symbol === "YARIM-ALTIN")?.changePct).toBe("3.0200");
    expect(quotes.find((q) => q.symbol === "ALTIN-22-AYAR")?.changePct).toBe("3.0200");

    // Her iki kaynak da basarisizsa sahte 0 degil, bos sonuc
    const allFailFetch = vi.fn(async () => new Response("err", { status: 503 }));
    const emptyQuotes = await fetchDailyChangesBatch(
      [{ market: "COMMODITY", symbol: "TAM-ALTIN" }],
      allFailFetch as unknown as typeof fetch,
      new Date("2026-12-08T12:00:00.000Z"),
    );
    expect(emptyQuotes).toEqual([]);
  });

  it("market-prices-cron.yml tam commit SHA, contents:read ve sozlesme kontrolu kurallarina uyar", () => {
    const workflowPath = path.join(process.cwd(), ".github", "workflows", "market-prices-cron.yml");
    const content = fs.readFileSync(workflowPath, "utf-8");

    expect(content).toMatch(/permissions:\s*\r?\n\s+contents:\s*read\b/);
    expect(content).not.toMatch(/:\s*write\b/i);
    expect(content).toContain("run_contract_check");
    expect(content).toContain("python -m cron.sozlesme_kontrol --live");

    const usesLines = content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^(?:-\s*)?uses:\s*/.test(line));
    expect(usesLines.length).toBeGreaterThanOrEqual(2);
    for (const line of usesLines) {
      expect(line).toMatch(/uses:\s*[\w.-]+\/[\w.-]+@[0-9a-f]{40}(?:\s+#.*)?$/);
    }
  });

  it("K9: fiyat adimi kontrole bagli degil, kontrolde continue-on-error yok ve calisma sarti korunur", () => {
    const workflowPath = path.join(process.cwd(), ".github", "workflows", "market-prices-cron.yml");
    const content = fs.readFileSync(workflowPath, "utf-8");

    const pipelineIdx = content.indexOf("- name: Run Market & FX Cron Pipeline");
    const contractIdx = content.indexOf("- name: Run Live External API Contract Check");
    expect(pipelineIdx).toBeGreaterThan(-1);
    expect(contractIdx).toBeGreaterThan(-1);
    // Fiyat adimi sozlesme kontrolunden once calisir (kontrol dusse de fiyatlar atlanmaz)
    expect(pipelineIdx).toBeLessThan(contractIdx);

    // Fiyat adimi blogunda timeout-minutes olmamali
    const pipelineBlock = content.slice(pipelineIdx, contractIdx);
    expect(pipelineBlock).not.toMatch(/timeout-minutes\s*:/i);

    // Sozlesme kontrolu adiminin blogunu cikar
    const afterContract = content.slice(contractIdx);
    const nextStepMatch = afterContract.slice(1).search(/\r?\n\s+-\s+name:/);
    const contractBlock = nextStepMatch === -1 ? afterContract : afterContract.slice(0, nextStepMatch + 1);

    // continue-on-error yasak (kontrol duserse is kirmizi kalir)
    expect(contractBlock).not.toMatch(/continue-on-error\s*:/i);

    // Kontrol adiminda gercek ust sinir: timeout-minutes var ve <= 3
    const timeoutMatch = contractBlock.match(/^\s+timeout-minutes:\s*(\d+)\s*$/m);
    expect(timeoutMatch, "Sozlesme kontrolu adiminda timeout-minutes bulunamadi").toBeTruthy();
    expect(Number(timeoutMatch![1])).toBeLessThanOrEqual(3);

    // Calisma sarti tam metin olarak kilitlenir (saatlik kosuda kontrolu calistiracak ek if kosulu kirmizi olur)
    const ifMatch = contractBlock.match(/^\s+if:\s*(.+)$/m);
    expect(ifMatch, "Sozlesme kontrolu adiminda if kosulu bulunamadi").toBeTruthy();
    const ifExpr = ifMatch![1].trim();
    expect(ifExpr).toBe(
      "${{ !cancelled() && steps.poka_yoke_tests.outcome == 'success' && (inputs.run_contract_check == true || github.event.schedule == '0 6 * * 1') }}",
    );
  });
});
