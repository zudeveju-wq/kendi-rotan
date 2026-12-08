import { describe, expect, it, vi } from "vitest";
import {
  fetchDailyChangesBatch,
  resolveYahooDailyChangeFromCharts,
} from "@/core/market/dailyChangesService";
import {
  fetchTefasDailyBatch,
  parseHistoryCsvDailyChange,
  parseValidTradingDateIso,
} from "@/core/market/tefasDailyChange";

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function textRes(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/csv; charset=utf-8" } });
}

function ts(iso: string): number {
  return Math.floor(new Date(iso).getTime() / 1000);
}

describe("Piyasa Günlük Değişim Doğruluğu (Yahoo MOGAN Vakası + TEFAS gunluk & history.csv)", () => {
  it("MOGAN vakası: meta.previousClose 2 gün geride kalsa bile < bugün yerel işlem günü kapanışı + range=1d çapraz kontrolüyle doğru % üretir", async () => {
    // Çarşamba 2026-03-11 14:00 TRT (BIST canlı seans)
    const now = new Date("2026-03-11T11:00:00.000Z");
    const mon = ts("2026-03-09T15:00:00Z"); // 18:00 TRT -> 10.00 TL (2 gün önce!)
    const tue = ts("2026-03-10T15:00:00Z"); // 18:00 TRT -> 10.50 TL (gerçek önceki kapanış)
    const wed = ts("2026-03-11T11:00:00Z"); // 14:00 TRT -> 11.025 TL (+5.00% vs Salı)

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("MOGAN.IS") && url.includes("range=5d")) {
        return jsonRes({
          chart: {
            result: [
              {
                meta: {
                  regularMarketPrice: 11.025,
                  previousClose: 10.0, // Yahoo 2 gün kayması (Pazartesi kapanışı!)
                  chartPreviousClose: 10.0,
                  regularMarketTime: wed,
                  exchangeTimezoneName: "Europe/Istanbul",
                },
                timestamp: [mon, tue, wed],
                indicators: { quote: [{ close: [10.0, 10.5, 11.025] }] },
              },
            ],
          },
        });
      }
      if (url.includes("MOGAN.IS") && url.includes("range=1d")) {
        return jsonRes({
          chart: {
            result: [
              {
                meta: {
                  regularMarketPrice: 11.025,
                  chartPreviousClose: 10.5,
                  regularMarketTime: wed,
                  exchangeTimezoneName: "Europe/Istanbul",
                },
                timestamp: [wed],
                indicators: { quote: [{ close: [11.025] }] },
              },
            ],
          },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const quotes = await fetchDailyChangesBatch([{ market: "BIST", symbol: "MOGAN.IS" }], mockFetch, now);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.previousClose).toBe("10.5");
    expect(quotes[0]?.lastPrice).toBe("11.025");
    expect(quotes[0]?.changePct).toBe("5.0000");
  });

  it("range=1d başarısız olsa ve meta.previousClose 2 gün geride kalsa bile 5d mumlarından doğru < bugün kapanışını seçer", () => {
    const now = new Date("2026-03-11T17:00:00.000Z"); // NY 13:00 EDT
    const mon = ts("2026-03-09T20:00:00Z");
    const tue = ts("2026-03-10T20:00:00Z");
    const wed = ts("2026-03-11T17:00:00Z");

    const res = resolveYahooDailyChangeFromCharts(
      "AAPL",
      {
        meta: {
          regularMarketPrice: 204,
          previousClose: 190, // 2 gün kaymış hatalı meta.previousClose
          regularMarketTime: wed,
          exchangeTimezoneName: "America/New_York",
        },
        timestamp: [mon, tue, wed],
        indicators: { quote: [{ close: [190, 200, 204] }] },
      },
      null,
      now,
    );

    expect(res).not.toBeNull();
    expect(res?.previousClose).toBe("200");
    expect(res?.changePct).toBe("2.0000");
  });

  it("hafta sonu veya seans açılmamış sabah durumunda aynı günü kendisiyle karşılaştırıp %0 üretmez", () => {
    // Cumartesi 2026-03-14 10:00 TRT (BIST kapalı; son mum Cuma)
    const saturday = new Date("2026-03-14T07:00:00.000Z");
    const thu = ts("2026-03-12T15:00:00Z"); // 100 TL
    const fri = ts("2026-03-13T15:00:00Z"); // 103 TL (+3.00%)

    const weekendRes = resolveYahooDailyChangeFromCharts(
      "THYAO.IS",
      {
        meta: {
          regularMarketPrice: 103,
          previousClose: 103, // Aynı güne kilitlenmiş bozuk previousClose
          regularMarketTime: fri,
          exchangeTimezoneName: "Europe/Istanbul",
        },
        timestamp: [thu, fri],
        indicators: { quote: [{ close: [100, 103] }] },
      },
      null,
      saturday,
    );

    expect(weekendRes?.previousClose).toBe("100");
    expect(weekendRes?.changePct).toBe("3.0000");

    // Pazartesi 2026-03-16 08:30 TRT (seans henüz açılmadı; son mum hâlâ Cuma)
    const mondayMorning = new Date("2026-03-16T05:30:00.000Z");
    const preMarketRes = resolveYahooDailyChangeFromCharts(
      "THYAO.IS",
      {
        meta: {
          regularMarketPrice: 103,
          previousClose: 95, // 2 gün kaymış Çarşamba kapanışı
          regularMarketTime: fri,
          exchangeTimezoneName: "Europe/Istanbul",
        },
        timestamp: [ts("2026-03-11T15:00:00Z"), thu, fri],
        indicators: { quote: [{ close: [95, 100, 103] }] },
      },
      null,
      mondayMorning,
    );

    expect(preMarketRes?.previousClose).toBe("100");
    expect(preMarketRes?.changePct).toBe("3.0000");
  });

  it("Poka-Yoke: sıfır, negatif, NaN, Infinity ve gelecek tarihli mumları reddeder", () => {
    const now = new Date("2026-03-11T11:00:00.000Z");
    const res = resolveYahooDailyChangeFromCharts(
      "MOGAN.IS",
      {
        meta: {
          regularMarketPrice: 110,
          regularMarketTime: ts("2026-03-11T11:00:00Z"),
          exchangeTimezoneName: "Europe/Istanbul",
        },
        timestamp: [
          ts("2026-03-09T15:00:00Z"),
          ts("2026-03-10T15:00:00Z"),
          -100,
          ts("2026-03-12T15:00:00Z"), // Gelecek tarih!
          ts("2026-03-11T11:00:00Z"),
        ],
        indicators: {
          quote: [{ close: [0, 100, -50, Number.POSITIVE_INFINITY, Number.NaN] }],
        },
      },
      null,
      now,
    );

    expect(res).not.toBeNull();
    expect(res?.previousClose).toBe("100");
    expect(res?.changePct).toBe("10.0000");
  });

  it("TEFAS fonfiyat.com.tr 'gunluk' anahtarını (virgüllü ve noktalı) birincil kaynak olarak ayrıştırır", async () => {
    const now = new Date("2026-03-11T12:00:00.000Z");
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("fonfiyat.com.tr/v1/funds.json?tip=all")) {
        return jsonRes({
          funds: [
            { kod: "AFT", tarih: "11.03.2026", fiyat: "0,55", gunluk: "1,45" },
            { kod: "YAY", tarih: "2026-03-11", fiyat: 1.25, gunluk: 1.45 },
            { kod: "KOT", tarih: "2026-03-11", fiyat: 2.0, gunluk: "-0,35" },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const quotes = await fetchTefasDailyBatch(
      [
        { market: "TEFAS", symbol: "AFT" },
        { market: "TEFAS", symbol: "YAY" },
        { market: "BEFAS", symbol: "KOT" },
      ],
      mockFetch,
      now,
    );

    const bySym = new Map(quotes.map((q) => [q.symbol, q.changePct]));
    expect(bySym.get("AFT")).toBe("1.4500");
    expect(bySym.get("YAY")).toBe("1.4500");
    expect(bySym.get("KOT")).toBe("-0.3500");
  });

  it("TEFAS 'gunluk' yoksa history.csv yedeğine düşer ve son iki farklı geçerli işlem tarihinden decimal.js ile % hesaplar", async () => {
    const now = new Date("2026-03-11T12:00:00.000Z");
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("fonfiyat.com.tr/v1/funds.json?tip=all")) {
        return jsonRes({ funds: [{ kod: "MAC", tarih: "2026-03-11", fiyat: "10.25" }] });
      }
      if (url.includes("fonfiyat.com.tr/v1/funds/MAC.json")) {
        return jsonRes({ kod: "MAC", tarih: "2026-03-11", fiyat: "10.25", gunluk: "bozuk" });
      }
      if (url.includes("fonfiyat.com.tr/v1/funds/MAC/history.csv")) {
        return textRes(
          [
            "tarih;fiyat",
            "09.03.2026;9,80",
            "10.03.2026;10,00",
            "11.03.2026;10,20",
            "11.03.2026;10,25", // Aynı günün güncel kaydı tekilleştirilir
            "15.03.2026;99,99", // Gelecek tarih reddedilir
            "31.02.2026;50,00", // Bozuk takvim tarihi reddedilir
          ].join("\n"),
        );
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const quotes = await fetchTefasDailyBatch([{ market: "TEFAS", symbol: "MAC" }], mockFetch, now);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.previousClose).toBe("10");
    expect(quotes[0]?.lastPrice).toBe("10.25");
    expect(quotes[0]?.changePct).toBe("2.5000");
  });

  it("TEFAS gelecek tarihli veya bozuk tarihli kayıtları reddeder ve sahte 0 veya NaN üretmez", async () => {
    const now = new Date("2026-03-11T12:00:00.000Z");
    expect(parseValidTradingDateIso("2026-02-30")).toBeNull();
    expect(parseValidTradingDateIso("gecersiz-tarih")).toBeNull();
    expect(parseHistoryCsvDailyChange("tarih,fiyat\n2026-03-11,10.0\n2026-03-12,11.0", "2026-03-11")).toBeNull();

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("fonfiyat.com.tr/v1/funds.json?tip=all")) {
        return jsonRes({
          funds: [
            { kod: "FUT", tarih: "2026-03-20", fiyat: "10.00", gunluk: "2.00" }, // Gelecek tarih
            { kod: "BAD", tarih: "99.99.2026", fiyat: "10.00", gunluk: "1.50" }, // Bozuk tarih
            { kod: "NAN", tarih: "2026-03-11", fiyat: "10.00", gunluk: "NaN" }, // Bozuk sayı
          ],
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const quotes = await fetchTefasDailyBatch(
      [
        { market: "TEFAS", symbol: "FUT" },
        { market: "TEFAS", symbol: "BAD" },
        { market: "TEFAS", symbol: "NAN" },
      ],
      mockFetch,
      now,
    );

    expect(quotes).toEqual([]);
  });
});
