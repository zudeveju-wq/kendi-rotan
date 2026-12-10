// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BulkAssetEntryForm } from "@/components/entry/BulkAssetEntryForm";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { CustomPortfolioBar } from "@/components/portfolio/CustomPortfolioBar";
import { TradeEntrySingleForm } from "@/components/portfolio/TradeEntrySingleForm";
import { ActionToastProvider, useActionToast } from "@/components/ui/ActionToastProvider";
import { createDefaultPortfolio } from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, "..");
const mountedRoots: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountElement(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push({ host, root });
  act(() => {
    root.render(element);
  });
  return { host, root };
}

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    input instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function ToastTriggerHarness() {
  const { showToast } = useActionToast();
  return createElement(
    "div",
    null,
    createElement(
      "button",
      {
        type: "button",
        "data-testid": "trigger-asset-toast",
        onClick: () => showToast("THYAO portföye eklendi.", "success"),
      },
      "Tetikle",
    ),
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ rate: "36.00", items: [] }), { status: 200 })),
  );
});

afterEach(() => {
  while (mountedRoots.length > 0) {
    const entry = mountedRoots.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Merkezi Onay Bandı (Toast) ve Çift Tıklama Kilidi", () => {
  it("ActionToastProvider erişilebilir onay bandı gösterir, tek tıkla veya süre dolunca kapanır", () => {
    vi.useFakeTimers();
    const { host } = mountElement(
      createElement(ActionToastProvider, null, createElement(ToastTriggerHarness)),
    );

    expect(host.querySelector('[data-testid="action-toast-banner"]')).toBeNull();

    const trigger = host.querySelector<HTMLButtonElement>('[data-testid="trigger-asset-toast"]')!;
    act(() => {
      trigger.click();
    });

    const banner = host.querySelector('[data-testid="action-toast-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute("role")).toBe("status");
    expect(banner?.getAttribute("aria-live")).toBe("polite");
    expect(banner?.className).toContain("kr-action-toast");
    expect(banner?.textContent).toContain("THYAO portföye eklendi.");

    // Tek tıkla kapatma
    const dismissBtn = host.querySelector<HTMLButtonElement>('[data-testid="action-toast-dismiss"]')!;
    act(() => {
      dismissBtn.click();
    });
    expect(host.querySelector('[data-testid="action-toast-banner"]')).toBeNull();

    // Otomatik kapanma
    act(() => {
      trigger.click();
    });
    expect(host.querySelector('[data-testid="action-toast-banner"]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(host.querySelector('[data-testid="action-toast-banner"]')).toBeNull();
  });

  it("mobil onay bandı sabit alt barı ve (+) düğmesini kapatmayacak güvenli ofsete sahiptir", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain(".kr-action-toast");
    expect(css).toContain("bottom: calc(5.75rem + env(safe-area-inset-bottom, 0px))");
    expect(css).toMatch(
      /@media \(min-width: 768px\)\s*\{\s*\.kr-action-toast\s*\{[\s\S]*right:\s*1\.5rem[\s\S]*bottom:\s*1\.5rem/,
    );
  });

  it("BulkAssetEntryForm, SimpleCsvImportPanel ve CashflowAddSheet çift tıklamada mükerrer kayıt yazmaz", async () => {
    const portfolios = [createDefaultPortfolio()];

    // 1) BulkAssetEntryForm tekli kaydet çift tıklama
    const onCommitBulk = vi.fn();
    const bulkMount = mountElement(
      createElement(BulkAssetEntryForm, {
        portfolios,
        selectedPortfolioId: portfolios[0].id,
        onSelectPortfolio: () => {},
        onCommitAssets: onCommitBulk,
      }),
    );
    act(() => {
      setInputValue(bulkMount.host.querySelector('[data-testid="bulk-input-symbol"]')!, "THYAO");
      setInputValue(bulkMount.host.querySelector('[data-testid="bulk-input-quantity"]')!, "10");
    });
    const saveBtn = bulkMount.host.querySelector<HTMLButtonElement>('[data-testid="bulk-single-save"]')!;
    act(() => {
      saveBtn.click();
      saveBtn.click();
    });
    expect(onCommitBulk).toHaveBeenCalledTimes(1);

    // 2) SimpleCsvImportPanel aktarım onayla çift tıklama + toast
    const onCommitCsv = vi.fn();
    const csvMount = mountElement(
      createElement(
        ActionToastProvider,
        null,
        createElement(SimpleCsvImportPanel, {
          portfolios,
          initialCsvText: "Sembol;Adet;Birim Fiyat;Tarih\nTHYAO;50;310;2026-12-01",
          onCommitImportedTransactions: onCommitCsv,
        }),
      ),
    );
    const csvBtn = csvMount.host.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!;
    await act(async () => {
      csvBtn.click();
      csvBtn.click();
    });
    expect(onCommitCsv).toHaveBeenCalledTimes(1);
    expect(csvMount.host.querySelector('[data-testid="action-toast-banner"]')?.textContent).toContain("CSV");

    // 3) CashflowAddSheet kayıt ekle çift tıklama (Portal ile document.body içinde açılır)
    const onAddCashflow = vi.fn();
    mountElement(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-05",
        onClose: () => {},
        onAddCashflow,
      }),
    );
    const cfForm = document.body.querySelector<HTMLFormElement>('[data-testid="cashflow-add-sheet"] form')!;
    expect(cfForm).not.toBeNull();
    act(() => {
      cfForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      cfForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onAddCashflow).toHaveBeenCalledTimes(1);
  });

  it("TradeEntrySingleForm ve CustomPortfolioBar çift tıklamada mükerrer işlem veya portföy oluşturmaz", () => {
    const portfolios = [
      createDefaultPortfolio(),
      { id: "pf-altin", name: "Altınlar", createdAt: "2026-12-01T00:00:00.000Z" },
    ];

    // 1) TradeEntrySingleForm çift submit
    const onSubmitTrade = vi.fn();
    const tradeMount = mountElement(
      createElement(TradeEntrySingleForm, {
        holdings: [],
        usdTryRate: "36.00",
        portfolios,
        defaultPortfolioId: portfolios[0].id,
        onClose: () => {},
        onSubmitTrade,
      }),
    );
    act(() => {
      setInputValue(tradeMount.host.querySelector('input[placeholder*="THYAO"]')!, "THYAO");
      setInputValue(tradeMount.host.querySelector('[data-testid="trade-entry-qty"]')!, "20");
      setInputValue(tradeMount.host.querySelector('[data-testid="trade-entry-price"]')!, "300");
    });
    const tradeForm = tradeMount.host.querySelector("form")!;
    act(() => {
      tradeForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      tradeForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onSubmitTrade).toHaveBeenCalledTimes(1);

    // 2) CustomPortfolioBar portföy silme çift tıklama
    const onDeletePortfolio = vi.fn();
    const pfMount = mountElement(
      createElement(CustomPortfolioBar, {
        portfolios,
        holdings: [],
        activePortfolioId: "pf-altin",
        onSelectPortfolio: () => {},
        onDeletePortfolio,
      }),
    );
    act(() => {
      pfMount.host.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!.click();
    });
    act(() => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="portfolio-delete-open-btn"]')!.click();
    });
    const confirmDeleteBtn = pfMount.host.querySelector<HTMLButtonElement>('[data-testid="portfolio-delete-confirm-btn"]')!;
    act(() => {
      confirmDeleteBtn.click();
      confirmDeleteBtn.click();
    });
    expect(onDeletePortfolio).toHaveBeenCalledTimes(1);
  });
});
