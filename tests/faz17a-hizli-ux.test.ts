// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { scrollWindowToTop } from "@/components/dashboard/dashboardTab";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { groupPortfolioHoldings } from "@/core/finance";

vi.mock("@/components/charts/LightweightMarketChart", () => ({
  LightweightMarketChart: () => null,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ROOT = path.resolve(__dirname, "..");
const LONG_AMOUNT = "-1.274.643,92 TL";

async function render(node: ReactNode): Promise<Root> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return root;
}

function buttonByText(label: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll("button")).find(
    (item) => item.textContent?.trim() === label,
  );
  if (!button) throw new Error(`${label} bulunamadı`);
  return button;
}

describe("Faz 17A — hızlı UX kazanımları", () => {
  const roots: Root[] = [];

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sekme değişiminde window.scrollTo çağrılır; kasa, rehber ve çekmece çağırmaz", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } })),
    );

    roots.push(
      await render(
        createElement(Faz3Dashboard),
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    scrollTo.mockClear();

    await act(async () => {
      buttonByText("Varlıklarım").click();
    });
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });

    scrollTo.mockClear();
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="how-to-use-trigger"]')?.click();
    });
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).toBeTruthy();
    expect(scrollTo).not.toHaveBeenCalled();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="how-to-use-close"]')?.click();
    });
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="header-vault-sync-badge"]')?.click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("scrollWindowToTop anında tepeye alır", () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    scrollWindowToTop();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
  });

  it("varlık satırında harfli rozet yoktur ve uzun tutar tam metin olarak durur", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).not.toContain(".kr-holding-badge");
    expect(css).toContain("minmax(0, 1.15fr) minmax(max-content, 1.15fr) auto");
    expect(css).toContain("min-height: 48px");

    const groups = groupPortfolioHoldings([
      {
        id: "h-long",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST" as const,
        currency: "TRY" as const,
        quantity: "10",
        costTry: "2000000.00",
        marketValueTry: "725356.08",
      },
    ]);
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioCategoryGroup, {
          group: groups[0]!,
          isExpanded: true,
          viewMode: "pnl",
          onToggle: () => {},
          onSelectDetail: () => {},
        }),
      ),
    );
    expect(html).not.toContain("kr-holding-badge");
    expect(html).toContain("kr-holding-row");
    expect(html).toContain('data-testid="holding-detail-trigger-h-long"');
    expect(html).toContain(LONG_AMOUNT);
    expect(html).toContain("kr-tabular");
  });
});
