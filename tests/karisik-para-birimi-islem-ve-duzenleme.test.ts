// @vitest-environment happy-dom
import Decimal from "decimal.js";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BulkHoldingCommitInput } from "@/components/dashboard/bulkAssetCommit";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { applyCashflowUpdate, applyHoldingUpdate, restoreStoredRecords } from "@/components/dashboard/recordCrud";
import { applyPortfolioTrade, updateTradeInHolding } from "@/components/dashboard/recordTrade";
import type { CashflowEditPatch, HoldingRecord, PortfolioTradeEditPatch } from "@/components/dashboard/recordTypes";
import { BulkAssetEntryForm } from "@/components/entry/BulkAssetEntryForm";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { DEFAULT_PORTFOLIO_ID, DEFAULT_PORTFOLIO_NAME } from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function emptyRealState(): StoredAppState {
  return {
    ...createDefaultState(),
    isDemoData: false,
    usdTryRate: "40.00",
    holdings: [],
    cashflows: [],
    quickEntries: [],
    netWorthSnapshots: [],
  };
}

function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Karışık Para Birimi İşlemler, Tarih Kalıcılığı ve Tekil İşlem Düzenleme", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    document.body.innerHTML = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ found: true, usdTry: "42.00", isFallback: false }), { status: 200 })),
    );
  });

  afterEach(async () => {
    while (roots.length > 0) {
      const root = roots.pop()!;
      await act(async () => {
        root.unmount();
      });
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("aynı kripto varlıkta 1. alım TRY (Binance TR) ve 2. alım USD (Binance) kendi para birimiyle kaydedilir ve WAC doğru hesaplanır", () => {
    const step1 = applyPortfolioTrade(
      emptyRealState(),
      {
        symbol: "ARB",
        name: "Arbitrum",
        assetClass: "CRYPTO",
        currency: "TRY",
        side: "buy",
        tradeDate: "2026-10-10",
        quantity: "1000",
        unitPrice: "20",
        feeAmount: "0",
        fxAtTradeDate: "35.00",
        note: "Binance TR",
      },
      { tradeId: "tr-arb-try", holdingId: "h-arb" },
    );

    expect(step1.holding.currency).toBe("TRY");
    expect(step1.holding.trades?.[0]?.currency).toBe("TRY");
    expect(step1.holding.costTry).toBe("20000.00");

    // 2. alım aynı ARB varlığına USD (Binance) olarak eklenir
    const step2 = applyPortfolioTrade(
      step1.state,
      {
        holdingId: step1.holding.id,
        symbol: "ARB",
        name: "Arbitrum",
        assetClass: "CRYPTO",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-11-05",
        quantity: "1000",
        unitPrice: "0.50",
        feeAmount: "0",
        fxAtTradeDate: "40.00",
        note: "Binance Global",
      },
      { tradeId: "tr-arb-usd", holdingId: "h-arb-unused" },
    );

    expect(step2.holding.trades).toHaveLength(2);
    expect(step2.holding.trades?.[0]?.currency).toBe("TRY");
    expect(step2.holding.trades?.[1]?.currency).toBe("USD");
    expect(step2.holding.trades?.[1]?.costTry).toBe("20000.00");
    expect(step2.holding.trades?.[1]?.costUsdHistorical).toBe("500.0000");

    const expectedUsdTotal = new Decimal("20000").div("35").plus("500");
    const expectedAvgUsd = expectedUsdTotal.div("2000");
    expect(step2.holding.quantity).toBe("2000.00000000");
    expect(step2.holding.costTry).toBe("40000.00");
    expect(step2.holding.averageCostTry).toBe("20.0000");
    expect(step2.holding.costUsdHistorical).toBe(expectedUsdTotal.toDecimalPlaces(4).toFixed(4));
    expect(step2.holding.averageCostUsdHistorical).toBe(expectedAvgUsd.toDecimalPlaces(4).toFixed(4));

    const step3 = applyPortfolioTrade(
      step2.state,
      {
        holdingId: step2.holding.id,
        symbol: "ARB",
        name: "Arbitrum",
        assetClass: "CRYPTO",
        currency: "USD",
        side: "sell",
        tradeDate: "2026-11-20",
        quantity: "500",
        unitPrice: "0.80",
        feeAmount: "0",
        fxAtTradeDate: "42.00",
      },
      { tradeId: "tr-arb-sell", holdingId: "h-arb-unused2" },
    );
    expect(step3.holding.quantity).toBe("1500.00000000");
    expect(step3.holding.costTry).toBe("30000.00");
    expect(step3.holding.realizedPnlTry).toBe("6800.00");
  });

  it("BulkAssetEntryForm varsayılan para birimini sembolden çıkarır ama kullanıcı kripto/altın için TRY/USD seçebilir", async () => {
    const committed: Array<readonly BulkHoldingCommitInput[]> = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(BulkAssetEntryForm, {
            portfolios: [{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME }],
            selectedPortfolioId: DEFAULT_PORTFOLIO_ID,
            onSelectPortfolio: () => undefined,
            defaultTradeDate: "2026-11-10",
            onCommitAssets: (items) => committed.push(items),
          }),
        ),
      );
    });

    const symbolInput = host.querySelector<HTMLInputElement>('[data-testid="bulk-input-symbol"]')!;
    const qtyInput = host.querySelector<HTMLInputElement>('[data-testid="bulk-input-quantity"]')!;
    const priceInput = host.querySelector<HTMLInputElement>('[data-testid="bulk-input-price"]')!;
    const tryBtn = host.querySelector<HTMLButtonElement>('[data-testid="bulk-currency-try"]')!;
    const usdBtn = host.querySelector<HTMLButtonElement>('[data-testid="bulk-currency-usd"]')!;
    const saveBtn = host.querySelector<HTMLButtonElement>('[data-testid="bulk-single-save"]')!;

    await act(async () => {
      setInputValue(symbolInput, "BTC");
    });
    expect(usdBtn.getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      tryBtn.click();
      setInputValue(qtyInput, "0.1");
      setInputValue(priceInput, "3500000");
    });
    expect(tryBtn.getAttribute("aria-pressed")).toBe("true");
    await act(async () => {
      saveBtn.click();
    });

    expect(committed).toHaveLength(1);
    expect(committed[0]?.[0]).toMatchObject({ symbol: "BTC", currency: "TRY" });
  });

  it("tek işlemli varlıkta Ekim -> Kasım tarih değişikliği trades[0] ile senkron kalır ve restoreStoredRecords sonrası geri dönmez", () => {
    const bought = applyPortfolioTrade(
      emptyRealState(),
      {
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        side: "buy",
        tradeDate: "2026-10-15",
        quantity: "100",
        unitPrice: "280",
        fxAtTradeDate: "38.00",
      },
      { tradeId: "tr-thyao-1", holdingId: "h-thyao" },
    );

    const editedState = applyHoldingUpdate(bought.state, bought.holding.id, {
      tradeDate: "2026-11-20",
      fxAtTradeDate: "40.00",
    });

    const edited = editedState.holdings[0]!;
    expect(edited.tradeDate).toBe("2026-11-20");
    expect(edited.trades?.[0]?.tradeDate).toBe("2026-11-20");
    expect(edited.fxAtTradeDate).toBe("40.000000");
    expect(edited.trades?.[0]?.fxAtTradeDate).toBe("40.000000");
    expect(edited.costTry).toBe("28000.00");
    expect(edited.costUsdHistorical).toBe("700.0000");
    expect(edited.averageCostUsdHistorical).toBe("7.0000");

    const restored = restoreStoredRecords(emptyRealState(), editedState);
    const restoredHolding = restored.holdings[0]!;
    expect(restoredHolding.tradeDate).toBe("2026-11-20");
    expect(restoredHolding.trades?.[0]?.tradeDate).toBe("2026-11-20");
    expect(restoredHolding.costUsdHistorical).toBe("700.0000");
  });

  it("çok işlemli varlıkta updateTradeInHolding ve HoldingDetailSheet işlem düzenleme + HoldingEditSheet uyarısı doğru çalışır", async () => {
    const first = applyPortfolioTrade(
      emptyRealState(),
      {
        symbol: "BTC",
        name: "Bitcoin",
        assetClass: "CRYPTO",
        currency: "TRY",
        side: "buy",
        tradeDate: "2026-10-10",
        quantity: "1",
        unitPrice: "3200000",
        fxAtTradeDate: "40.00",
      },
      { tradeId: "tr-btc-1", holdingId: "h-btc" },
    );
    const second = applyPortfolioTrade(
      first.state,
      {
        holdingId: first.holding.id,
        symbol: "BTC",
        name: "Bitcoin",
        assetClass: "CRYPTO",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-10-25",
        quantity: "1",
        unitPrice: "90000",
        fxAtTradeDate: "40.00",
      },
      { tradeId: "tr-btc-2", holdingId: "h-btc-unused" },
    );

    const updated = updateTradeInHolding(second.state, second.holding.id, "tr-btc-2", {
      tradeDate: "2026-11-18",
      unitPrice: "100000",
      currency: "USD",
      fxAtTradeDate: "42.00",
      note: "Düzeltilmiş Binance alımı",
    });

    expect(updated.holding.costTry).toBe("7400000.00");
    expect(updated.holding.averageCostTry).toBe("3700000.0000");
    expect(updated.holding.costUsdHistorical).toBe("180000.0000");
    expect(updated.holding.averageCostUsdHistorical).toBe("90000.0000");
    expect(updated.holding.tradeDate).toBe("2026-11-18");
    expect(updated.holding.trades?.find((t) => t.id === "tr-btc-2")?.note).toBe("Düzeltilmiş Binance alımı");

    const patches: Array<{ tradeId: string; patch: PortfolioTradeEditPatch }> = [];
    const detailHost = document.createElement("div");
    document.body.appendChild(detailHost);
    const detailRoot = createRoot(detailHost);
    roots.push(detailRoot);

    await act(async () => {
      detailRoot.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(HoldingDetailSheet, {
            holding: second.holding as HoldingRecord,
            usdTryRate: "42.00",
            onClose: () => undefined,
            onUpdateTrade: (tradeId, patch) => patches.push({ tradeId, patch }),
          }),
        ),
      );
    });

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="trade-row-toggle-tr-btc-2"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="trade-edit-btn-tr-btc-2"]')!.click();
    });
    await act(async () => {
      setInputValue(document.querySelector<HTMLInputElement>('[data-testid="trade-edit-date"]')!, "2026-11-18");
      setInputValue(document.querySelector<HTMLInputElement>('[data-testid="trade-edit-price"]')!, "95000");
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="trade-edit-save"]')!.click();
    });

    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({
      tradeId: "tr-btc-2",
      patch: { tradeDate: "2026-11-18", unitPrice: "95000", currency: "USD" },
    });

    const editHost = document.createElement("div");
    document.body.appendChild(editHost);
    const editRoot = createRoot(editHost);
    roots.push(editRoot);
    await act(async () => {
      editRoot.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(HoldingEditSheet, {
            holding: second.holding,
            usdTryRate: "42.00",
            onClose: () => undefined,
            onSave: () => undefined,
          }),
        ),
      );
    });
    expect(document.querySelector('[data-testid="holding-edit-multi-trade-note"]')?.textContent).toContain("İşlem Geçmişi");
  });

  it("CashflowEditSheet ve applyCashflowUpdate ile Ekim -> Kasım tarih değişikliği anında ve kalıcı uygulanır", async () => {
    const entry = {
      id: "cf-ekim",
      flowType: "INCOME" as const,
      category: "SALARY" as const,
      amount: "95000.00",
      currency: "TRY" as const,
      flowDate: "2026-10-15",
      isRecurring: true,
      note: "Maaş",
    };
    const initialState: StoredAppState = { ...emptyRealState(), cashflows: [entry] };
    const patches: CashflowEditPatch[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(CashflowEditSheet, {
            entry,
            onClose: () => undefined,
            onSave: (patch) => patches.push(patch),
          }),
        ),
      );
    });

    await act(async () => {
      setInputValue(document.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-date"]')!, "2026-11-15");
    });
    await act(async () => {
      document.querySelector<HTMLFormElement>('[data-testid="cashflow-edit-sheet"] form')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(patches).toHaveLength(1);
    expect(patches[0]?.flowDate).toBe("2026-11-15");

    const updatedState = applyCashflowUpdate(initialState, "cf-ekim", patches[0]!);
    expect(updatedState.cashflows[0]?.flowDate).toBe("2026-11-15");
    expect(restoreStoredRecords(emptyRealState(), updatedState).cashflows[0]?.flowDate).toBe("2026-11-15");
  });
});
