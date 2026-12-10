// @vitest-environment happy-dom
import Decimal from "decimal.js";
import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commitBulkAssetsToState, type BulkHoldingCommitInput } from "@/components/dashboard/bulkAssetCommit";
import {
  MAX_HISTORICAL_FX_CONCURRENCY,
  clearHistoricalFxCache,
  fetchHistoricalUsdTryRates,
} from "@/components/dashboard/historicalFxClient";
import {
  applyHistoricalFxRatesToState,
  collectUniqueTradeDates,
  formatHistoricalFxRefreshToast,
} from "@/components/dashboard/historicalFxReprice";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TradeEntrySingleForm } from "@/components/portfolio/TradeEntrySingleForm";
import { TradeRowEditPanel } from "@/components/portfolio/TradeRowEditPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ActionToastProvider, useActionToast } from "@/components/ui/ActionToastProvider";
import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  replayHoldingTrades,
  type CustomPortfolio,
  type PortfolioTradeRecord,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PORTFOLIOS: CustomPortfolio[] = [{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME }];
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function mount(node: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  await act(async () => {
    root.render(node);
  });
  return host;
}

function setNativeInput(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function flushAsync() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    await act(async () => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  clearHistoricalFxCache();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("Tarihsel USD/TRY Kuru — Otomatik Çekim, Önbellek, Poka-Yoke ve Toplu Güncelleme", () => {
  it("istemci kur çözücü en fazla 4 eşzamanlı istek atar, aynı tarihi 1 kez çeker ve 0/NaN/fallback reddeder", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const requestedDates: string[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const date = new URL(String(input), "http://localhost").searchParams.get("date") ?? "";
      requestedDates.push(date);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;

      if (date === "2024-01-02") return jsonRes({ found: true, usdTry: "0", isFallback: false });
      if (date === "2024-01-03") return jsonRes({ found: true, usdTry: "NaN", isFallback: false });
      if (date === "2024-01-04") return jsonRes({ found: true, usdTry: "36.00", isFallback: true });
      if (date === "2024-01-05") return jsonRes({ found: false }, 404);
      return jsonRes({ found: true, usdTry: "32.125", isFallback: false, source: "tcmb_historical" });
    });

    const batch = await fetchHistoricalUsdTryRates(
      ["2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05", "2024-01-06", "2024-01-07", "2024-01-08", "2024-01-06"],
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(maxInFlight).toBeLessThanOrEqual(MAX_HISTORICAL_FX_CONCURRENCY);
    expect(requestedDates.filter((d) => d === "2024-01-06")).toHaveLength(1);
    expect(batch.ratesByDate.get("2024-01-06")).toBe("32.125000");
    expect(batch.ratesByDate.has("2024-01-02")).toBe(false);
    expect(batch.ratesByDate.has("2024-01-03")).toBe(false);
    expect(batch.ratesByDate.has("2024-01-04")).toBe(false);
    expect(batch.ratesByDate.has("2024-01-05")).toBe(false);
    expect(batch.failedDates).toEqual(expect.arrayContaining(["2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05"]));

    const beforeCalls = mockFetch.mock.calls.length;
    const cachedBatch = await fetchHistoricalUsdTryRates(["2024-01-06"], {
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(cachedBatch.ratesByDate.get("2024-01-06")).toBe("32.125000");
    expect(mockFetch.mock.calls.length).toBe(beforeCalls);
  });

  it("CSV aktarımında Kur boş satırlar için benzersiz tarih başına 1 istek atar ve decimal.js ile mühürler", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const date = new URL(String(input), "http://localhost").searchParams.get("date") ?? "";
        calls.push(date);
        if (date === "2025-02-05") return jsonRes({ found: true, usdTry: "35.9329", isFallback: false });
        if (date === "2024-03-09") return jsonRes({ found: true, usdTry: "32.0500", isFallback: false });
        throw new Error("Ağ hatası");
      }),
    );

    const committed: Array<readonly BulkHoldingCommitInput[]> = [];
    const csv = [
      "Tarih;Sembol;Piyasa;İşlem Tipi;Adet;Birim Fiyat;Para Birimi;Kur",
      "2025-02-05;AAPL;US;ALIM;2;200;USD;",
      "2024-03-09;AAPL;US;ALIM;1;180;USD;",
      "2025-02-05;MSFT;US;ALIM;1;400;USD;",
      "2024-05-10;VOO;US;ALIM;1;480;USD;31,50",
      "2024-01-01;NVDA;US;ALIM;1;50;USD;",
    ].join("\n");

    const host = await mount(
      createElement(
        ActionToastProvider,
        null,
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(SimpleCsvImportPanel, {
            portfolios: PORTFOLIOS,
            defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
            defaultUsdTryRate: "36.00",
            initialCsvText: csv,
            onCommitImportedTransactions: (_txs, items) => committed.push(items),
          }),
        ),
      ),
    );

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click();
    });
    await flushAsync();

    expect(calls.sort()).toEqual(["2024-01-01", "2024-03-09", "2025-02-05"]);
    expect(committed).toHaveLength(1);

    const baseState: StoredAppState = { ...createDefaultState(), holdings: [], portfolios: PORTFOLIOS, usdTryRate: "36.00" };
    const stored = commitBulkAssetsToState(baseState, committed[0]!, (p, i) => `${p}-csv-${i}`);
    const aapl = stored.state.holdings.find((h) => h.symbol === "AAPL")!;
    expect(aapl.trades?.map((t) => [t.tradeDate, t.fxAtTradeDate])).toEqual([
      ["2024-03-09", "32.050000"],
      ["2025-02-05", "35.932900"],
    ]);

    const expectedAaplCostTry = new Decimal("180").mul("32.05").plus(new Decimal("400").mul("35.9329")).toFixed(2);
    expect(aapl.costTry).toBe(expectedAaplCostTry);
    expect(stored.state.holdings.find((h) => h.symbol === "VOO")!.trades![0].fxAtTradeDate).toBe("31.500000");
    expect(stored.state.holdings.find((h) => h.symbol === "NVDA")!.trades![0].fxAtTradeDate).toBe("36.000000");
    expect(host.querySelector('[data-testid="action-toast-banner"]')?.textContent).toContain("mevcut kur kullanıldı");
  });

  it("HoldingTradeHistorySection ve PortfolioManagerCard butonları kurları yeniden mühürler, 0 kurda mevcut kuru korur", async () => {
    const initialReplay = replayHoldingTrades("h-usd", [
      { id: "tr-1", side: "buy", tradeDate: "2024-03-09", quantity: "10", unitPrice: "100", feeAmount: "0", currency: "USD", fxAtTradeDate: "36.000000" },
      { id: "tr-2", side: "buy", tradeDate: "2025-02-05", quantity: "10", unitPrice: "120", feeAmount: "0", currency: "USD", fxAtTradeDate: "36.000000" },
      { id: "tr-3", side: "buy", tradeDate: "2024-06-15", quantity: "5", unitPrice: "100", feeAmount: "0", currency: "USD", fxAtTradeDate: "33.330000" },
    ]);
    const secondReplay = replayHoldingTrades("h-try", [
      { id: "tr-try-1", side: "buy", tradeDate: "2025-02-05", quantity: "100", unitPrice: "250", feeAmount: "0", currency: "TRY", fxAtTradeDate: "36.000000" },
    ]);

    const seedState: StoredAppState = {
      ...createDefaultState(),
      portfolios: PORTFOLIOS,
      usdTryRate: "36.00",
      holdings: [
        {
          id: "h-usd", symbol: "VOO", name: "Vanguard S&P 500", assetClass: "US_EQUITY", currency: "USD",
          quantity: initialReplay.openQuantity, marketValueTry: "100000.00", costTry: initialReplay.openCostTry,
          costUsdHistorical: initialReplay.openCostUsdHistorical, averageCostTry: initialReplay.averageCostTry,
          averageCostUsdHistorical: initialReplay.averageCostUsdHistorical, trades: initialReplay.trades,
          portfolioId: DEFAULT_PORTFOLIO_ID,
        },
        {
          id: "h-try", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY",
          quantity: secondReplay.openQuantity, marketValueTry: "30000.00", costTry: secondReplay.openCostTry,
          costUsdHistorical: secondReplay.openCostUsdHistorical, averageCostTry: secondReplay.averageCostTry,
          averageCostUsdHistorical: secondReplay.averageCostUsdHistorical, trades: secondReplay.trades,
          portfolioId: DEFAULT_PORTFOLIO_ID,
        },
      ],
    };

    const fetchedDates: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const date = new URL(String(input), "http://localhost").searchParams.get("date") ?? "";
        fetchedDates.push(date);
        if (date === "2024-03-09") return jsonRes({ found: true, usdTry: "32.0500", isFallback: false });
        if (date === "2025-02-05") return jsonRes({ found: true, usdTry: "35.9329", isFallback: false });
        return jsonRes({ found: true, usdTry: "0", isFallback: false });
      }),
    );

    let latestState = seedState;
    function Harness() {
      const [appState, setAppState] = useState<StoredAppState>(seedState);
      const { showToast } = useActionToast();
      const refreshHistoricalFx = async (holdingId?: string) => {
        const dates = collectUniqueTradeDates(appState.holdings, holdingId);
        const batch = await fetchHistoricalUsdTryRates(dates);
        const applied = applyHistoricalFxRatesToState(appState, batch.ratesByDate, {
          holdingId,
          failedDateCount: batch.failedDates.length,
        });
        latestState = applied.state;
        setAppState(applied.state);
        const toast = formatHistoricalFxRefreshToast(applied.summary, holdingId ? "holding" : "portfolio");
        showToast(toast.message, toast.tone);
        return applied.summary;
      };
      return createElement(
        "div",
        null,
        createElement(HoldingDetailSheet, {
          holding: appState.holdings[0],
          usdTryRate: appState.usdTryRate,
          onClose: () => {},
          onRefreshHistoricalFx: () => refreshHistoricalFx("h-usd"),
        }),
        createElement(PortfolioManagerCard, {
          holdings: appState.holdings,
          usdTryRate: appState.usdTryRate,
          portfolios: PORTFOLIOS,
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
          onRefreshHistoricalFx: refreshHistoricalFx,
        }),
      );
    }

    const host = await mount(
      createElement(ActionToastProvider, null, createElement(PrivacyProvider, { defaultPrivate: false }, createElement(Harness))),
    );

    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="holding-detail-more-btn"]')!.click();
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="holding-refresh-historical-fx-btn"]')!.click();
    });
    await flushAsync();

    const updatedVoo = latestState.holdings.find((h) => h.id === "h-usd")!;
    expect(updatedVoo.trades!.find((t) => t.id === "tr-1")?.fxAtTradeDate).toBe("32.050000");
    expect(updatedVoo.trades!.find((t) => t.id === "tr-2")?.fxAtTradeDate).toBe("35.932900");
    expect(updatedVoo.trades!.find((t) => t.id === "tr-3")?.fxAtTradeDate).toBe("33.330000");

    const expectedCostTry = new Decimal("1000").mul("32.05").plus(new Decimal("500").mul("33.33")).plus(new Decimal("1200").mul("35.9329")).toFixed(2);
    expect(updatedVoo.costTry).toBe(expectedCostTry);
    expect(updatedVoo.averageCostTry).toBe(new Decimal(expectedCostTry).div("25").toFixed(4));
    expect(host.querySelector('[data-testid="action-toast-banner"]')?.textContent).toContain("2 işlemin tarihsel kuru güncellendi");

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="portfolio-more-menu-btn"]')!.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="portfolio-refresh-historical-fx-btn"]')!.click();
    });
    await flushAsync();

    expect(fetchedDates.filter((d) => d === "2025-02-05")).toHaveLength(1);
    const updatedThyao = latestState.holdings.find((h) => h.id === "h-try")!;
    expect(updatedThyao.trades![0].fxAtTradeDate).toBe("35.932900");
    expect(updatedThyao.costUsdHistorical).toBe(new Decimal("25000").div("35.9329").toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4));
  });

  it("TradeEntrySingleForm ve TradeRowEditPanel tarih değişince otomatik kur çeker, elle girilen kuru korur", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const date = new URL(String(input), "http://localhost").searchParams.get("date") ?? "";
        if (date === "2025-02-05") return jsonRes({ found: true, usdTry: "35.9329", isFallback: false });
        if (date === "2024-03-09") return jsonRes({ found: true, usdTry: "32.0500", isFallback: false });
        return jsonRes({ found: true, usdTry: "36.0000", isFallback: true });
      }),
    );

    const entryHost = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(TradeEntrySingleForm, {
          holdings: [], usdTryRate: "36.00", portfolios: PORTFOLIOS,
          defaultPortfolioId: DEFAULT_PORTFOLIO_ID, onClose: () => {}, onSubmitTrade: () => {},
        }),
      ),
    );
    await flushAsync();

    const dateInput = entryHost.querySelector<HTMLInputElement>('[data-testid="trade-entry-date"]')!;
    const fxInput = entryHost.querySelector<HTMLInputElement>('[data-testid="trade-entry-fx"]')!;
    await act(async () => setNativeInput(dateInput, "2025-02-05"));
    await flushAsync();
    expect(fxInput.value).toBe("35.9329");

    await act(async () => setNativeInput(fxInput, "37.75"));
    await act(async () => setNativeInput(dateInput, "2024-03-09"));
    await flushAsync();
    expect(fxInput.value).toBe("37.75");

    await act(async () => entryHost.querySelector<HTMLButtonElement>('[data-testid="trade-entry-fx-refresh"]')!.click());
    await flushAsync();
    expect(fxInput.value).toBe("32.05");

    const sampleTrade: PortfolioTradeRecord = {
      id: "tr-edit-1", side: "buy", tradeDate: "2026-01-10", quantity: "10.00000000",
      unitPrice: "100.00000000", feeAmount: "0.00000000", currency: "USD",
      fxAtTradeDate: "36.000000", costTry: "36000.00", costUsdHistorical: "1000.00",
    };
    const editHost = await mount(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(TradeRowEditPanel, { trade: sampleTrade, onCancel: () => {}, onSave: () => {} })),
    );

    const editDate = editHost.querySelector<HTMLInputElement>('[data-testid="trade-edit-date"]')!;
    const editFx = editHost.querySelector<HTMLInputElement>('[data-testid="trade-edit-fx"]')!;
    await act(async () => setNativeInput(editDate, "2025-02-05"));
    await flushAsync();
    expect(editFx.value).toBe("35.9329");

    await act(async () => setNativeInput(editFx, "34.12"));
    await act(async () => setNativeInput(editDate, "2024-03-09"));
    await flushAsync();
    expect(editFx.value).toBe("34.12");

    await act(async () => editHost.querySelector<HTMLButtonElement>('[data-testid="trade-edit-fx-refresh"]')!.click());
    await flushAsync();
    expect(editFx.value).toBe("32.05");
  });
});
