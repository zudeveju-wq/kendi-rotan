// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import { createDefaultState, getTodayIsoDate, STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { ManualCashflowSection } from "@/components/fire/ManualCashflowSection";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { createRecurringTemplate, type CashflowEntry } from "@/core/finance";
import {
  buildBesContributionBuys,
  calculateBesRebalance,
  calculateMonthlyBesContribution,
} from "@/core/finance/besAllocationBasket";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const FUNDS = [
  { symbol: "AAA", name: "Fon A", weightPercent: "50", unitPrice: "3" },
  { symbol: "BBB", name: "Fon B", weightPercent: "30", unitPrice: "6" },
  { symbol: "CCC", name: "Fon C", weightPercent: "20", unitPrice: "7" },
] as const;

const contributionPlan = calculateMonthlyBesContribution({
  contributionDate: "2026-12-01",
  katkiTL: "100.03",
  includeStateContribution: true,
  stateContribution: { symbol: "AGK", name: "Devlet Katkısı", unitPrice: "2", priceDate: "2026-12-01" },
  funds: FUNDS,
});
const contributionTrades = buildBesContributionBuys(contributionPlan);

function holding(partial: Pick<HoldingRecord, "id" | "symbol" | "name"> & Partial<HoldingRecord>): HoldingRecord {
  return {
    assetClass: "CRYPTO",
    currency: "TRY",
    quantity: "1",
    marketValueTry: "40.00",
    costTry: "80.00",
    ...partial,
  };
}

const TITLE_GROUP = {
  assetClass: "CRYPTO" as const,
  label: "Kripto",
  holdingCount: 4,
  totalValueTry: "160.00",
  totalCostTry: "320.00",
  pnlTry: "-160.00",
  pnlPct: "-52.56",
  allocationPct: "43.99",
  holdings: [
    holding({ id: "mogan", symbol: "MOGAN", name: "MOGAN" }),
    holding({ id: "arb", symbol: "ARB", name: " arb " }),
    holding({ id: "render", symbol: "RENDER", name: "" }),
    holding({ id: "thyao", symbol: "THYAO.IS", name: "Türk Hava Yolları" }),
  ],
};

function rowText(host: ParentNode, testId: string): string {
  return host.querySelector(`[data-testid="${testId}"]`)?.textContent ?? "";
}

function listRow(host: ParentNode, text: string): HTMLElement {
  const row = [...host.querySelectorAll("li")].find((item) => item.textContent?.includes(text));
  if (!row) {
    throw new Error(`${text} satırı yok`);
  }
  return row as HTMLElement;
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

function StoreProbe() {
  const store = usePortfolioStore();
  const bes = store.state.holdings.filter((item) => item.assetClass === "FUND" && item.subType === "EMEKLILIK");
  return createElement(
    "div",
    null,
    createElement(
      "button",
      {
        type: "button",
        "data-testid": "apply-contribution",
        onClick: () => store.applyBesContribution(contributionPlan, contributionTrades),
      },
      "katki",
    ),
    createElement(
      "button",
      {
        type: "button",
        "data-testid": "apply-rebalance",
        onClick: () => {
          store.applyBesRebalance(
            calculateBesRebalance({
              tradeDate: "2026-12-05",
              toplamMevcutBirikimTL: "1000.01",
              existingPositions: store.besExistingPositions,
              funds: [
                { symbol: "NEW1", weightPercent: "60", unitPrice: "2.5" },
                { symbol: "NEW2", weightPercent: "40", unitPrice: "4" },
              ],
            }),
          );
        },
      },
      "rebalance",
    ),
    createElement(
      "output",
      { "data-testid": "bes-book" },
      bes
        .map((item) => `${item.symbol}:${item.quantity}:${item.costTry}:${item.isBesStateContribution ? "dk" : "fon"}`)
        .join("|"),
    ),
    createElement("output", { "data-testid": "seq" }, String(store.userMutationSeq)),
    createElement(
      "output",
      { "data-testid": "thyao" },
      store.state.holdings.find((item) => item.symbol === "THYAO.IS")?.quantity ?? "",
    ),
  );
}

describe("Faz 16E — BES kayıt bağlantısı ve görsel cila", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("BES katkı ve rebalance işlemini kasaya yazar ve senkronu kirli işaretler", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...createDefaultState(),
        holdings: [{ id: "h-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY", quantity: "1000", marketValueTry: "320000", costTry: "250000", portfolioId: DEFAULT_PORTFOLIO_ID }],
      }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503 })),
    );
    const { root, host } = await render(createElement(StoreProbe));
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="apply-contribution"]')?.click();
    });

    const contributed = rowText(host, "bes-book");
    expect(contributed).toContain("AAA:16.673333:50.02:fon");
    expect(contributed).toContain("BBB:5.001667:30.01:fon");
    expect(contributed).toContain("CCC:2.857143:20.00:fon");
    expect(contributed).toContain("AGK:10.005000:20.01:dk");
    const participantCost = ["50.02", "30.01", "20.00"].reduce(
      (sum, amount) => sum.plus(amount),
      new Decimal(0),
    );
    expect(participantCost.toFixed(2)).toBe("100.03");
    expect(rowText(host, "thyao")).toBe("1000");
    expect(Number(rowText(host, "seq"))).toBeGreaterThan(0);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="apply-rebalance"]')?.click();
    });
    const rebalanced = rowText(host, "bes-book");
    expect(rebalanced).toContain("NEW1:240.004000:600.01:fon");
    expect(rebalanced).toContain("NEW2:100.000000:400.00:fon");
    expect(new Decimal(rebalanced.match(/AAA:([^:]+)/)?.[1] ?? "1").isZero()).toBe(true);
    expect(rowText(host, "thyao")).toBe("1000");

    await act(async () => {
      root.unmount();
    });
  });

  it("sembol ile ad aynıysa veya ad boşsa tek sembol basar", async () => {
    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioCategoryGroup, {
          group: TITLE_GROUP,
          isExpanded: true,
          viewMode: "value",
          onToggle: () => {},
          onSelectDetail: () => {},
        }),
      ),
    );
    const toggle = host.querySelector('[data-testid="category-group-toggle-CRYPTO"]');
    expect(toggle?.className).toContain("border-0");
    expect(host.querySelector('[data-testid="category-group-pnl-CRYPTO"]')?.className).toContain("gap-x-2.5");
    expect(host.querySelector('[data-testid="category-group-pnl-CRYPTO"]')?.innerHTML).not.toContain(">·<");
    expect(host.textContent).not.toContain("Pay %43.99%-52.56");
    expect(rowText(host, "holding-row-mogan").match(/MOGAN/g)).toEqual(["MOGAN"]);
    expect(rowText(host, "holding-row-arb").match(/ARB/g)).toEqual(["ARB"]);
    expect(rowText(host, "holding-row-render").match(/RENDER/g)).toEqual(["RENDER"]);
    expect(rowText(host, "holding-row-thyao")).toContain("THYAO");
    expect(host.querySelector('[data-testid="holding-row-thyao"]')?.getAttribute("data-symbol")).toBe("THYAO.IS");
    expect(rowText(host, "holding-row-thyao")).toContain("/USDT");
    expect(rowText(host, "holding-row-thyao")).toContain("Türk Hava Yolları");
    expect(host.querySelector('[data-testid="holding-row-thyao"] .truncate')).not.toBeNull();

    await act(async () => {
      root.render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(PortfolioCategoryGroup, {
            group: TITLE_GROUP,
            isExpanded: true,
            viewMode: "pnl",
            onToggle: () => {},
            onSelectDetail: () => {},
          }),
        ),
      );
    });
    expect(rowText(host, "holding-row-mogan").match(/MOGAN/g)).toEqual(["MOGAN"]);
    expect(rowText(host, "holding-row-render").match(/RENDER/g)).toEqual(["RENDER"]);
    expect(rowText(host, "holding-row-thyao")).toContain("Türk Hava Yolları");

    await act(async () => {
      root.unmount();
    });
  });

  it("şablondan gelen sabit gelir ve gider etiketini sağ blokla hizalar", async () => {
    const month = getTodayIsoDate().slice(0, 7);
    const fixedIncome = {
      id: `rec:tpl-maas:${month}`,
      flowType: "fixed_income",
      category: "SALARY",
      amount: "10000.10",
      currency: "TRY",
      flowDate: `${month}-05`,
      isRecurring: true,
      note: "Maaş şablonu",
    } as unknown as CashflowEntry;
    const fixedExpense = {
      id: `rec:tpl-kira:${month}`,
      flowType: "fixed_expense",
      category: "HOUSING",
      amount: "3000.00",
      currency: "TRY",
      flowDate: `${month}-01`,
      isRecurring: true,
      note: "Kira şablonu",
    } as unknown as CashflowEntry;
    const manual = {
      id: "cf-market",
      flowType: "VARIABLE_EXPENSE",
      category: "FOOD",
      amount: "120.00",
      currency: "TRY",
      flowDate: `${month}-11`,
      isRecurring: false,
      note: "Pazar",
    } as CashflowEntry;

    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(ManualCashflowSection, {
          selectedMonth: month,
          allManualCashflows: [manual],
          selectedMonthEntries: [fixedIncome, fixedExpense, manual],
          onRemoveCashflow: () => {},
          onUpdateCashflow: () => {},
        }),
      ),
    );

    for (const [note, label] of [
      ["Maaş şablonu", "Sabit Gelir"],
      ["Kira şablonu", "Sabit Gider"],
    ] as const) {
      const row = listRow(host, note);
      const main = row.querySelector("[data-cashflow-main]");
      const side = row.querySelector("[data-cashflow-side]");
      expect(main?.textContent).toContain(label);
      expect(main?.textContent).not.toContain("Değişken");
      expect(main?.textContent).not.toContain("Tekrarlayan");
      expect(side?.textContent).toContain("Tekrarlayan");
      expect(side?.textContent).toContain("Şablondan");
      expect(side?.querySelector("button")).toBeNull();
    }
    const manualRow = listRow(host, "Pazar");
    expect(manualRow.querySelector("[data-cashflow-side]")?.textContent).toContain("Düzenle");
    expect(manualRow.querySelector("[data-cashflow-main]")?.textContent).toContain("Değişken Gider");

    await act(async () => {
      root.unmount();
    });

    const panel = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FireAndCashflowPanel, {
          annualExpense: "420000",
          expectedRealReturn: "0.05",
          cashflows: [],
          recurringTemplates: [
            createRecurringTemplate({
              id: "tpl-maas",
              title: "Maaş",
              flowType: "fixed_income",
              category: "SALARY",
              amount: "10000.10",
              currency: "TRY",
              dayOfMonth: 5,
              startMonth: month,
            }),
            createRecurringTemplate({
              id: "tpl-kira",
              title: "Kira",
              flowType: "fixed_expense",
              category: "HOUSING",
              amount: "3000.00",
              currency: "TRY",
              dayOfMonth: 1,
              startMonth: month,
            }),
          ],
          onUpdateFireSettings: () => {},
          onAddCashflow: () => {},
          onRemoveCashflow: () => {},
          onUpdateCashflow: () => {},
          onAddRecurringTemplate: () => {},
          onReviseRecurringTemplate: () => {},
          onToggleRecurringTemplate: () => {},
          onRemoveRecurringTemplate: () => {},
        }),
      ),
    );
    const list = panel.host.querySelector('[data-testid="manual-cashflow-list-section"]');
    const salary = listRow(list ?? panel.host, "Maaş");
    const rent = listRow(list ?? panel.host, "Kira");
    expect(salary.querySelector("[data-cashflow-main]")?.textContent).toContain("Sabit Gelir");
    expect(salary.querySelector("[data-cashflow-main]")?.textContent).not.toContain("Değişken");
    expect(rent.querySelector("[data-cashflow-main]")?.textContent).toContain("Sabit Gider");
    expect(salary.querySelector("[data-cashflow-side]")?.textContent).toContain("Şablondan");

    await act(async () => {
      panel.root.unmount();
    });
  });
});
