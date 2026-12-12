import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import GizlilikPolitikasiPage from "@/app/gizlilik/page";
import VeriSilmePolitikasiPage from "@/app/veri-silme/page";
import {
  DRIVE_AUTO_SYNC_ENABLED_KEY,
  DRIVE_SYNC_META_STORAGE_KEY,
} from "@/components/backup/driveAutoSyncState";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { syncMarketPricesFromApi } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  DOUBLE_BACK_EXIT_WINDOW_MS,
  MOBILE_BACK_EXIT_PROMPT,
  resolveMobileBackAction,
} from "@/components/dashboard/useMobileBackGuard";
import { buildDailyChangeQueryItems } from "@/components/portfolio/useDailyMarketChanges";
import { PRIVACY_STORAGE_KEY } from "@/components/privacy/PrivacyProvider";
import { applyMarketPricesToHoldings, isSyntheticNonMarketSymbol } from "@/core/finance";

function makeBesStateHolding(overrides: Partial<HoldingRecord> = {}): HoldingRecord {
  return {
    id: "bes-dk-1",
    symbol: "BES-DK",
    name: "Emeklilik Devlet Katkısı",
    assetClass: "FUND",
    subType: "EMEKLILIK",
    currency: "TRY",
    quantity: "1.000000",
    costTry: "25000.00",
    marketValueTry: "25000.00",
    priceSource: "manual",
    isBesStateContribution: true,
    ...overrides,
  };
}

describe("Konsol Temizligi (BES-DK, Hydration #418), Yasal Sekme Adi ve Mobil Geri Tusu", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("BES-DK sentetik devlet katkisi kaydini canli fiyat ve gunluk degisim sorgularindan haric tutar, bakiyeyi korur", async () => {
    expect(isSyntheticNonMarketSymbol("BES-DK")).toBe(true);
    expect(isSyntheticNonMarketSymbol("bes-dk")).toBe(true);
    expect(isSyntheticNonMarketSymbol("GHK")).toBe(false);

    const besDk = makeBesStateHolding();
    const realBefas = makeBesStateHolding({
      id: "bes-real-1",
      symbol: "GHK",
      name: "Garanti Emeklilik Katkı EYF",
      quantity: "100.000000",
      marketValueTry: "1000.00",
      isBesStateContribution: true,
    });

    const applied = applyMarketPricesToHoldings([besDk, realBefas], [], "38.00");
    expect(applied.unmatchedLookups).toEqual([{ symbol: "GHK", market: "BEFAS" }]);
    expect(applied.holdings[0]?.marketValueTry).toBe("25000.00");

    expect(buildDailyChangeQueryItems([besDk, realBefas])).toEqual(["BEFAS:GHK", "FX:USD"]);

    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url === "/api/market-prices") {
        return new Response(
          JSON.stringify({
            configured: true,
            fx: { usdTry: "38.00", eurTry: "41.00" },
            assets: [],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ found: false }), { status: 404 });
    });

    const result = await syncMarketPricesFromApi([besDk, realBefas], "38.00", new Date("2026-12-11T10:00:00Z"), {
      online: true,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(calledUrls.some((url) => url.includes("BES-DK"))).toBe(false);
    expect(calledUrls).toContain("/api/market-prices?symbol=GHK&market=BEFAS");
    expect(result.updatedHoldingsById.get("bes-dk-1")?.marketValueTry).toBe("25000.00");
  });

  it("gizlilik ve veri-silme yasal sayfalarinda eski TR & Gizlilik adi kalmaz, Ayarlar kullanilir", () => {
    const gizlilikHtml = renderToStaticMarkup(React.createElement(GizlilikPolitikasiPage));
    const veriSilmeHtml = renderToStaticMarkup(React.createElement(VeriSilmePolitikasiPage));

    expect(gizlilikHtml).not.toContain("TR &amp; Gizlilik");
    expect(gizlilikHtml).not.toContain("TR & Gizlilik");
    expect(gizlilikHtml).toContain("Ayarlar → Bildirim Tercihleri");

    expect(veriSilmeHtml).not.toContain("TR &amp; Gizlilik");
    expect(veriSilmeHtml).not.toContain("TR & Gizlilik");
    expect(veriSilmeHtml).toContain("Ayarlar → Tüm Verileri Temizle");
  });

  it("mobil geri tusu karar motoru normal tarayicida tuzak kurmaz, standalone modda 3 kademeyi dogru yurutur", () => {
    expect(
      resolveMobileBackAction({
        isStandaloneOrApp: false,
        hasOpenOverlay: true,
        activeTab: "portfoy",
        lastBackPressAtMs: null,
        nowMs: 10_000,
      }),
    ).toEqual({ action: "noop", pushSentinel: false, nextLastBackPressAtMs: null });

    expect(
      resolveMobileBackAction({
        isStandaloneOrApp: true,
        hasOpenOverlay: true,
        activeTab: "portfoy",
        lastBackPressAtMs: 9_000,
        nowMs: 10_000,
      }),
    ).toEqual({ action: "close_overlay", pushSentinel: true, nextLastBackPressAtMs: null });

    expect(
      resolveMobileBackAction({
        isStandaloneOrApp: true,
        hasOpenOverlay: false,
        activeTab: "araclar",
        lastBackPressAtMs: null,
        nowMs: 10_000,
      }),
    ).toEqual({ action: "go_overview", pushSentinel: true, nextLastBackPressAtMs: null });

    const firstWarn = resolveMobileBackAction({
      isStandaloneOrApp: true,
      hasOpenOverlay: false,
      activeTab: "ozet",
      lastBackPressAtMs: null,
      nowMs: 10_000,
    });
    expect(firstWarn).toEqual({
      action: "warn_exit",
      pushSentinel: true,
      nextLastBackPressAtMs: 10_000,
      message: MOBILE_BACK_EXIT_PROMPT,
      durationMs: DOUBLE_BACK_EXIT_WINDOW_MS,
    });

    expect(
      resolveMobileBackAction({
        isStandaloneOrApp: true,
        hasOpenOverlay: false,
        activeTab: "ozet",
        lastBackPressAtMs: 10_000,
        nowMs: 11_500,
      }),
    ).toEqual({ action: "allow_exit", pushSentinel: false, nextLastBackPressAtMs: null });

    expect(
      resolveMobileBackAction({
        isStandaloneOrApp: true,
        hasOpenOverlay: false,
        activeTab: "ozet",
        lastBackPressAtMs: 10_000,
        nowMs: 12_500,
      }),
    ).toEqual({
      action: "warn_exit",
      pushSentinel: true,
      nextLastBackPressAtMs: 12_500,
      message: MOBILE_BACK_EXIT_PROMPT,
      durationMs: DOUBLE_BACK_EXIT_WINDOW_MS,
    });
  });

  it("gizlilik modu ve Drive oto-senkron acikken SSR ve ilk istemci render metni birebir eslesir (#418 yok)", () => {
    const serverHtml = renderToStaticMarkup(React.createElement(Faz3Dashboard));

    const storage = new Map<string, string>([
      [PRIVACY_STORAGE_KEY, "1"],
      [DRIVE_AUTO_SYNC_ENABLED_KEY, "1"],
      [
        DRIVE_SYNC_META_STORAGE_KEY,
        JSON.stringify({
          dirtyAt: "2026-12-11T10:00:00.000Z",
          localUpdatedAt: "2026-12-11T10:00:00.000Z",
          lastAutoSyncAt: "2026-12-11T09:55:00.000Z",
          lastKnownRemoteModifiedAt: "2026-12-11T09:55:00.000Z",
          sessionNeedsRefresh: false,
        }),
      ],
    ]);

    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, val: string) => storage.set(key, val),
        removeItem: (key: string) => storage.delete(key),
      },
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {},
    });

    const firstClientHtml = renderToStaticMarkup(React.createElement(Faz3Dashboard));
    expect(firstClientHtml).toBe(serverHtml);
  });
});
