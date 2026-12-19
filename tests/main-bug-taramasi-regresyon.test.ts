/** @vitest-environment happy-dom */
import React, { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import {
  DRIVE_AUTO_SYNC_ENABLED_KEY, clearDriveSyncTracking, enableDriveAutoSyncOnFirstConnect,
  readDriveSyncMeta, updateDriveSyncMeta, writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { ChartRangeMinMaxBar } from "@/components/charts/ChartRangeMinMaxBar";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/dashboardInsights";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { findDuplicateManualTrade } from "@/components/dashboard/tradeDuplicateCheck";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { DuplicateTradeWarningBanner } from "@/components/portfolio/DuplicateTradeWarningBanner";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { isHoldingPriceStale24h, unitPriceTry } from "@/components/portfolio/portfolioPresentation";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  createCashflowEntry, createRecurringTemplate, lockActiveChartSeries,
  type CustomPortfolio, type OhlcPoint,
} from "@/core/finance";
import { DRIVE_APPDATA_SCOPE, clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ root: Root; host: HTMLDivElement }> = [];
function mount(element: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement(PrivacyProvider, { defaultPrivate: false }, element)));
  mounted.push({ root, host });
  return { host, root };
}

function setInputVal(el: HTMLInputElement, val: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(el, val);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  clearGoogleDriveToken();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearDriveSyncTracking();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
  delete (globalThis as unknown as { google?: unknown }).google;
});

afterEach(() => {
  vi.useRealTimers();
  while (mounted.length > 0) {
    const item = mounted.pop()!;
    act(() => item.root.unmount());
    item.host.remove();
  }
  clearGoogleDriveToken();
  vi.restoreAllMocks();
});

describe("P0 — Konsolide Varlık Detayı Gerçek holdingId ve Poka-Yoke", () => {
  const portfolios: CustomPortfolio[] = [
    { id: "pf-1", name: "BinanceTR", createdAt: "2026-01-01T00:00:00.000Z" },
    { id: "pf-2", name: "Soğuk Cüzdan", createdAt: "2026-01-02T00:00:00.000Z" },
  ];
  const holdings: HoldingRecord[] = [
    {
      id: "h-arb-1", symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO", currency: "USD",
      quantity: "100", marketValueTry: "4000.00", costTry: "3000.00", portfolioId: "pf-1",
      trades: [{
        id: "tr-1", side: "buy", tradeDate: "2026-12-01", quantity: "100", unitPrice: "0.80",
        feeAmount: "0", currency: "USD", fxAtTradeDate: "37.50", costTry: "3000.00", costUsdHistorical: "80.00",
      }],
    },
    {
      id: "h-arb-2", symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO", currency: "USD",
      quantity: "50", marketValueTry: "2000.00", costTry: "1800.00", portfolioId: "pf-2",
      trades: [{
        id: "tr-2", side: "buy", tradeDate: "2026-12-02", quantity: "50", unitPrice: "0.90",
        feeAmount: "0", currency: "USD", fxAtTradeDate: "40.00", costTry: "1800.00", costUsdHistorical: "45.00",
      }],
    },
  ];

  it("2. portföy işlemini gerçek holdingId ile düzenler/siler, tüm portföylerde kur günceller ve konsolide menüde tekil Düzenle/Sil'i kilitler", async () => {
    const onUpdateTrade = vi.fn();
    const onDeleteTrade = vi.fn();
    const onRefreshHistoricalFx = vi.fn(async () => undefined);

    const { host } = mount(
      createElement(PortfolioManagerCard, {
        holdings, portfolios, usdTryRate: "40.00",
        onUpdateTrade, onDeleteTrade, onRefreshHistoricalFx,
        onUpdateHolding: vi.fn(), onRemoveHolding: vi.fn(),
      }),
    );

    const groupBtn = host.querySelector<HTMLButtonElement>('[data-testid="category-group-toggle-CRYPTO"]');
    if (groupBtn && groupBtn.getAttribute("aria-expanded") !== "true") act(() => groupBtn.click());
    const detailBtn = host.querySelector<HTMLButtonElement>('[data-testid="holding-detail-trigger-h-arb-1"]');
    expect(detailBtn).not.toBeNull();
    act(() => detailBtn!.click());

    expect(document.body.querySelector('[data-testid="trade-portfolio-badge-tr-1"]')?.textContent).toBe("BinanceTR");
    expect(document.body.querySelector('[data-testid="trade-portfolio-badge-tr-2"]')?.textContent).toBe("Soğuk Cüzdan");

    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="trade-row-toggle-tr-2"]')!.click(); });
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="trade-edit-btn-tr-2"]')!.click(); });
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="trade-edit-price"]')!, "0.95");
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="trade-edit-save"]')!.click(); });
    expect(onUpdateTrade).toHaveBeenCalledWith("h-arb-2", "tr-2", expect.objectContaining({ unitPrice: "0.95" }));

    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="trade-delete-btn-tr-2"]')!.click(); });
    expect(onDeleteTrade).toHaveBeenCalledWith("h-arb-2", "tr-2");

    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="holding-detail-more-btn"]')!.click(); });
    expect(document.body.querySelector('[data-testid="holding-detail-menu-edit"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="holding-delete-btn"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="holding-detail-menu-consolidated-note"]')).not.toBeNull();

    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="holding-refresh-historical-fx-btn"]')!.click();
    });
    expect(onRefreshHistoricalFx).toHaveBeenCalledTimes(2);
    expect(onRefreshHistoricalFx).toHaveBeenNthCalledWith(1, "h-arb-1");
    expect(onRefreshHistoricalFx).toHaveBeenNthCalledWith(2, "h-arb-2");

    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="detail-breakdown-open-h-arb-2"]')!.click(); });
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="holding-detail-more-btn"]')!.click(); });
    expect(document.body.querySelector('[data-testid="holding-detail-menu-edit"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="holding-delete-btn"]')).not.toBeNull();
  });
});

describe("P1 — Google Drive User-Gesture, Yeniden Bağlanma Kilidi ve Timer/dirtyAt Temizliği", () => {
  it("Hesap Değiştir tıklamasında popup senkron açılır ve disconnect exchange'den önce tamamlanır", async () => {
    const userState: StoredAppState = { ...createDefaultState(), isDemoData: false };
    writeDriveAutoSyncEnabled(true);
    let requestCodeCalledSync = false;
    let resolveDisconnect!: () => void;
    const events: string[] = [];

    (globalThis as unknown as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initCodeClient: (cfg: { callback: (res: { code: string; scope: string }) => void }) => ({
            requestCode: () => {
              requestCodeCalledSync = true;
              events.push("requestCode");
              cfg.callback({ code: "code-switch", scope: DRIVE_APPDATA_SCOPE });
            },
          }),
        },
      },
    };

    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/drive/disconnect") {
        events.push("disconnect:start");
        return new Promise<Response>((resolve) => {
          resolveDisconnect = () => {
            events.push("disconnect:end");
            resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
          };
        });
      }
      if (url === "/api/auth/drive/exchange") {
        events.push("exchange");
        return Promise.resolve(new Response(JSON.stringify({ accessToken: "tok-new", expiresIn: 3600 }), { status: 200 }));
      }
      if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
        return Promise.resolve(new Response(JSON.stringify({ files: [] }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ code: "NO_COOKIE" }), { status: 401 }));
    }));

    const { host } = mount(
      createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, { state: userState, onRestoreState: vi.fn() })),
    );
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });

    act(() => { host.querySelector<HTMLButtonElement>('[data-testid="drive-switch-account-btn"]')!.click(); });
    expect(requestCodeCalledSync).toBe(true);
    expect(events).toContain("requestCode");
    expect(events).not.toContain("exchange");

    await act(async () => { resolveDisconnect(); await new Promise((r) => setTimeout(r, 30)); });
    expect(events.indexOf("disconnect:end")).toBeLessThan(events.indexOf("exchange"));
  });

  it("Bağlantıyı Kes sonrası dirtyAt sıfırlanır, 3sn timer iptal olur ve yeniden bağlanınca oto-senkron açılır (manuel kapatma korunur)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    writeDriveAutoSyncEnabled(true);
    let uploadCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/drive/disconnect") return new Response(JSON.stringify({ ok: true }), { status: 200 });
      if (url.includes("/upload/drive/v3/files")) {
        uploadCalls += 1;
        return new Response(JSON.stringify({ id: "f1", modifiedTime: "2026-12-10T10:00:00.000Z" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: "NO_COOKIE" }), { status: 401 });
    }));

    const baseDef = createDefaultState();
    const state1: StoredAppState = {
      ...baseDef, isDemoData: false,
      holdings: [{ ...baseDef.holdings[0]!, id: "h-sync-1", symbol: "THYAO.IS" }],
    };
    const { host, root } = mount(
      createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, { state: state1, onRestoreState: vi.fn() })),
    );

    const state2: StoredAppState = {
      ...state1,
      holdings: [...state1.holdings, { ...baseDef.holdings[0]!, id: "h-sync-2", symbol: "ASELS.IS", marketValueTry: "5000.00" }],
    };
    act(() => {
      root.render(createElement(PrivacyProvider, { defaultPrivate: false },
        createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, { state: state2, onRestoreState: vi.fn() })),
      ));
    });
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();

    await act(async () => { host.querySelector<HTMLButtonElement>('[data-testid="drive-disconnect-btn"]')!.click(); });
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    expect(window.localStorage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY)).toBe("0");

    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(uploadCalls).toBe(0);

    expect(enableDriveAutoSyncOnFirstConnect()).toBe(true);
    expect(window.localStorage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY)).toBe("1");

    let ctrl!: DriveAutoSyncController;
    function SyncHarness() { ctrl = useDriveAutoSync({ state: state2, hydrated: true, onRestoreState: vi.fn() }); return null; }
    mount(createElement(ActionToastProvider, null, createElement(SyncHarness)));
    act(() => ctrl.toggleAutoSync(false));
    expect(window.localStorage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY)).toBe("0");
    expect(enableDriveAutoSyncOnFirstConnect()).toBe(false);
    expect(window.localStorage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY)).toBe("0");
    updateDriveSyncMeta({ dirtyAt: null });
  });
});

describe("P1 — unitPriceTry Hassasiyeti ve isHoldingPriceStale24h Hafta Sonu Koruması", () => {
  it("unitPriceTry 7 haneli sahte kesir üretmez, gerçek ondalıkları korur", () => {
    expect(unitPriceTry("1000", "194.931785")).toBe("5.13");
    expect(unitPriceTry("105.10", "10.00000314")).toBe("10.51");
    expect(unitPriceTry("123.45", "10")).toBe("12.345");
    expect(unitPriceTry("109.81", "1000")).toBe("0.10981");
    expect(unitPriceTry("0.01234", "1000")).toBe("0.00001234");
  });

  it("isHoldingPriceStale24h hafta sonu kapalı piyasaları stale saymaz ve taze priceAsOf'u önceliklendirir", () => {
    const fri18 = "2026-12-11T18:00:00+03:00";
    const sun22 = Date.parse("2026-12-13T22:00:00+03:00");
    const mon10 = Date.parse("2026-12-14T10:00:00+03:00");
    const tue12 = Date.parse("2026-12-15T12:00:00+03:00");

    expect(isHoldingPriceStale24h({ assetClass: "BIST", priceAsOf: fri18 }, sun22)).toBe(false);
    expect(isHoldingPriceStale24h({ assetClass: "US_EQUITY", priceAsOf: fri18 }, mon10)).toBe(false);
    expect(isHoldingPriceStale24h({ assetClass: "FUND", priceAsOf: fri18 }, mon10)).toBe(false);
    expect(isHoldingPriceStale24h({ assetClass: "FUND", priceAsOf: fri18 }, tue12)).toBe(true);

    const wed10 = "2026-12-09T10:00:00+03:00";
    const thu12 = Date.parse("2026-12-10T12:00:00+03:00");
    expect(isHoldingPriceStale24h({ assetClass: "BIST", priceAsOf: wed10 }, thu12)).toBe(true);
    expect(
      isHoldingPriceStale24h({ assetClass: "BIST", priceAsOf: "2026-12-10T11:00:00+03:00", staleSince: "2026-12-01T10:00:00+03:00" }, thu12),
    ).toBe(false);
    expect(
      isHoldingPriceStale24h({ assetClass: "CRYPTO", priceAsOf: "2026-12-09T10:00:00Z" }, Date.parse("2026-12-10T12:00:00Z")),
    ).toBe(true);
  });
});

describe("P2 — Grafik Min/Max Hassasiyeti, Nakit Akışı Kuruş Eşleşmesi ve Mükerrer Portföy Adı", () => {
  it("lockActiveChartSeries ve ChartRangeMinMaxBar 1 altı coin fiyatlarında hassasiyeti korur", () => {
    const pt = (time: string, v: number): OhlcPoint => ({ time, open: v, high: v, low: v, close: v, value: v });
    const pts1: OhlcPoint[] = [pt("2026-12-01", 0.0612), pt("2026-12-02", 0.0845)];
    const locked1 = lockActiveChartSeries(pts1, "area");
    expect(locked1.minValue).toBe("0.0612");
    expect(locked1.maxValue).toBe("0.0845");

    const { host } = mount(createElement(ChartRangeMinMaxBar, { points: pts1, currency: "USD", viewMode: "area" }));
    expect(host.querySelector('[data-testid="chart-period-min"]')?.textContent).toContain("0,0612 USD");
    expect(host.querySelector('[data-testid="chart-period-max"]')?.textContent).toContain("0,0845 USD");

    const pts2: OhlcPoint[] = [pt("2026-12-01", 0.000456), pt("2026-12-02", 0.000789)];
    const locked2 = lockActiveChartSeries(pts2, "area");
    expect(locked2.minValue).toBe("0.000456");
    expect(locked2.maxValue).toBe("0.000789");
  });

  it("summarizeActiveMonthCashflow sonraki aylarda kuruş farkı veya not eşleşmesiyle bağımsız kaydı yutmaz; mükerrer uyarı portföy adını gösterir", () => {
    const tpl = createRecurringTemplate({
      id: "t-salary", title: "Maaş", flowType: "FIXED_INCOME", category: "SALARY",
      amount: "80000.00", currency: "TRY", dayOfMonth: 5, startMonth: "2026-01",
    });

    const kurusManual = [createCashflowEntry({ id: "m-kurus", flowType: "FIXED_INCOME", category: "SALARY", amount: "80000.45", currency: "TRY", flowDate: "2026-12-05" })];
    const res1 = summarizeActiveMonthCashflow(kurusManual, [tpl], "2026-12");
    expect(res1.recurringTemplateCount).toBe(1);
    expect(res1.totalIncome).toBe("160000.45");

    const noteManual = [createCashflowEntry({ id: "m-note", flowType: "FIXED_INCOME", category: "SALARY", amount: "82500.00", currency: "TRY", flowDate: "2026-12-05", note: "Maaş" })];
    const res2 = summarizeActiveMonthCashflow(noteManual, [tpl], "2026-12");
    expect(res2.recurringTemplateCount).toBe(1);
    expect(res2.totalIncome).toBe("162500.00");

    const portfolios: CustomPortfolio[] = [{ id: "pf-b", name: "BinanceTR" }];
    const dupHoldings: HoldingRecord[] = [{
      id: "h-dup", symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO", currency: "USD",
      quantity: "100", marketValueTry: "4000", costTry: "3000", portfolioId: "pf-b",
      trades: [{
        id: "tr-d1", side: "buy", tradeDate: "2026-12-01", quantity: "100", unitPrice: "0.80",
        feeAmount: "0", currency: "USD", fxAtTradeDate: "37.50", costTry: "3000", costUsdHistorical: "80",
      }],
    }];
    const match = findDuplicateManualTrade(
      dupHoldings,
      { symbol: "ARBUSDT", assetClass: "CRYPTO", side: "buy", quantity: "100", unitPrice: "0.80", tradeDate: "2026-12-01" },
      portfolios,
    );
    expect(match?.portfolioName).toBe("BinanceTR");
    const { host } = mount(createElement(DuplicateTradeWarningBanner, { match: match!, onCancel: vi.fn(), onConfirm: vi.fn() }));
    expect(host.textContent).toContain("BinanceTR portföyünde");
  });
});
