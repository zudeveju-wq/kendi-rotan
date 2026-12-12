// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickAddDrawer, type QuickAddOptionKind } from "@/components/dashboard/QuickAddDrawer";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { PortfolioAllocationStrip } from "@/components/portfolio/PortfolioAllocationStrip";
import {
  appendTermDepositToAllocation,
  TERM_DEPOSIT_ALLOCATION_KEY,
  TERM_DEPOSIT_ALLOCATION_LABEL,
} from "@/components/portfolio/termDepositAllocation";
import {
  createAssetHolding,
  createTermDepositRecord,
  summarizeActiveTermDeposits,
  summarizeAssetAllocation,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

async function mount(node: React.ReactElement): Promise<HTMLDivElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(node);
  });
  return host;
}

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
});

describe("Vadeli Mevduat Portföy ve Hızlı Ekle Entegrasyonu", () => {
  it("ToolsTab içinde tools-group-term-deposit artık render edilmez", async () => {
    const state = createDefaultState();
    await mount(
      createElement(ToolsTab, {
        state,
        isAndroidApp: false,
        onResetToDemo: vi.fn(),
        onClearAll: vi.fn(),
        onRestoreState: vi.fn(),
      }),
    );

    expect(document.querySelector('[data-testid="tools-tab-root"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="tools-group-term-deposit"]')).toBeNull();
    expect(document.querySelector('[data-testid="term-deposit-section"]')).toBeNull();
    expect(document.querySelector('[data-testid="tools-group-backup"]')).toBeTruthy();
  });

  it("QuickAddDrawer 'Vadeli Mevduat Ekle' seçeneğini gösterir ve termDeposit aksiyonunu tetikler", async () => {
    const onClose = vi.fn();
    const onSelect = vi.fn<(opt: QuickAddOptionKind) => void>();

    await mount(
      createElement(QuickAddDrawer, {
        open: true,
        onClose,
        onSelectOption: onSelect,
      }),
    );

    const btn = document.querySelector<HTMLButtonElement>(
      '[data-testid="quick-add-option-term-deposit"]',
    );
    expect(btn).toBeTruthy();
    expect(btn?.textContent).toContain("Vadeli Mevduat Ekle");
    expect(btn?.textContent).toContain("TL, USD veya EUR vadeli hesap, faiz ve stopaj takibi");

    await act(async () => {
      btn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("termDeposit");
  });

  it("aktif vadeli mevduat varken dağılımı decimal.js ile ayrı 'Vadeli Mevduat' dilimine böler", async () => {
    const holding = createAssetHolding({
      id: "h-cash-1",
      symbol: "TRY",
      name: "Nakit",
      assetClass: "TL_CASH",
      subType: "VADESIZ_MEVDUAT",
      currency: "TRY",
      quantity: "100000",
      marketValueTry: "100000",
      costTry: "100000",
    });
    const baseSummary = summarizeAssetAllocation([holding]);

    const deposit = createTermDepositRecord({
      id: "td-alloc-1",
      bankName: "Örnek Banka",
      currency: "TRY",
      principal: "100000",
      annualGrossRate: "0",
      withholdingTaxRate: "17.5",
      startDate: "2026-01-01",
      maturityDate: "2026-02-02",
    });
    const tdSummary = summarizeActiveTermDeposits(
      [deposit],
      "2026-01-10",
      { TRY: "1", USD: "36" },
      "36",
    );

    const combined = appendTermDepositToAllocation(baseSummary, tdSummary);
    expect(combined.totalValueTry).toBe("200000.00");
    expect(combined.items).toHaveLength(2);

    const cashSlice = combined.items.find((i) => i.assetClass === "TL_CASH");
    const tdSlice = combined.items.find(
      (i) => (i.assetClass as string) === TERM_DEPOSIT_ALLOCATION_KEY,
    );
    expect(cashSlice?.allocationPct).toBe("50.00");
    expect(tdSlice?.label).toBe(TERM_DEPOSIT_ALLOCATION_LABEL);
    expect(tdSlice?.valueTry).toBe("100000.00");
    expect(tdSlice?.allocationPct).toBe("50.00");

    await mount(createElement(PortfolioAllocationStrip, { summary: combined }));
    const tdChip = document.querySelector(
      `[data-testid="allocation-strip-item-${TERM_DEPOSIT_ALLOCATION_KEY}"]`,
    );
    expect(tdChip).toBeTruthy();
    expect(tdChip?.textContent).toContain("Vadeli Mevduat");
    expect(tdChip?.textContent).toContain("%50,0");
  });

  it("aktif vadeli mevduat 0 ise dağılım çubuğunda boş dilim oluşturmaz", async () => {
    const holding = createAssetHolding({
      id: "h-bist-1",
      symbol: "THYAO.IS",
      name: "Türk Hava Yolları",
      assetClass: "BIST",
      currency: "TRY",
      quantity: "100",
      marketValueTry: "30000",
      costTry: "25000",
    });
    const baseSummary = summarizeAssetAllocation([holding]);
    const emptyTdSummary = summarizeActiveTermDeposits([], "2026-01-10", { TRY: "1" }, "36");

    const result = appendTermDepositToAllocation(baseSummary, emptyTdSummary);
    expect(result).toBe(baseSummary);
    expect(result.items).toHaveLength(1);

    await mount(createElement(PortfolioAllocationStrip, { summary: result }));
    expect(
      document.querySelector(
        `[data-testid="allocation-strip-item-${TERM_DEPOSIT_ALLOCATION_KEY}"]`,
      ),
    ).toBeNull();
  });
});
