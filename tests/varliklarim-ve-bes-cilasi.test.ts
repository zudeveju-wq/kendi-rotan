// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketRefreshBadge } from "@/components/dashboard/MarketRefreshBadge";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { BesContractForm } from "@/components/portfolio/BesContractForm";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { formatBesFundLabel } from "@/components/portfolio/besUiHelpers";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { classifyKnownUsEtf } from "@/core/finance/assetClasses";
import { inferImportAssetMeta } from "@/core/finance/importAssetMeta";
import { calculateFinancialXRay, formatPercentageMetric, formatSignedTrPercent } from "@/core/finance";
import { US_ETF_CATALOG } from "@/core/market/etfCatalog";
import {
  clearFonfiyatDirectoryCacheForTests,
  searchSymbolDirectory,
} from "@/core/market/symbolDirectory";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

async function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(createElement(PrivacyProvider, { defaultPrivate: false }, node));
  });
  return host;
}

function read(path: string): string {
  return readFileSync(path, "utf8");
}

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
});

describe("Paket 7 — Varlıklarım ve BES cilası", () => {
  it("üst bar mobil sınıfları ve özet yüzdeleri virgüllüdür", async () => {
    const chrome = read("src/components/dashboard/DashboardChrome.tsx");
    const badge = read("src/components/dashboard/MarketRefreshBadge.tsx");
    expect(chrome).toContain("shrink-0");
    expect(chrome).toContain("min-w-0");
    expect(badge).toContain("hidden sm:inline");
    expect(badge).toContain('aria-label="Fiyatları Yenile"');
    expect(badge).toContain("min-h-[44px]");
    expect(badge).toContain("min-w-[44px]");

    expect(formatPercentageMetric("40.16", false, false)).toBe("%40,16");
    expect(formatPercentageMetric("-27.86", false, false)).toBe("-%27,86");
    expect(formatPercentageMetric("-15.47", false, false)).toBe("-%15,47");
    expect(formatSignedTrPercent("-27.86")).toBe("-%27,86");
    expect(formatSignedTrPercent("5")).toBe("+%5,00");

    const xray = calculateFinancialXRay({
      totalPortfolioTry: "250000",
      totalCostTry: "200000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "5000000",
      fireProgressPct: "5.00",
      fireYearsPart: 10,
      fireMonthsPart: 0,
    });
    const host = await mount(createElement(FinancialXRayCard, {
      xray,
      displayCurrency: "TRY",
      usdTryRate: "36.00",
      netCashflowDisplay: "15000",
      savingsRatePct: "40.16",
    }));
    expect(host.textContent).toContain("%40,16");
    expect(host.textContent).not.toContain("%40.16");

    const badgeHost = await mount(createElement(MarketRefreshBadge, {
      statusMessage: "Canlı · 10:30",
      loading: false,
      onRefresh: () => undefined,
    }));
    expect(badgeHost.querySelector('[aria-label="Fiyatları Yenile"]')).not.toBeNull();
    expect(badgeHost.querySelector(".hidden.sm\\:inline, .sm\\:inline")).not.toBeNull();
  });

  it("varlıklarım tek toplam, TL nowrap, konsolide adet ve ABD ETF sınıfı kullanır", async () => {
    expect(read("src/components/privacy/MaskedAmount.tsx")).toContain("whitespace-nowrap");
    expect(read("src/components/portfolio/HoldingListRow.tsx")).toContain("whitespace-nowrap");
    expect(read("src/components/portfolio/PortfolioCategoryGroup.tsx")).toContain("whitespace-nowrap");
    expect(read("src/components/portfolio/PortfolioAllocationStrip.tsx")).not.toContain("allocation-strip-total");

    for (const symbol of ["VOO", "QQQ", "SPY", "IBIT"]) {
      expect(classifyKnownUsEtf(symbol)).toBe("US_EQUITY");
      expect(US_ETF_CATALOG.find((item) => item.symbol === symbol)?.assetClass).toBe("US_EQUITY");
      expect(inferImportAssetMeta(symbol).assetClass).toBe("US_EQUITY");
    }

    const holdings: HoldingRecord[] = [
      { id: "a", symbol: "VOO", name: "VOO", assetClass: "US_EQUITY", currency: "USD", quantity: "1", marketValueTry: "10000.00", costTry: "8000.00", portfolioId: "p1" },
      { id: "b", symbol: "VOO", name: "VOO", assetClass: "US_EQUITY", currency: "USD", quantity: "2", marketValueTry: "20000.00", costTry: "15000.00", portfolioId: "p2" },
      { id: "c", symbol: "THYAO.IS", name: "THYAO", assetClass: "BIST", currency: "TRY", quantity: "0", marketValueTry: "0.00", costTry: "1000.00", portfolioId: "p1" },
    ];
    const host = await mount(createElement(PortfolioManagerCard, {
      holdings,
      usdTryRate: "36.00",
      portfolios: [
        { id: "p1", name: "Bir" },
        { id: "p2", name: "Iki" },
      ],
      onRemoveHolding: () => {},
      onUpdateHolding: () => {},
    }));
    const headerCount = host.querySelector('[data-testid="portfolio-position-count"]')?.getAttribute("data-count");
    const selectorCount = host.querySelector('[data-testid="portfolio-selector-count"]')?.getAttribute("data-count");
    const badges = Array.from(host.querySelectorAll("[data-testid^='category-open-count-']"));
    const badgeSum = badges.reduce((acc, node) => acc + Number(node.getAttribute("data-count") ?? "0"), 0);
    expect(headerCount).toBe("1");
    expect(selectorCount).toBe(headerCount);
    expect(badgeSum).toBe(Number(headerCount));
    expect(host.querySelectorAll('[data-testid="portfolio-selector-total"]')).toHaveLength(1);
    expect(host.querySelector('[data-testid="portfolio-selector-total"]')?.textContent).toContain("30.000,00");
    expect(host.querySelector('[data-testid="allocation-strip-total"]')).toBeNull();
  });

  it("BES 2x2 grid, arama izolasyonu, % işareti, LKT ve TEFAS sızıntısı kapalıdır", async () => {
    const actions = read("src/components/portfolio/BesContractDetailActions.tsx");
    const editor = read("src/components/portfolio/BesFundRowsEditor.tsx");
    expect(actions).toContain("grid grid-cols-2 gap-2");
    expect(actions).not.toContain("grid-cols-1");
    expect(editor).toContain("activeSearchKey");
    expect(editor).toContain('category="BES"');
    expect(editor).toContain("shrink-0");
    expect(editor).toContain(">%</span>");

    expect(formatBesFundLabel("LKT", "LKT · LKT")).toBe("LKT");
    expect(formatBesFundLabel("LKT", "LKT - LKT Hisse")).toBe("LKT · Hisse");
    expect(formatBesFundLabel("AEY", "Anadolu Hayat")).toBe("AEY · Anadolu Hayat");

    const formHost = await mount(createElement(BesContractForm, { onSubmit: () => {} }));
    expect(formHost.querySelector('[data-testid="bes-contract-validation-hint"]')).toBeNull();
    expect(formHost.querySelector('[data-testid="bes-contract-fund-weight-0"]')?.parentElement?.textContent).toContain("%");
    expect(formHost.textContent).not.toContain("dağılım toplamını %100");

    clearFonfiyatDirectoryCacheForTests();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify([
      { kod: "DAV", ad: "Serbest Fon", tip: "YAT" },
      { kod: "DOV", ad: "DOV Serbest", tip: "EMK" },
      { kod: "DRD", ad: "DRD Serbest", tip: "YAT" },
      { kod: "DSD", ad: "DSD Serbest", tip: "YAT" },
      { kod: "AEY", ad: "Anadolu Hayat Emeklilik EYF", tip: "EMK" },
    ]), { status: 200 }));
    for (const code of ["DAV", "DOV", "DRD", "DSD"]) {
      const hits = await searchSymbolDirectory(code, {
        category: "BES",
        assetClass: "FUND",
        executorOverride: null,
        fetchFn: fetchFn as unknown as typeof fetch,
      });
      expect(hits.some((item) => item.symbol === code)).toBe(false);
    }
    const pension = await searchSymbolDirectory("AEY", {
      category: "BES",
      assetClass: "FUND",
      executorOverride: null,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(pension.some((item) => item.symbol === "AEY" && item.market === "BEFAS")).toBe(true);
  });
});
