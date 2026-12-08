// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDefaultState,
  STORAGE_KEY,
} from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type StoreApi = ReturnType<typeof usePortfolioStore>;
type FeedbackApi = ReturnType<typeof useDashboardFeedbackActions>;

const mounted: Root[] = [];

function mountStoreHarness() {
  const ctx: { store: StoreApi | null; feedback: FeedbackApi | null; toasts: string[] } = {
    store: null,
    feedback: null,
    toasts: [],
  };

  function Harness() {
    const store = usePortfolioStore();
    const feedback = useDashboardFeedbackActions(store, (msg) => {
      ctx.toasts.push(msg);
    });
    ctx.store = store;
    ctx.feedback = feedback;
    return null;
  }

  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);

  return {
    ctx,
    mount: async () => {
      await act(async () => {
        root.render(React.createElement(Harness));
      });
    },
  };
}

function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Altın Kullanıcı Akışları — Gerçek Store, localStorage ve Onay Zırhı", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/market/fx")) {
          return new Response(JSON.stringify({ rate: null }), { status: 200 });
        }
        return new Response(JSON.stringify({ items: [], usdTryRate: "36.00" }), { status: 200 });
      }),
    );
  });

  afterEach(async () => {
    for (const root of mounted.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("demo modunda ilk gerçek kayıt: Vazgeç -> Temiz Başla -> Örneklerin Yanına Ekle akışlarını eksiksiz uygular", async () => {
    const { ctx, mount } = mountStoreHarness();
    await mount();

    expect(ctx.store!.isDemoData).toBe(true);
    expect(ctx.store!.state.holdings).toHaveLength(4);
    expect(ctx.store!.state.cashflows).toHaveLength(3);

    const realTrade = {
      symbol: "ASELS.IS",
      name: "Aselsan",
      assetClass: "BIST" as const,
      currency: "TRY" as const,
      side: "buy" as const,
      tradeDate: "2026-11-15",
      quantity: "50",
      unitPrice: "90",
      fxAtTradeDate: "36.00",
    };

    // 1. Vazgeç: demo bozulmaz, yeni kayıt yazılmaz
    await act(async () => {
      ctx.feedback!.recordTrade(realTrade);
    });
    expect(ctx.feedback!.demoConfirmOpen).toBe(true);
    await act(async () => {
      ctx.feedback!.cancelDemoConfirm();
    });
    expect(ctx.feedback!.demoConfirmOpen).toBe(false);
    expect(ctx.store!.isDemoData).toBe(true);
    expect(ctx.store!.state.holdings).toHaveLength(4);
    expect(ctx.store!.state.holdings.some((h) => h.symbol === "ASELS.IS")).toBe(false);

    // 2. Temiz Başla: demo silinir, yalnızca gerçek kayıt kalır
    await act(async () => {
      ctx.feedback!.recordTrade(realTrade);
    });
    expect(ctx.feedback!.demoConfirmOpen).toBe(true);
    await act(async () => {
      ctx.feedback!.confirmCleanStart();
    });
    expect(ctx.store!.isDemoData).toBe(false);
    expect(ctx.store!.state.holdings).toHaveLength(1);
    expect(ctx.store!.state.holdings[0]?.symbol).toBe("ASELS.IS");
    expect(ctx.store!.state.cashflows).toHaveLength(0);

    // 3. Demo'ya dön + Örneklerin Yanına Ekle: ikisi de korunur, demo modu kapanır
    await act(async () => {
      ctx.store!.resetToDemo();
    });
    expect(ctx.store!.isDemoData).toBe(true);
    expect(ctx.store!.state.holdings).toHaveLength(4);

    await act(async () => {
      ctx.feedback!.addHolding({
        symbol: "KCHOL.IS",
        name: "Koç Holding",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "25",
        marketValueTry: "5000.00",
        costTry: "4500.00",
      });
    });
    expect(ctx.feedback!.demoConfirmOpen).toBe(true);
    await act(async () => {
      ctx.feedback!.confirmKeepDemo();
    });
    expect(ctx.store!.isDemoData).toBe(false);
    expect(ctx.store!.state.holdings).toHaveLength(5);
    expect(ctx.store!.state.holdings.some((h) => h.symbol === "KCHOL.IS")).toBe(true);
    expect(ctx.store!.state.holdings.some((h) => h.id === "h-2")).toBe(true);
  });

  it("varlık ekle -> tarihi geri çek -> Gizlilik Modu (****) açıkken ad/tarih düzenle -> sil -> Geri Al -> localStorage reload", async () => {
    const { ctx, mount } = mountStoreHarness();
    await mount();

    // Temiz başla ile gerçek varlık ekle
    await act(async () => {
      ctx.store!.clearAllData();
      ctx.store!.recordTrade({
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        side: "buy",
        tradeDate: "2026-11-20",
        quantity: "100",
        unitPrice: "250",
        fxAtTradeDate: "36.00",
      });
    });
    const holdingId = ctx.store!.state.holdings[0]!.id;

    // Tarihi geri çek
    await act(async () => {
      ctx.store!.updateHolding(holdingId, { tradeDate: "2026-10-10" });
    });
    expect(ctx.store!.state.holdings[0]?.tradeDate).toBe("2026-10-10");

    // Gizlilik Modu (****) açıkken HoldingEditSheet ile yalnızca ad ve tarihi düzenle
    const sheetHost = document.createElement("div");
    document.body.appendChild(sheetHost);
    const sheetRoot = createRoot(sheetHost);
    mounted.push(sheetRoot);

    const onClose = vi.fn();
    await act(async () => {
      sheetRoot.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: true },
          React.createElement(HoldingEditSheet, {
            holding: ctx.store!.state.holdings[0]!,
            usdTryRate: ctx.store!.state.usdTryRate,
            onClose,
            onSave: (patch) => ctx.store!.updateHolding(holdingId, patch),
          }),
        ),
      );
    });

    // RecordEditSheet portal ile document.body'ye render edilir; gizlilik modunda sayısal kutular maskeli (boş) açılır
    const sheetEl = document.body.querySelector<HTMLElement>('[data-testid="holding-edit-sheet"]')!;
    expect(sheetEl).toBeTruthy();
    const qtyInput = sheetEl.querySelector<HTMLInputElement>('[data-testid="holding-edit-qty"]')!;
    const costInput = sheetEl.querySelector<HTMLInputElement>('[data-testid="holding-edit-cost"]')!;
    expect(qtyInput.value).toBe("");
    expect(costInput.value).toBe("");

    // Yalnızca Ad ve Alış tarihi değiştirilip kaydedilir
    const textInputs = Array.from(sheetEl.querySelectorAll<HTMLInputElement>("input")).filter(
      (el) => !el.getAttribute("data-testid"),
    );
    const nameInput = textInputs[1]!;
    const dateInput = sheetEl.querySelector<HTMLInputElement>('[data-testid="holding-edit-date"]')!;

    await act(async () => {
      setInputValue(nameInput, "THY Uzun Vade");
      setInputValue(dateInput, "2026-09-15");
    });
    await act(async () => {
      const form = sheetEl.querySelector("form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Gizli tutarlar 0 veya boş olarak bozulmadan korunmalı
    const edited = ctx.store!.state.holdings[0]!;
    expect(edited.name).toBe("THY Uzun Vade");
    expect(edited.tradeDate).toBe("2026-09-15");
    expect(edited.quantity).toBe("100.00000000");
    expect(edited.costTry).toBe("25000.00");
    expect(edited.marketValueTry).toBe("25000.00");
    expect(edited.unitPrice).toBe("250.00000000");
    expect(edited.fxAtTradeDate).toBe("36.000000");
    expect(edited.updatedAt).toBeTruthy();

    // Sil -> tombstone oluşur, varlık listeden kalkar
    await act(async () => {
      ctx.store!.deleteHolding(holdingId);
    });
    expect(ctx.store!.state.holdings).toHaveLength(0);
    expect(ctx.store!.state.deletedRecords?.[`holding:${holdingId}`]).toBeTruthy();

    // Geri Al -> varlık ve alanları eksiksiz döner, tombstone temizlenir
    await act(async () => {
      ctx.store!.undoLastDelete();
    });
    expect(ctx.store!.state.holdings).toHaveLength(1);
    expect(ctx.store!.state.deletedRecords?.[`holding:${holdingId}`]).toBeUndefined();

    // localStorage'dan yeniden yükle (parseStoredAppState) -> birebir eşleşme
    const raw = window.localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    const reloaded = parseStoredAppState(raw!, createDefaultState());
    expect(reloaded).not.toBeNull();
    const restoredHolding = reloaded!.holdings.find((h) => h.id === holdingId)!;
    expect(restoredHolding).toEqual(ctx.store!.state.holdings[0]);
  });

  it("özel portföy silindiğinde varlıklar trades, tradeDate ve costUsdHistorical kaybetmeden hedef portföye taşınır", async () => {
    const { ctx, mount } = mountStoreHarness();
    await mount();

    let customPortfolioId = "";
    await act(async () => {
      ctx.store!.clearAllData();
      const created = ctx.store!.createPortfolio("Altın ve ABD");
      customPortfolioId = created.id;
    });

    await act(async () => {
      ctx.store!.recordTrade({
        symbol: "VOO",
        name: "Vanguard S&P 500",
        assetClass: "US_EQUITY",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-04-05",
        quantity: "2",
        unitPrice: "500",
        fxAtTradeDate: "35.50",
        portfolioId: customPortfolioId,
      });
      ctx.store!.recordTrade({
        symbol: "VOO",
        name: "Vanguard S&P 500",
        assetClass: "US_EQUITY",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-06-10",
        quantity: "3",
        unitPrice: "520",
        fxAtTradeDate: "36.50",
        portfolioId: customPortfolioId,
      });
    });

    const beforeDelete = structuredClone(ctx.store!.state.holdings[0]!);
    expect(beforeDelete.portfolioId).toBe(customPortfolioId);
    expect(beforeDelete.trades).toHaveLength(2);
    expect(beforeDelete.costUsdHistorical).toBeTruthy();

    await act(async () => {
      ctx.store!.deletePortfolio(customPortfolioId, DEFAULT_PORTFOLIO_ID);
    });

    expect(ctx.store!.portfolios.some((p) => p.id === customPortfolioId)).toBe(false);
    const moved = ctx.store!.state.holdings[0]!;
    expect(moved.portfolioId).toBe(DEFAULT_PORTFOLIO_ID);
    expect(moved.trades).toEqual(beforeDelete.trades);
    expect(moved.tradeDate).toBe(beforeDelete.tradeDate);
    expect(moved.costUsdHistorical).toBe(beforeDelete.costUsdHistorical);
    expect(moved.averageCostTry).toBe(beforeDelete.averageCostTry);
    expect(moved.costTry).toBe(beforeDelete.costTry);
    expect(moved.updatedAt).toBeTruthy();

    const reloaded = parseStoredAppState(window.localStorage.getItem(STORAGE_KEY)!, createDefaultState());
    expect(reloaded?.holdings[0]?.portfolioId).toBe(DEFAULT_PORTFOLIO_ID);
    expect(reloaded?.holdings[0]?.trades).toEqual(beforeDelete.trades);
    expect(reloaded?.holdings[0]?.costUsdHistorical).toBe(beforeDelete.costUsdHistorical);
  });
});
