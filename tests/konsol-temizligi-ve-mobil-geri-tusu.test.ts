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
  attachMobileBackGuard,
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

  it("ilk yuklemede pushState yapmaz; kalici passive dokunusta tek sentinel kurar ve cift sentinel uretmez", () => {
    let historyState: Record<string, unknown> | null = { page: "home" };
    const pushStateCalls: Array<Record<string, unknown>> = [];
    const backSpy = vi.fn();
    const listeners = new Map<string, { fn: EventListener; options?: AddEventListenerOptions | boolean }[]>();

    const fakeWindow = {
      history: {
        get state() {
          return historyState;
        },
        pushState(state: Record<string, unknown>) {
          historyState = state;
          pushStateCalls.push(state);
        },
        replaceState(state: Record<string, unknown>) {
          historyState = state;
        },
        back: backSpy,
      },
      addEventListener(type: string, fn: EventListener, options?: AddEventListenerOptions | boolean) {
        const list = listeners.get(type) ?? [];
        list.push({ fn, options });
        listeners.set(type, list);
      },
      removeEventListener(type: string, fn: EventListener) {
        const list = listeners.get(type) ?? [];
        listeners.set(
          type,
          list.filter((entry) => entry.fn !== fn),
        );
      },
    } as unknown as Window;

    const emit = (type: string) => {
      const list = [...(listeners.get(type) ?? [])];
      for (const entry of list) {
        if (typeof entry.options === "object" && entry.options?.once) {
          fakeWindow.removeEventListener(type, entry.fn);
        }
        entry.fn(new Event(type));
      }
    };

    const onCloseTopOverlay = vi.fn();
    const onGoOverview = vi.fn();
    const showToast = vi.fn();
    let activeTab: "ozet" | "portfoy" = "portfoy";
    let hasOpenOverlay = true;
    let clockMs = 50_000;

    const detach = attachMobileBackGuard({
      targetWindow: fakeWindow,
      isStandaloneOrApp: true,
      getState: () => ({ hasOpenOverlay, activeTab, onCloseTopOverlay, onGoOverview, showToast }),
      now: () => clockMs,
    });

    // Chrome History Manipulation Intervention uyumu: ilk yuklemede pushState yok
    expect(pushStateCalls).toHaveLength(0);
    expect(listeners.get("pointerdown")?.[0]?.options).toEqual({ passive: true });
    expect(listeners.get("keydown")?.[0]?.options).toEqual({ passive: true });

    // Ilk kullanici etkilesimi sentinel kurar; dinleyici kalir, ikinci etkilesim cift sentinel uretmez
    emit("pointerdown");
    expect(pushStateCalls).toHaveLength(1);
    expect(pushStateCalls[0]).toEqual({ page: "home", __krBackGuard: true });
    expect(listeners.get("pointerdown") ?? []).toHaveLength(1);
    expect(listeners.get("keydown") ?? []).toHaveLength(1);

    emit("keydown");
    expect(pushStateCalls).toHaveLength(1);

    // 1. Cekmece acikken geri tusu once cekmeceyi kapatir
    historyState = { page: "home" };
    emit("popstate");
    expect(onCloseTopOverlay).toHaveBeenCalledTimes(1);
    expect(pushStateCalls).toHaveLength(2);

    // 2. Aktif sekme ozet disindayken geri tusu ozet'e doner
    hasOpenOverlay = false;
    historyState = { page: "home" };
    emit("popstate");
    expect(onGoOverview).toHaveBeenCalledTimes(1);
    expect(pushStateCalls).toHaveLength(3);

    // 3. Sentinel zaten varken ek popstate cift sentinel push etmez
    activeTab = "ozet";
    emit("popstate");
    expect(showToast).toHaveBeenCalledWith(MOBILE_BACK_EXIT_PROMPT, "info", DOUBLE_BACK_EXIT_WINDOW_MS);
    expect(pushStateCalls).toHaveLength(3);

    // 4. 2000ms icinde ikinci geri tusu cikisa izin verir
    clockMs = 51_000;
    emit("popstate");
    expect(backSpy).toHaveBeenCalledTimes(1);

    detach();
    expect(listeners.get("popstate") ?? []).toHaveLength(0);
  });

  it("ilk dokunus, ozet geri, ikinci dokunus ve ikinci geri sentinel yeniler; history yigilmaz", () => {
    const stack: Array<Record<string, unknown>> = [{ page: "home" }];
    let index = 0;
    let pushCount = 0;
    const backSpy = vi.fn();
    const listeners = new Map<string, EventListener[]>();
    const fakeWindow = {
      history: {
        get state() {
          return stack[index];
        },
        pushState(state: Record<string, unknown>) {
          stack.splice(index + 1);
          stack.push(state);
          index += 1;
          pushCount += 1;
        },
        replaceState(state: Record<string, unknown>) {
          stack[index] = state;
        },
        back: backSpy,
      },
      addEventListener(type: string, fn: EventListener) {
        listeners.set(type, [...(listeners.get(type) ?? []), fn]);
      },
      removeEventListener(type: string, fn: EventListener) {
        listeners.set(type, (listeners.get(type) ?? []).filter((entry) => entry !== fn));
      },
    } as unknown as Window;
    const emit = (type: string) => {
      if (type === "popstate" && index > 0) index -= 1;
      for (const fn of [...(listeners.get(type) ?? [])]) fn(new Event(type));
    };
    const onCloseTopOverlay = vi.fn();
    const onGoOverview = vi.fn();
    let activeTab: "ozet" | "portfoy" | "araclar" = "portfoy";
    let hasOpenOverlay = false;
    const detach = attachMobileBackGuard({
      targetWindow: fakeWindow,
      isStandaloneOrApp: true,
      getState: () => ({ hasOpenOverlay, activeTab, onCloseTopOverlay, onGoOverview, showToast: vi.fn() }),
      now: () => 80_000,
    });

    emit("pointerdown");
    expect(pushCount).toBe(1);
    expect(stack).toHaveLength(2);
    expect(listeners.get("pointerdown")).toHaveLength(1);
    expect(listeners.get("keydown")).toHaveLength(1);

    emit("popstate");
    expect(onGoOverview).toHaveBeenCalledTimes(1);
    expect(backSpy).not.toHaveBeenCalled();
    expect(pushCount).toBe(2);
    expect(stack).toHaveLength(2);

    activeTab = "araclar";
    hasOpenOverlay = true;
    emit("pointerdown");
    expect(pushCount).toBe(2);
    expect(stack).toHaveLength(2);
    expect(stack[index]?.__krBackGuard).toBe(true);

    emit("popstate");
    expect(onCloseTopOverlay).toHaveBeenCalledTimes(1);
    expect(backSpy).not.toHaveBeenCalled();
    expect(stack).toHaveLength(2);

    for (let i = 0; i < 4; i += 1) {
      emit("keydown");
      emit("popstate");
    }
    expect(backSpy).not.toHaveBeenCalled();
    expect(stack).toHaveLength(2);
    expect(pushCount).toBe(7);
    detach();
    expect(listeners.get("pointerdown") ?? []).toHaveLength(0);
    expect(listeners.get("keydown") ?? []).toHaveLength(0);
  });
});
