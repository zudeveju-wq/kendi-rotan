// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { CreatePortfolioSheet } from "@/components/portfolio/CreatePortfolioSheet";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  createCustomPortfolio,
  createDefaultPortfolio,
  sanitizeCustomPortfolios,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

afterEach(() => {
  while (mountedRoots.length > 0) {
    const entry = mountedRoots.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
});

describe("Paket B2-B — 1. Ayarlar (ToolsTab) 5 Gruplu Menü ve Halka Arz", () => {
  it("ToolsTab içinde TrMarketSummaryCard yoktur ve 5 ana grup eksiksiz render olur", () => {
    const state = createDefaultState();
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(ToolsTab, {
          state,
          isAndroidApp: false,
          onToggleCurrency: vi.fn(),
          onResetToDemo: vi.fn(),
          onClearAll: vi.fn(),
          onRestoreState: vi.fn(),
        }),
      ),
    );

    expect(html).not.toContain("tr-market-summary-card");
    expect(html).toContain('data-testid="tools-group-backup"');
    expect(html).toContain('data-testid="tools-group-appearance"');
    expect(html).toContain('data-testid="tools-group-guide"');
    expect(html).toContain('data-testid="tools-group-feedback"');
    expect(html).toContain('data-testid="tools-group-legal"');
    expect(html).toContain('data-testid="tools-group-data"');
    expect(html).not.toContain('data-testid="tools-group-calculators"');
    expect(html).toContain("1. Yedekleme ve Google Drive");
    expect(html).toContain("2. Görünüm ve Gizlilik");
    expect(html).toContain("3. Nasıl Kullanılır ve Veri Rehberi");
    expect(html).toContain("4. Geri Bildirim ve Tanılama");
    expect(html).toContain("5. Yasal ve Uyumluluk");
    expect(html).toContain("6. Veri Yönetimi");
    expect(html).toContain("Etkileşimli Piyasa Hesaplayıcıları");
  });

  it("TrCalculatorsPanel Halka Arz tablo başlık ve satır hücrelerinde whitespace-nowrap bulunur", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(TrCalculatorsPanel, { initialTab: "IPO" }),
      ),
    );

    expect(html).toContain("overflow-x-auto");
    expect(html).toContain('data-testid="ipo-row-1"');
    expect(html).toContain('class="whitespace-nowrap');
  });
});

describe("Paket B2-B — 2. Birleşik + Ekleme Menüsü (TradeEntrySheet 3 Sekme)", () => {
  it("Alım/Satım, Toplu/Yapıştır ve BES sekmeleri arasında geçiş yapar", () => {
    const state = createDefaultState();
    mountElement(
      createElement(TradeEntrySheet, {
        holdings: state.holdings,
        usdTryRate: state.usdTryRate,
        portfolios: state.portfolios,
        besContracts: [],
        besActions: {
          addBesContract: vi.fn(),
          addExtraBesContribution: vi.fn(),
        },
        onClose: vi.fn(),
        onSubmitTrade: vi.fn(),
        onCommitBulkAssets: vi.fn(),
      }),
    );

    const singleTab = document.querySelector<HTMLButtonElement>('[data-testid="trade-mode-single"]')!;
    const bulkTab = document.querySelector<HTMLButtonElement>('[data-testid="trade-mode-bulk"]')!;
    const besTab = document.querySelector<HTMLButtonElement>('[data-testid="trade-mode-bes"]')!;

    expect(singleTab.textContent).toBe("Alım/Satım");
    expect(bulkTab.textContent).toBe("Toplu/Yapıştır");
    expect(besTab.textContent).toBe("BES");
    expect(singleTab.className).toContain("whitespace-nowrap");
    expect(bulkTab.className).toContain("whitespace-nowrap");
    expect(besTab.className).toContain("whitespace-nowrap");
    expect(document.querySelector('[data-testid="trade-entry-submit"]')).not.toBeNull();

    act(() => {
      bulkTab.click();
    });
    expect(document.querySelector('[data-testid="bulk-asset-entry-form"]')).not.toBeNull();

    act(() => {
      besTab.click();
    });
    expect(document.querySelector('[data-testid="trade-bes-create-view"]')).not.toBeNull();

    act(() => {
      singleTab.click();
    });
    expect(document.querySelector('[data-testid="trade-entry-submit"]')).not.toBeNull();
  });
});

describe("Paket B2-B — 3. CashflowAddSheet 2500 Yok + Her Ay Tekrarla", () => {
  it("varsayılan tutar 2500 içermez ve Her ay tekrarla varsayılan kapalıdır", () => {
    const onAddCashflow = vi.fn();
    const onAddRecurringTemplate = vi.fn();

    mountElement(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-15",
        initialFlowType: "VARIABLE_EXPENSE",
        onClose: vi.fn(),
        onAddCashflow,
        onAddRecurringTemplate,
      }),
    );

    const sheet = document.querySelector('[data-testid="cashflow-add-sheet"]');
    const amountInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const repeatCheckbox = document.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!;

    expect(sheet?.getAttribute("aria-label")).toBe("Gelir / Gider Ekle");
    expect(sheet?.querySelector('[data-testid="cashflow-add-sheet-close"]')?.textContent).toBe("×");
    expect(sheet?.textContent).not.toContain("Vazgeç");
    expect(sheet?.querySelector('[data-testid="cashflow-submit-btn"]')?.textContent).toContain("Kayıt Ekle");
    expect(amountInput.value).toBe("");
    expect(document.body.textContent).not.toContain("2500");
    expect(repeatCheckbox.checked).toBe(false);
    expect(document.querySelector('[data-testid="cashflow-repeat-day-input"]')).toBeNull();

    act(() => {
      setInputValue(amountInput, "1200");
      repeatCheckbox.click();
    });

    const dayInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-day-input"]')!;
    expect(dayInput).not.toBeNull();
    expect(dayInput.value).toBe("15");

    act(() => {
      setInputValue(dayInput, "18");
    });

    const submitBtn = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;
    act(() => {
      submitBtn.click();
    });

    expect(onAddCashflow).toHaveBeenCalledTimes(1);
    expect(onAddCashflow).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: "1200",
        flowDate: "2026-12-15",
        isRecurring: true,
      }),
    );
    expect(onAddRecurringTemplate).toHaveBeenCalledTimes(1);
    expect(onAddRecurringTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: "1200",
        dayOfMonth: 18,
        startMonth: "2026-12",
      }),
    );
  });
});

describe("Paket B2-B — 4. CreatePortfolioSheet Tek × + Portföy Türü", () => {
  it("tek × kapatma butonu sunar, seçilen portfolioType ile portföy oluşturur ve eski kayıtlara genel fallback uygular", () => {
    const onCreatePortfolio = vi.fn((name: string, portfolioType) => ({
      id: "pf-test-1",
      name,
      portfolioType,
    }));

    mountElement(
      createElement(CreatePortfolioSheet, {
        onClose: vi.fn(),
        onCreatePortfolio,
      }),
    );

    const closeBtn = document.querySelector<HTMLButtonElement>('[data-testid="create-portfolio-sheet-close"]')!;
    expect(closeBtn.textContent).toBe("×");
    expect(document.querySelector('[data-testid="create-portfolio-sheet"]')?.textContent).not.toContain("Vazgeç");

    const nameInput = document.querySelector<HTMLInputElement>('[data-testid="portfolio-create-input"]')!;
    const typeChip = document.querySelector<HTMLButtonElement>('[data-testid="portfolio-type-chip-temettu"]')!;
    const submitBtn = document.querySelector<HTMLButtonElement>('[data-testid="portfolio-create-submit"]')!;

    act(() => {
      setInputValue(nameInput, "Temettü Sepetim");
      typeChip.click();
    });
    act(() => {
      submitBtn.click();
    });

    expect(onCreatePortfolio).toHaveBeenCalledWith("Temettü Sepetim", "temettu");

    const legacySanitized = sanitizeCustomPortfolios([
      { id: "pf-old", name: "Eski Portföy" },
      createDefaultPortfolio(),
    ]);
    expect(legacySanitized[0]?.portfolioType).toBe("genel");
    expect(legacySanitized[1]?.portfolioType).toBe("genel");

    const created = createCustomPortfolio(legacySanitized, "Kripto", "pf-cry", undefined, undefined, "kripto");
    expect(created.created.portfolioType).toBe("kripto");
  });
});
