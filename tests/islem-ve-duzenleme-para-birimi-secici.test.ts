// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HoldingEditPatch, HoldingRecord, PortfolioTradeSubmitInput } from "@/components/dashboard/recordTypes";
import { TradeEntrySingleForm } from "@/components/portfolio/TradeEntrySingleForm";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";

const ARB_TRY: HoldingRecord = {
  id: "h-arb",
  symbol: "ARB",
  name: "Arbitrum",
  assetClass: "CRYPTO",
  currency: "TRY",
  quantity: "11080.00000000",
  marketValueTry: "58502.40",
  costTry: "270475.00",
  fxAtTradeDate: "40.000000",
  costUsdHistorical: "6761.88",
};

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("İşlem Ekle ve Varlık Düzenle — TRY / USD Para Birimi Seçicisi", () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("TradeEntrySingleForm: TRY kayıtlı varlıkta USD seçilip dolarla işlem girilebilir", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true, rate: "50.00" }), { status: 200 })),
    );
    const submitted: PortfolioTradeSubmitInput[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(TradeEntrySingleForm, {
            holdings: [ARB_TRY],
            usdTryRate: "50.00",
            presetHolding: ARB_TRY,
            initialSide: "buy",
            onClose: () => undefined,
            onSubmitTrade: (input) => { submitted.push(input); },
          }),
        ),
      );
    });

    const usdBtn = host.querySelector<HTMLButtonElement>('[data-testid="trade-entry-currency-usd"]');
    expect(usdBtn).not.toBeNull();
    await act(async () => {
      usdBtn!.click();
    });
    expect(usdBtn!.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="trade-entry-mode-amount"]')?.textContent).toContain("USD");

    const qtyInput = host.querySelector<HTMLInputElement>('[data-testid="trade-entry-qty"]')!;
    const priceInput = host.querySelector<HTMLInputElement>('[data-testid="trade-entry-price"]')!;
    const form = host.querySelector("form")!;

    await act(async () => {
      setInputValue(qtyInput, "200");
      setInputValue(priceInput, "0.50");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(submitted).toHaveLength(1);
    expect(submitted[0].currency).toBe("USD");
    expect(submitted[0].quantity).toBe("200");
    expect(submitted[0].unitPrice).toBe("0.5");
    await act(async () => {
      root.unmount();
    });
  });

  it("HoldingEditSheet: TRY kaydını USD'ye çevirince birim fiyat otomatik dolara döner ve patch.currency='USD' iletilir", async () => {
    const saved: HoldingEditPatch[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(HoldingEditSheet, {
            holding: ARB_TRY,
            usdTryRate: "50.00",
            onClose: () => undefined,
            onSave: (patch) => saved.push(patch),
          }),
        ),
      );
    });

    const usdBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="holding-edit-currency-usd"]');
    expect(usdBtn).not.toBeNull();
    await act(async () => {
      usdBtn!.click();
    });

    const priceInput = document.body.querySelector<HTMLInputElement>('[data-testid="holding-edit-price"]')!;
    // 270475 / 11080 / 40 = 0.6102775...
    expect(Number(priceInput.value)).toBeCloseTo(0.6103, 3);

    const form = document.body.querySelector('[data-testid="holding-edit-sheet"] form')!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(saved).toHaveLength(1);
    expect(saved[0].currency).toBe("USD");
    expect(saved[0].costTry).toBe("270475");
    await act(async () => {
      root.unmount();
    });
  });
});
