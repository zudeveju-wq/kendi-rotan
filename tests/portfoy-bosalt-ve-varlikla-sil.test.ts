// @vitest-environment happy-dom
import { act, createElement, useRef, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { useCustomPortfolioActions } from "@/components/dashboard/useCustomPortfolioActions";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearPortfolioHoldings,
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  deleteCustomPortfolio,
  type CustomPortfolio,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

async function mount(node: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  await act(async () => {
    root.render(node);
  });
  return host;
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
}

function makeHolding(id: string, symbol: string, portfolioId?: string): HoldingRecord {
  return {
    id,
    symbol,
    name: symbol,
    assetClass: "BIST",
    currency: "TRY",
    quantity: "10",
    marketValueTry: "5000.00",
    costTry: "4000.00",
    portfolioId,
    trades: [
      {
        id: `tr-${id}`,
        side: "buy",
        tradeDate: "2025-02-05",
        quantity: "10.00000000",
        unitPrice: "400.00000000",
        feeAmount: "0.00000000",
        currency: "TRY",
        fxAtTradeDate: "35.932900",
        costTry: "4000.00",
        costUsdHistorical: "111.3186",
      },
    ],
  };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
  );
});

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    await act(async () => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("Portföy Boşaltma ve Varlıklarla Birlikte Silme — Motor, Tombstone ve UI", () => {
  it("clearPortfolioHoldings tek portföy (Genel Portföy) varken bile içindeki tüm varlıkları temizler", () => {
    const onlyDefault: CustomPortfolio[] = [{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME }];
    const holdings = [
      makeHolding("h-1", "THYAO.IS", DEFAULT_PORTFOLIO_ID),
      makeHolding("h-2", "ASELS.IS", undefined),
    ];

    const cleared = clearPortfolioHoldings(onlyDefault, holdings, DEFAULT_PORTFOLIO_ID);
    expect(cleared.removedCount).toBe(2);
    expect(cleared.removedHoldings.map((h) => h.id)).toEqual(["h-1", "h-2"]);
    expect(cleared.holdings).toEqual([]);
  });

  it("deleteCustomPortfolio delete_holdings modunda portföyü ve yalnızca onun varlıklarını siler", () => {
    const portfolios: CustomPortfolio[] = [
      { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
      { id: "pf-kripto", name: "Kripto Sepetim" },
    ];
    const holdings = [
      makeHolding("h-genel-1", "THYAO.IS", DEFAULT_PORTFOLIO_ID),
      makeHolding("h-genel-2", "TUPRS.IS", DEFAULT_PORTFOLIO_ID),
      makeHolding("h-kripto-1", "BTC", "pf-kripto"),
    ];

    const deleted = deleteCustomPortfolio(
      portfolios,
      holdings,
      DEFAULT_PORTFOLIO_ID,
      "pf-kripto",
      { mode: "delete_holdings" },
    );

    expect(deleted.portfolios.map((p) => p.id)).toEqual(["pf-kripto"]);
    expect(deleted.movedCount).toBe(0);
    expect(deleted.removedCount).toBe(2);
    expect(deleted.removedHoldings.map((h) => h.id)).toEqual(["h-genel-1", "h-genel-2"]);
    expect(deleted.holdings.map((h) => h.id)).toEqual(["h-kripto-1"]);
    expect(() =>
      deleteCustomPortfolio(deleted.portfolios, deleted.holdings, "pf-kripto", undefined, {
        mode: "delete_holdings",
      }),
    ).toThrow("En az bir portföy bulunmalıdır.");
  });

  it("clearPortfolio ve deletePortfolio(deleteHoldings) tombstone kaydeder ve kasa birleştirmede silinen varlık dirilmez", async () => {
    const remoteState: StoredAppState = {
      ...createDefaultState(),
      portfolios: [
        { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
        { id: "pf-kripto", name: "Kripto Sepetim" },
      ],
      holdings: [
        makeHolding("h-g1", "THYAO.IS", DEFAULT_PORTFOLIO_ID),
        makeHolding("h-k1", "BTC", "pf-kripto"),
      ],
      quickEntries: [
        {
          id: "qe-g1",
          holdingId: "h-g1",
          kind: "ASSET_BUY",
          amount: "4000.00",
          tradeDate: "2025-02-05",
          quantity: "10",
          unitPrice: "400",
          fxAtTradeDate: "35.932900",
          costTry: "4000.00",
          costUsdHistorical: "111.32",
        },
      ],
    };

    let latestState = remoteState;
    let clearFn: ((id: string) => { removedCount: number }) | null = null;
    let deleteFn: ((id: string, target?: string, opts?: { deleteHoldings?: boolean }) => { removedCount: number }) | null = null;

    function HookHarness() {
      const [state, setState] = useState<StoredAppState>(remoteState);
      const stateRef = useRef<StoredAppState>(state);
      stateRef.current = state;
      latestState = state;
      const actions = useCustomPortfolioActions(stateRef, setState, state.portfolios);
      clearFn = actions.clearPortfolio;
      deleteFn = actions.deletePortfolio;
      return null;
    }

    await mount(createElement(HookHarness));

    await act(async () => {
      const res = clearFn!(DEFAULT_PORTFOLIO_ID);
      expect(res.removedCount).toBe(1);
    });

    expect(latestState.holdings.map((h) => h.id)).toEqual(["h-k1"]);
    expect(latestState.quickEntries).toEqual([]);
    expect(latestState.deletedRecords?.["holding:h-g1"]).toBeTruthy();
    expect(latestState.deletedRecords?.["trade:tr-h-g1"]).toBeTruthy();
    expect(latestState.deletedRecords?.["quickEntry:qe-g1"]).toBeTruthy();

    // Uzak kasadaki eski kopya ile birleştirildiğinde silinen h-g1 geri gelmemeli
    const mergedAfterClear = mergeVaultStatesDeterministically(latestState, remoteState, {
      isLocalDirty: true,
    });
    expect(mergedAfterClear.state.holdings.map((h) => h.id)).toEqual(["h-k1"]);

    // Kripto Sepetim'i de varlığıyla birlikte sil (Genel Portföy kalır)
    await act(async () => {
      const res = deleteFn!("pf-kripto", DEFAULT_PORTFOLIO_ID, { deleteHoldings: true });
      expect(res.removedCount).toBe(1);
    });
    expect(latestState.portfolios?.map((p) => p.id)).toEqual([DEFAULT_PORTFOLIO_ID]);
    expect(latestState.holdings).toEqual([]);
    expect(latestState.deletedRecords?.["holding:h-k1"]).toBeTruthy();
    expect(latestState.deletedRecords?.["trade:tr-h-k1"]).toBeTruthy();
  });

  it("UI: tek Genel Portföy varken İçindekileri Boşalt çalışır; 2 portföyde Varlıklarla birlikte sil seçeneği sunulur", async () => {
    const initialState: StoredAppState = {
      ...createDefaultState(),
      portfolios: [{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME }],
      holdings: [
        makeHolding("h-1", "THYAO.IS", DEFAULT_PORTFOLIO_ID),
        makeHolding("h-2", "ASELS.IS", DEFAULT_PORTFOLIO_ID),
      ],
    };

    let currentState = initialState;
    function UiHarness() {
      const [state, setState] = useState<StoredAppState>(initialState);
      const stateRef = useRef<StoredAppState>(state);
      stateRef.current = state;
      currentState = state;
      const actions = useCustomPortfolioActions(stateRef, setState, state.portfolios);
      return createElement(PortfolioManagerCard, {
        holdings: state.holdings,
        usdTryRate: state.usdTryRate,
        portfolios: actions.portfolios,
        onRemoveHolding: () => {},
        onUpdateHolding: () => {},
        onCreatePortfolio: actions.createPortfolio,
        onRenamePortfolio: actions.renamePortfolio,
        onDeletePortfolio: actions.deletePortfolio,
        onClearPortfolio: actions.clearPortfolio,
        onMoveHoldingPortfolio: actions.moveHoldingPortfolio,
      });
    }

    const host = await mount(
      createElement(ActionToastProvider, null, createElement(PrivacyProvider, { defaultPrivate: false }, createElement(UiHarness))),
    );

    // 1) Tek portföy (Genel Portföy) seç -> Portföyü Sil yok ama İçindekileri Boşalt görünür
    await click(host.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    await click(document.body.querySelector<HTMLButtonElement>(`[data-testid="portfolio-filter-${DEFAULT_PORTFOLIO_ID}"]`)!);
    await click(host.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    expect(document.body.querySelector('[data-testid="portfolio-delete-open-btn"]')).toBeNull();
    const clearOpenBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="portfolio-clear-open-btn"]');
    expect(clearOpenBtn).not.toBeNull();

    await click(clearOpenBtn!);
    expect(host.querySelector('[data-testid="portfolio-clear-panel"]')?.textContent).toContain("2 varlık");
    await click(host.querySelector<HTMLButtonElement>('[data-testid="portfolio-clear-confirm-btn"]')!);

    expect(currentState.holdings).toEqual([]);
    await click(host.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    expect(document.body.querySelector('[data-testid="portfolio-clear-open-btn"]')).toBeNull();
    await click(document.body.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-sheet-close"]')!);

    // 2) İki portföy varken Genel Portföy'ü varlıklarla birlikte silme akışı
    const twoPortfolioState: StoredAppState = {
      ...createDefaultState(),
      portfolios: [
        { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
        { id: "pf-altin", name: "Evdeki Altınlar" },
      ],
      holdings: [
        makeHolding("h-a", "THYAO.IS", DEFAULT_PORTFOLIO_ID),
        makeHolding("h-b", "GRAM_ALTIN", "pf-altin"),
      ],
    };
    let stateTwo = twoPortfolioState;
    function TwoPortfolioHarness() {
      const [state, setState] = useState<StoredAppState>(twoPortfolioState);
      const stateRef = useRef<StoredAppState>(state);
      stateRef.current = state;
      stateTwo = state;
      const actions = useCustomPortfolioActions(stateRef, setState, state.portfolios);
      return createElement(PortfolioManagerCard, {
        holdings: state.holdings,
        usdTryRate: state.usdTryRate,
        portfolios: actions.portfolios,
        onRemoveHolding: () => {},
        onUpdateHolding: () => {},
        onDeletePortfolio: actions.deletePortfolio,
        onClearPortfolio: actions.clearPortfolio,
      });
    }

    const host2 = await mount(
      createElement(ActionToastProvider, null, createElement(PrivacyProvider, { defaultPrivate: false }, createElement(TwoPortfolioHarness))),
    );

    await click(host2.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    await click(document.body.querySelector<HTMLButtonElement>(`[data-testid="portfolio-filter-${DEFAULT_PORTFOLIO_ID}"]`)!);
    await click(host2.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    await click(document.body.querySelector<HTMLButtonElement>('[data-testid="portfolio-delete-open-btn"]')!);

    // Varsayılan güvenli mod: Başka portföye aktar
    expect(host2.querySelector('[data-testid="portfolio-delete-mode-move"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host2.querySelector('[data-testid="portfolio-delete-target-select"]')).not.toBeNull();

    // "Varlıklarla birlikte sil" moduna geçince uyarı görünür ve onayda Genel Portföy + içindeki varlık silinir
    await click(host2.querySelector<HTMLButtonElement>('[data-testid="portfolio-delete-mode-purge"]')!);
    expect(host2.querySelector('[data-testid="portfolio-delete-purge-warning"]')?.textContent).toContain("1 varlık");
    await click(host2.querySelector<HTMLButtonElement>('[data-testid="portfolio-delete-confirm-btn"]')!);

    expect(stateTwo.portfolios?.map((p) => p.id)).toEqual(["pf-altin"]);
    expect(stateTwo.holdings.map((h) => h.id)).toEqual(["h-b"]);
  });
});
