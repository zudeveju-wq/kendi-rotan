import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  recordAssetQuotePokaYoke,
  resolveMarketDelayMetadata,
  type SqlExecutor,
  type SqlParam,
} from "@/core/db";
import {
  FUND_SUB_TYPES,
  PRIVACY_MASK,
  TL_SUB_TYPES,
  buildAssetAllocationSeries,
  createAssetHolding,
  getAssetClassMetadata,
  summarizeAssetAllocation,
} from "@/core/finance";

describe("Varlik Siniflari ve Alt Kirilimlar", () => {
  it("tum TL alt kirilimlarini ve Fon alt kirilimlarini dogru modeller", () => {
    for (const sub of TL_SUB_TYPES) {
      const meta = getAssetClassMetadata("TL_CASH", sub);
      expect(meta.isDelayed).toBe(false);
      expect(meta.subType).toBe(sub);
    }

    for (const sub of FUND_SUB_TYPES) {
      const meta = getAssetClassMetadata("FUND", sub);
      if (sub === "BYF") {
        expect(meta.isDelayed).toBe(true);
        expect(meta.delayMinutes).toBe(15);
        expect(meta.delayLabel).toBe("15 dk gecikmeli");
      } else {
        expect(meta.isDelayed).toBe(false);
        expect(meta.delayMinutes).toBe(0);
      }
    }
  });

  it("BIST ve Eurobond icin 15 dk gecikmeli meta bilgisini uretir", () => {
    const bist = getAssetClassMetadata("BIST");
    expect(bist.isDelayed).toBe(true);
    expect(bist.delayMinutes).toBe(15);
    expect(bist.delayLabel).toBe("15 dk gecikmeli");

    const eurobond = getAssetClassMetadata("EUROBOND");
    expect(eurobond.isDelayed).toBe(true);
    expect(eurobond.delayMinutes).toBe(15);
    expect(eurobond.delayLabel).toBe("15 dk gecikmeli");

    expect(getAssetClassMetadata("COMMODITY").isDelayed).toBe(false);
    expect(getAssetClassMetadata("FX").isDelayed).toBe(false);
    expect(getAssetClassMetadata("CRYPTO").isDelayed).toBe(false);
    expect(getAssetClassMetadata("US_EQUITY").isDelayed).toBe(false);
  });

  it("gecersiz alt kirilim ve miktarlari reddeder", () => {
    expect(() => getAssetClassMetadata("TL_CASH")).toThrow();
    expect(() => getAssetClassMetadata("FUND")).toThrow();
    expect(() => getAssetClassMetadata("BIST", "KASA")).toThrow();

    expect(() =>
      createAssetHolding({
        id: "bad-1",
        symbol: "XAU",
        name: "Altin",
        assetClass: "COMMODITY",
        currency: "TRY",
        quantity: "0",
        marketValueTry: "1000",
        costTry: "900",
      }),
    ).toThrow();
  });

  it("tum varlik siniflari icin decimal.js ile portfoy dagilimi ve grafik serisi uretir", () => {
    const holdings = [
      createAssetHolding({
        id: "1",
        symbol: "KASA-TL",
        name: "Nakit Kasa",
        assetClass: "TL_CASH",
        subType: "KASA",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "50000",
        costTry: "50000",
      }),
      createAssetHolding({
        id: "2",
        symbol: "BES-TL",
        name: "BES Fonu",
        assetClass: "TL_CASH",
        subType: "BES",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "150000",
        costTry: "120000",
      }),
      createAssetHolding({
        id: "3",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "500",
        marketValueTry: "200000",
        costTry: "150000",
        staleSince: "2026-03-10T10:00:00Z",
      }),
      createAssetHolding({
        id: "4",
        symbol: "XAU",
        name: "Gram Altin",
        assetClass: "COMMODITY",
        currency: "TRY",
        quantity: "30",
        marketValueTry: "100000",
        costTry: "80000",
      }),
      createAssetHolding({
        id: "5",
        symbol: "USD",
        name: "Amerikan Dolari",
        assetClass: "FX",
        currency: "USD",
        quantity: "2500",
        marketValueTry: "100000",
        costTry: "90000",
      }),
      createAssetHolding({
        id: "6",
        symbol: "ZPX",
        name: "BIST BYF",
        assetClass: "FUND",
        subType: "BYF",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "100000",
        costTry: "90000",
      }),
      createAssetHolding({
        id: "7",
        symbol: "XS123",
        name: "TR Eurobond",
        assetClass: "EUROBOND",
        currency: "USD",
        quantity: "5",
        marketValueTry: "100000",
        costTry: "95000",
      }),
      createAssetHolding({
        id: "8",
        symbol: "BTC",
        name: "Bitcoin",
        assetClass: "CRYPTO",
        currency: "USD",
        quantity: "0.05",
        marketValueTry: "100000",
        costTry: "75000",
      }),
      createAssetHolding({
        id: "9",
        symbol: "AAPL",
        name: "Apple",
        assetClass: "US_EQUITY",
        currency: "USD",
        quantity: "10",
        marketValueTry: "100000",
        costTry: "85000",
      }),
    ];

    const summary = summarizeAssetAllocation(holdings);
    expect(summary.totalValueTry).toBe("1000000.00");
    expect(summary.holdingCount).toBe(9);
    expect(summary.items).toHaveLength(8);

    const series = buildAssetAllocationSeries(summary);
    expect(series.isEmpty).toBe(false);
    expect(series.points).toHaveLength(8);
  });
});

describe("DB Gecikme Meta Verisi ve Gizlilik Modu Entegrasyonu", () => {
  it("resolveMarketDelayMetadata ve recordAssetQuotePokaYoke gecikme bilgisini korur", async () => {
    expect(resolveMarketDelayMetadata("EUROBOND")).toEqual({ isDelayed: true, delayMinutes: 15 });
    expect(resolveMarketDelayMetadata("BYF")).toEqual({ isDelayed: true, delayMinutes: 15 });
    expect(resolveMarketDelayMetadata("COMMODITY")).toEqual({ isDelayed: false, delayMinutes: 0 });

    const calls: Array<{ sql: string; params: ReadonlyArray<SqlParam> }> = [];
    const mockExec: SqlExecutor = async (sql, params = []) => {
      calls.push({ sql, params });
      return { rows: [], rowCount: 1 };
    };

    const res = await recordAssetQuotePokaYoke(mockExec, {
      symbol: "XS123",
      market: "EUROBOND",
      currency: "USD",
      priceSource: "yahoo",
      rawPrice: "NaN",
      asOfIso: "2026-03-10T10:15:00.000Z",
      errorReason: "nan_price",
    });

    expect(res).toEqual({ updated: false, stale: true });
    expect(calls[0]?.params[4]).toBe(true);
    expect(calls[0]?.params[5]).toBe(15);
  });

  it("AssetAllocationCard gecikme rozetini gosterir ve Gizlilik Modunda DOM'a tutar sizdirmaz", () => {
    const summary = summarizeAssetAllocation([
      createAssetHolding({
        id: "a1",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "456789.12",
        costTry: "400000.00",
      }),
      createAssetHolding({
        id: "a2",
        symbol: "VADELI",
        name: "Vadeli TL",
        assetClass: "TL_CASH",
        subType: "VADELI_MEVDUAT",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "234567.89",
        costTry: "234567.89",
      }),
    ]);

    const visibleHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(AssetAllocationCard, { summary }),
      ),
    );
    expect(visibleHtml).toContain("15 dk gecikmeli");
    expect(visibleHtml).toContain("Vadeli Mevduat");
    expect(visibleHtml).toContain("456.789,12 TL");

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(AssetAllocationCard, { summary }),
      ),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain("456789");
    expect(privateHtml).not.toContain("456.789");
    expect(privateHtml).not.toContain("234567");
    expect(privateHtml).not.toContain("234.567");
    expect(privateHtml).not.toContain("691.357");
  });

  it("AssetAllocationCard tekil alt kırılımı (Fon -> Emeklilik) üst satır rozetinde, çoklu alt kırılımı girintili listede gösterir", () => {
    const singleSummary = summarizeAssetAllocation([
      createAssetHolding({
        id: "bes-only",
        symbol: "BES-1",
        name: "Bireysel Emeklilik",
        assetClass: "FUND",
        subType: "EMEKLILIK",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "120000.00",
        costTry: "100000.00",
      }),
    ]);

    const singleHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(AssetAllocationCard, { summary: singleSummary }),
      ),
    );
    expect(singleHtml).toContain('data-testid="allocation-single-sub-FUND"');
    expect(singleHtml).toContain('data-sub-type="EMEKLILIK"');
    expect(singleHtml).toContain("Emeklilik");
    expect(singleHtml).not.toContain('data-testid="allocation-sub-list-FUND"');

    const multiSummary = summarizeAssetAllocation([
      createAssetHolding({
        id: "bes-1",
        symbol: "BES-1",
        name: "Bireysel Emeklilik",
        assetClass: "FUND",
        subType: "EMEKLILIK",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "120000.00",
        costTry: "100000.00",
      }),
      createAssetHolding({
        id: "tefas-1",
        symbol: "AFT",
        name: "Ak Portföy Yeni Teknolojiler",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "80000.00",
        costTry: "70000.00",
      }),
    ]);

    const multiHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(AssetAllocationCard, { summary: multiSummary }),
      ),
    );
    expect(multiHtml).not.toContain('data-testid="allocation-single-sub-FUND"');
    expect(multiHtml).toContain('data-testid="allocation-sub-list-FUND"');
    expect(multiHtml).toContain("pl-5");
    expect(multiHtml).toContain('data-sub-type="EMEKLILIK"');
    expect(multiHtml).toContain('data-sub-type="MENKUL_KIYMET"');
  });
});
