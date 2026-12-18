// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { PortfolioPerformanceSection } from "@/components/portfolio/PortfolioPerformanceSection";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import {
  PRIVACY_MASK,
  calculateFinancialXRay,
  createAssetHolding,
  summarizeAssetAllocation,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ROOT = path.resolve(__dirname, "..");

const SHEET_FILES = [
  "src/components/dashboard/QuickAddDrawer.tsx",
  "src/components/entry/QuickAssetAddSheet.tsx",
  "src/components/portfolio/TradeEntrySheet.tsx",
  "src/components/portfolio/TradeEntrySingleForm.tsx",
  "src/components/portfolio/CreatePortfolioSheet.tsx",
  "src/components/portfolio/PortfolioSelectorSheet.tsx",
  "src/components/records/HoldingEditSheet.tsx",
  "src/components/records/CashflowEditSheet.tsx",
  "src/components/fire/CashflowAddSheet.tsx",
  "src/components/fire/FireSettingsSheet.tsx",
  "src/components/fire/RecurringTemplateSheet.tsx",
  "src/components/help/FeedbackDrawer.tsx",
  "src/components/portfolio/HoldingDetailSheet.tsx",
  "src/components/portfolio/BesContractDetailSheet.tsx",
  "src/components/portfolio/BesContractModal.tsx",
];

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

async function render(node: ReactNode): Promise<{ root: Root; host: HTMLDivElement }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root, host };
}

describe("Paket 5 — OKLCH, çekmece kabuğu ve özet hiyerarşisi", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("açık ve koyu temada OKLCH yüzey tokenları tanımlıdır", () => {
    const css = read("src/app/globals.css");
    const dark = css.slice(css.indexOf('html[data-theme="dark"]'), css.indexOf('html[data-theme="light"]'));
    const light = css.slice(css.indexOf('html[data-theme="light"]'), css.indexOf(":root {"));
    for (const block of [dark, light]) {
      expect(block).toContain("oklch(");
      for (const token of [
        "--bg-canvas:",
        "--bg-surface:",
        "--bg-elevated:",
        "--bg-subtle:",
        "--border-subtle:",
        "--border-strong:",
        "--text-primary:",
        "--text-secondary:",
        "--text-muted:",
        "--accent-primary:",
        "--accent-soft:",
        "--positive:",
        "--negative:",
        "--warning:",
      ]) {
        expect(block, token).toContain(token);
      }
    }
    expect(css).toContain(".kr-filter-chip");
    expect(css).toContain(".kr-status-dot-badge");
    expect(css).toContain("width: 6px");
  });

  it("çekmece kaynaklarında pb-28, sticky bottom-0 ve çıplak bg-white kalmaz", () => {
    for (const rel of SHEET_FILES) {
      const src = read(rel);
      expect(src, rel).not.toContain("pb-28");
      expect(src, rel).not.toContain("sticky bottom-0");
      expect(src, rel).not.toContain("bg-white");
    }
  });

  it("BottomSheetShell dialog, tek kapatma, kaydırılan gövde, sabit footer ve Escape kullanır", async () => {
    const onClose = viClose();
    const { root } = await render(
      createElement(
        BottomSheetShell,
        { open: true, onClose: onClose.fn, title: "Deneme", dataTestId: "shell", footer: createElement("button", { type: "button" }, "Kaydet") },
        createElement("p", null, "Gövde"),
      ),
    );
    const dialog = document.querySelector('[data-testid="shell"]');
    expect(dialog?.getAttribute("role")).toBe("dialog");
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.className).toContain("bg-[var(--bg-surface)]");
    const closers = document.querySelectorAll('[aria-label="Kapat"]');
    expect(closers).toHaveLength(1);
    expect(closers[0]?.textContent).toBe("×");
    expect(dialog?.querySelector(".overflow-y-auto")).toBeTruthy();
    expect(dialog?.querySelector(".shrink-0.kr-sheet-footer, .kr-sheet-footer.shrink-0")).toBeTruthy();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose.calls).toBe(1);
    await act(async () => {
      root.unmount();
    });
  });

  it("üst barda tema düğmesi yoktur, Ayarlar seçicisi dark light system taşır", () => {
    const chrome = read("src/components/dashboard/DashboardChrome.tsx");
    const tools = read("src/components/dashboard/ToolsTabSections.tsx");
    expect(chrome).not.toContain("theme-cycle-button");
    expect(chrome).toContain("min-h-12");
    expect(tools).toContain('data-testid="settings-theme-row"');
    expect(tools).toContain("ThemeSwitcher");
  });

  it("özet kartı eğriden önce gelir, net taban brüt farkı tek satırda belirtir ve tutarları maskeler", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "800.00",
      totalCostTry: "700.00",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "5000",
      fireProgressPct: "10.00",
      fireYearsPart: 8,
      fireMonthsPart: 0,
    });
    const summary = summarizeAssetAllocation([
      createAssetHolding({
        id: "h1",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "1000.00",
        costTry: "800.00",
      }),
    ]);
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewTab, {
          financialXRay: xray,
          besBreakdown: {
            grossPortfolioTry: "1000.00",
            netVestedPortfolioTry: "800.00",
            besPersonalFundsTry: "0.00",
            besPersonalCostTry: "0.00",
            stateContributionGrossTry: "200.00",
            vestingRate: "0.00",
            vestingRatePct: "0.00",
            vestedStateContributionTry: "0.00",
            unvestedStateContributionTry: "200.00",
            hasBesHoldings: true,
            hasStateContributionFunds: true,
            stateContributionHoldings: [],
          },
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          displayNetCashflow: "0",
          savingsRatePct: "0",
          allocation: summary,
          onOpenPortfolioTab: () => {},
          onOpenFireTab: () => {},
        }),
      ),
    );
    const netAt = html.indexOf('data-testid="financial-xray-card"');
    const debtAt = html.indexOf('data-testid="overview-debt-card"');
    expect(netAt).toBeGreaterThanOrEqual(0);
    expect(debtAt).toBeGreaterThan(netAt);

    const perfHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioPerformanceSection, {
          financialXRay: xray,
          besBreakdown: {
            grossPortfolioTry: "1000.00",
            netVestedPortfolioTry: "800.00",
            besPersonalFundsTry: "0.00",
            besPersonalCostTry: "0.00",
            stateContributionGrossTry: "200.00",
            vestingRate: "0.00",
            vestingRatePct: "0.00",
            vestedStateContributionTry: "0.00",
            unvestedStateContributionTry: "200.00",
            hasBesHoldings: true,
            hasStateContributionFunds: true,
            stateContributionHoldings: [],
          },
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          portfolioTimeframe: "1A",
          onPortfolioTimeframeChange: () => {},
          allocation: summary,
          onOpenPortfolioTab: () => {},
        }),
      ),
    );
    const curveAt = perfHtml.indexOf('data-testid="overview-primary-visuals"');
    const allocAt = perfHtml.indexOf('data-testid="asset-allocation-card"');
    expect(curveAt).toBeGreaterThanOrEqual(0);
    expect(allocAt).toBeGreaterThan(curveAt);
    expect(perfHtml).toContain('data-net-basis="800.00"');
    expect(perfHtml).toContain("800,00");
    expect(perfHtml).toContain('data-testid="allocation-bes-basis-note"');
    expect(html).toContain('data-testid="xray-total-pnl"');

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(AssetAllocationCard, {
          summary,
          netBasisTry: "800.00",
          unvestedBesTry: "200.00",
        }),
      ),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain("1.000,00");
    expect(privateHtml).not.toContain("800,00");
  });
});

function viClose(): { fn: () => void; calls: number } {
  const box = { calls: 0, fn: () => undefined as void };
  box.fn = () => {
    box.calls += 1;
  };
  return box;
}
