import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { PortfolioPerformanceSection } from "@/components/portfolio/PortfolioPerformanceSection";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { RecordEditSheet } from "@/components/records/recordUi";
import {
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  summarizeAssetAllocation,
} from "@/core/finance";

const ROOT = path.resolve(__dirname, "..");

describe("Faz 13A — DESIGN.md V2.1 Sözleşmesi ve Semantik CSS", () => {
  it("DESIGN.md V2.1 responsive navigasyon, drawer/bottom sheet, z-index ve ton sınıflarını içerir", () => {
    const content = fs.readFileSync(path.join(ROOT, "DESIGN.md"), "utf8");
    const required: Array<[RegExp, string]> = [
      [/V2\.1/i, "V2.1 başlığı"],
      [/>= 768px/, "Masaüstü navigasyon kırılımı"],
      [/< 768px/, "Mobil navigasyon kırılımı"],
      [/>= 640px/, "Drawer kırılımı"],
      [/< 640px/, "Bottom Sheet kırılımı"],
      [/createPortal/, "Portal kuralı"],
      [/Escape/, "Escape kapatma kuralı"],
      [/safe-area-inset-bottom/, "Safe-area kuralı"],
      [/--z-nav:\s*40/, "z-nav token"],
      [/--z-toast:\s*45/, "z-toast token"],
      [/--z-sheet:\s*50/, "z-sheet token"],
      [/\.kr-tone-positive/, "kr-tone-positive"],
      [/\.kr-tone-negative/, "kr-tone-negative"],
      [/\.kr-tone-accent/, "kr-tone-accent"],
      [/\.kr-tone-gold/, "kr-tone-gold"],
      [/\.kr-input-readonly/, "kr-input-readonly"],
    ];

    for (const [pattern, label] of required) {
      expect(pattern.test(content), `DESIGN.md eksik V2.1 kuralı: ${label}`).toBe(true);
    }
  });

  it("globals.css z-index, drawer/bottom sheet, reduced-motion ve semantik ton sınıflarını tanımlar", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    for (const token of [
      "--z-nav: 40",
      "--z-toast: 45",
      "--z-sheet: 50",
      ".kr-sheet-backdrop",
      ".kr-sheet-panel",
      ".kr-sheet-handle",
      "prefers-reduced-motion: reduce",
      ".kr-tone-positive",
      ".kr-tone-negative",
      ".kr-tone-accent",
      ".kr-tone-gold",
      ".kr-input-readonly",
    ]) {
      expect(css, `globals.css eksik tanım: ${token}`).toContain(token);
    }
  });

  it("hedef bileşenlerde globals.css dışı ham renk/durum sınıfları temizlenmiştir", () => {
    const targets = [
      "src/components/portfolio/PortfolioManagerCard.tsx",
      "src/components/portfolio/HoldingDetailSheet.tsx",
      "src/components/portfolio/TradeEntrySheet.tsx",
      "src/components/fire/ManualCashflowSection.tsx",
      "src/components/fire/RecurringTemplatesSection.tsx",
    ];
    const forbidden = [
      "bg-emerald-50",
      "text-emerald-800",
      "border-emerald-300",
      "bg-rose-50",
      "text-rose-700",
      "border-rose-200",
      "bg-sky-100",
      "text-sky-800",
      "disabled:bg-slate-100",
      "read-only:bg-slate-100",
    ];

    for (const relPath of targets) {
      const code = fs.readFileSync(path.join(ROOT, relPath), "utf8");
      for (const cls of forbidden) {
        expect(code.includes(cls), `${relPath} içinde temizlenmemiş sınıf: ${cls}`).toBe(false);
      }
    }
  });
});

describe("Faz 13A — RecordEditSheet Portal, A11y ve Kapatma Kontratı", () => {
  it("RecordEditSheet SSR fallback, tutamaç, dialog rolü ve kapatma düğmesini render eder", () => {
    const html = renderToStaticMarkup(
      createElement(
        RecordEditSheet,
        {
          title: "Test Paneli",
          testId: "test-edit-sheet",
          onClose: () => {},
        },
        createElement("p", null, "İçerik"),
      ),
    );

    expect(html).toContain("kr-sheet-backdrop");
    expect(html).toContain("kr-sheet-panel");
    expect(html).toContain('class="kr-sheet-handle" aria-hidden="true"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-testid="test-edit-sheet"');
    expect(html).toContain('data-testid="test-edit-sheet-close"');
  });

  it("BottomSheetShell createPortal, Escape, scroll lock ve focus return uygular", () => {
    const shell = fs.readFileSync(path.join(ROOT, "src/components/ui/BottomSheetShell.tsx"), "utf8");
    const recordUi = fs.readFileSync(path.join(ROOT, "src/components/records/recordUi.tsx"), "utf8");
    expect(recordUi).toContain("BottomSheetShell");
    expect(shell).toContain("createPortal(sheetContent, document.body)");
    expect(shell).toContain('event.key === "Escape"');
    expect(shell).toContain('document.body.style.overflow = "hidden"');
    expect(shell).toContain("previousFocus.focus(");
  });
});

describe("Faz 13A — Özet Tek Tıkla Drawer ve Bütçe Drawer Akışı", () => {
  it("OverviewTab doğrudan Drawer tetikleyicilerini render eder", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "500000",
      totalCostTry: "420000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "5000000",
      fireProgressPct: "10.00",
      fireYearsPart: 8,
      fireMonthsPart: 2,
    });
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewTab, {
          financialXRay: xray,
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          displayNetCashflow: "25000",
          savingsRatePct: "35.00",
          hasCryptoHoldings: false,
          cryptoFeed: {
            symbol: "BTCUSDT",
            label: "Bitcoin",
            priceUsd: "96000",
            priceTry: "3456000",
            change24hPct: "1.2",
            status: "fallback",
            sourceLabel: "Önbellek (Fallback)",
            lastUpdatedIso: null,
            setSymbol: () => {},
            retryLive: () => {},
          },
          cryptoOhlcPoints: [],
          cryptoTimeframe: "1G",
          onCryptoTimeframeChange: () => {},
          allocation: summarizeAssetAllocation([]),
          onOpenPortfolioTab: () => {},
          onOpenFireTab: () => {},
          onOpenTradeSheet: () => {},
          onOpenCashflowSheet: () => {},
        }),
      ),
    );

    expect(html).toContain('data-testid="financial-xray-card"');
    expect(html).not.toContain('data-testid="overview-month-card"');
    expect(html).toContain('data-testid="overview-debt-card"');
    expect(html).not.toContain('data-testid="overview-action-strip"');

    const perfHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioPerformanceSection, {
          financialXRay: xray,
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          portfolioOhlcPoints: buildPortfolioValueHistory("500000", "420000", "1A"),
          portfolioTimeframe: "1A",
          onPortfolioTimeframeChange: () => {},
          allocation: summarizeAssetAllocation([]),
          onOpenPortfolioTab: () => {},
          onOpenTradeSheet: () => {},
        }),
      ),
    );
    expect(perfHtml).toContain('data-testid="overview-primary-visuals"');
    expect(perfHtml).toContain('data-testid="overview-performance-inflation-card"');
    expect(perfHtml).toContain('data-testid="asset-allocation-card"');
  });

  it("FireAndCashflowPanel bütçe ekleme düğmesini başlıkta, nakit akış listesini grafiğin üstünde sunar", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FireAndCashflowPanel, {
          annualExpense: "420000",
          expectedRealReturn: "0.05",
          cashflows: [],
          recurringTemplates: [],
          onUpdateFireSettings: noop,
          onAddCashflow: noop,
          onRemoveCashflow: noop,
          onUpdateCashflow: noop,
        }),
      ),
    );

    expect(html).toContain('data-testid="budget-add-cashflow-btn"');
    const categoryIdx = html.indexOf('data-testid="cashflow-category-breakdown-card"');
    const chartIdx = html.indexOf('data-testid="cashflow-bar-chart-card"');
    const listIdx = html.indexOf('data-testid="manual-cashflow-list-section"');
    expect(categoryIdx).toBeGreaterThan(-1);
    expect(chartIdx).toBeGreaterThan(categoryIdx);
    expect(listIdx).toBeGreaterThan(chartIdx);

    const sheetHtml = renderToStaticMarkup(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-05",
        onClose: noop,
        onAddCashflow: noop,
      }),
    );
    expect(sheetHtml).toContain('data-testid="cashflow-add-sheet"');
    expect(sheetHtml).toContain('data-testid="cashflow-submit-btn"');
  });
});
