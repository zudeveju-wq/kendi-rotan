import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import {
  appendQuickEntry,
  applyCashflowUpdate,
  applyHoldingUpdate,
  applyQuickEntryUpdate,
  applySnapshotUpdate,
  deleteCashflowRecord,
  deleteHoldingRecord,
  deleteQuickEntryRecord,
  deleteSnapshotRecord,
  restoreUndo,
  sumMarketValueTry,
  sumSnapshotNetWorth,
} from "@/components/dashboard/recordCrud";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { UndoDeleteBanner } from "@/components/records/recordUi";
import {
  calculateHistoricalUsdCost,
  createNetWorthSnapshot,
  toDecimal,
} from "@/core/finance";
import type { UndoEntry } from "@/components/dashboard/recordTypes";

const BAD_INPUTS = ["-1", "0", "NaN", "", "  ", "abc"] as const;

function createSeedState(): StoredAppState {
  return {
    ...createDefaultState(),
    holdings: [
      { id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1", marketValueTry: "120000", costTry: "120000", portfolioId: DEFAULT_PORTFOLIO_ID },
      { id: "h-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY", quantity: "1000", marketValueTry: "320000", costTry: "250000", portfolioId: DEFAULT_PORTFOLIO_ID },
    ],
    cashflows: [
      { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "85000", currency: "TRY", flowDate: "2026-12-15", isRecurring: true },
    ],
  };
}

describe("Faz 9C — Kayıt yönetimi CRUD ve geri al", () => {
  it("varlık, hızlı giriş ve aylık snapshot düzenlemesi decimal.js toplamlarını günceller", () => {
    const seed = createSeedState();
    const tiny = {
      ...seed,
      holdings: [
        { ...seed.holdings[0], quantity: "1", marketValueTry: "0.10", costTry: "0.10" },
        { ...seed.holdings[1], quantity: "1", marketValueTry: "0.20", costTry: "0.20" },
      ],
    };
    const updated = applyHoldingUpdate(tiny, "h-2", {
      quantity: "2",
      unitPrice: "0.10",
      costTry: "0.20",
      marketValueTry: "0.30",
      tradeDate: "2024-06-01",
      fxAtTradeDate: "32.00",
    });
    const holding = updated.holdings.find((item) => item.id === "h-2");
    expect(sumMarketValueTry(updated.holdings)).toBe("0.40");
    expect(holding?.costUsdHistorical).toBe(calculateHistoricalUsdCost(holding?.costTry ?? "0", "32.00").toFixed(4));
    expect(toDecimal("0.10").plus("0.30").toFixed(2)).toBe("0.40");

    const oct = createNetWorthSnapshot("2026-10", "0.10", "TRY");
    const nov = createNetWorthSnapshot("2026-11", "0.20", "TRY");
    const snapped = applySnapshotUpdate(
      { ...updated, netWorthSnapshots: [oct, nov] },
      nov.fingerprint,
      { netWorth: "0.30" },
    );
    expect(sumSnapshotNetWorth(snapped.netWorthSnapshots)).toBe("0.40");

    const added = appendQuickEntry(seed, {
      quickId: "qe-1",
      holdingId: "h-q",
      kind: "CASH_ADD",
      amount: "2500.50",
      tradeDate: "2026-12-04",
      fxAtTradeDate: "40.00",
    });
    const quickEdited = applyQuickEntryUpdate(added, "qe-1", {
      amount: "2500.50",
      tradeDate: "2026-05-01",
      fxAtTradeDate: "40.00",
    });
    const quickHolding = quickEdited.holdings.find((item) => item.id === "h-q");
    expect(toDecimal(quickHolding?.marketValueTry ?? "0").eq("2500.50")).toBe(true);
    expect(quickHolding?.costUsdHistorical).toBe(
      calculateHistoricalUsdCost(quickHolding?.costTry ?? "0", "40.00").toFixed(4),
    );
    expect(sumMarketValueTry(quickEdited.holdings)).toBe(
      toDecimal(sumMarketValueTry(seed.holdings)).plus("2500.50").toFixed(2),
    );
  });

  it("negatif, NaN ve boş düzenleme girişlerini Poka-Yoke ile reddeder", () => {
    const state = createSeedState();
    const before = JSON.stringify(state.holdings);
    const snap = createNetWorthSnapshot("2026-10", "1000.00", "TRY");
    const withSnap = { ...state, netWorthSnapshots: [snap] };
    for (const bad of BAD_INPUTS) {
      expect(() => applyHoldingUpdate(state, "h-2", { quantity: bad })).toThrow();
      expect(() => applyHoldingUpdate(state, "h-2", { unitPrice: bad })).toThrow();
      expect(() => applyHoldingUpdate(state, "h-2", { costTry: bad })).toThrow();
      expect(() => applyCashflowUpdate(state, "cf-1", { amount: bad })).toThrow();
      expect(() => applySnapshotUpdate(withSnap, snap.fingerprint, { netWorth: bad })).toThrow();
      expect(() =>
        appendQuickEntry(state, {
          quickId: "qe-x",
          holdingId: "h-x",
          kind: "ASSET_BUY",
          amount: bad,
          tradeDate: "2026-12-04",
          fxAtTradeDate: "36.00",
        }),
      ).toThrow();
    }
    expect(JSON.stringify(state.holdings)).toBe(before);
  });

  it("silme ardından geri al kaydı birebir yerine koyar", () => {
    const state = createSeedState();
    const holdingGone = deleteHoldingRecord(state, "h-2");
    expect(holdingGone.undo?.kind).toBe("holding");
    expect(restoreUndo(holdingGone.state, holdingGone.undo as UndoEntry).holdings).toEqual(state.holdings);

    const cashGone = deleteCashflowRecord(state, "cf-1");
    expect(restoreUndo(cashGone.state, cashGone.undo as UndoEntry).cashflows).toEqual(state.cashflows);

    const snap = createNetWorthSnapshot("2026-11", "1342987.65", "TRY");
    const withSnap = { ...state, netWorthSnapshots: [snap] };
    const snapGone = deleteSnapshotRecord(withSnap, snap.fingerprint);
    expect(restoreUndo(snapGone.state, snapGone.undo as UndoEntry).netWorthSnapshots).toEqual([snap]);

    const added = appendQuickEntry(state, {
      quickId: "qe-1",
      holdingId: "h-q",
      kind: "ASSET_BUY",
      amount: "1000.00",
      tradeDate: "2026-12-04",
      fxAtTradeDate: "36.00",
    });
    const quickGone = deleteQuickEntryRecord(added, "qe-1");
    const restored = restoreUndo(quickGone.state, quickGone.undo as UndoEntry);
    expect(restored.quickEntries).toEqual(added.quickEntries);
    expect(restored.holdings).toEqual(added.holdings);
  });

  it("gizlilik modunda liste ve geri al tutarları maskeler", () => {
    const state = createSeedState();
    const snap = createNetWorthSnapshot("2026-11", "5000.00", "TRY");
    const undo: UndoEntry = {
      kind: "holding",
      index: 1,
      holding: state.holdings[1],
      quickEntry: null,
      quickIndex: 0,
    };
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioManagerCard, {
          holdings: state.holdings,
          usdTryRate: "36.00",
          onAddHolding: () => undefined,
          onRemoveHolding: () => undefined,
          onUpdateHolding: () => undefined,
        }),
        createElement(QuickEntryPanel, { snapshots: [snap], quickEntries: [] }),
        createElement(UndoDeleteBanner, { undo, onUndo: () => undefined, onDismiss: () => undefined }),
      ),
    );
    expect(html).toContain("****");
    expect(html).toContain("category-group-toggle-");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Geri Al");
    expect(html).toContain("kr-tabular");
    expect(html).toContain("kr-touch-btn");
    expect(html).toContain('data-privacy-masked="true"');
    expect(html).not.toContain("320.000,00");
    expect(html).not.toContain("5.000,00");
    expect(html).not.toContain("320000");
    expect(html).not.toContain("5000.00");
  });

  it("varlık düzenlemede Maliyet (TL) doğrudan değiştirildiğinde birim fiyatı maliyetten türetir", () => {
    const seed = createDefaultState();
    const state = {
      ...seed,
      holdings: [
        {
          id: "h-geh",
          symbol: "GEH",
          name: "Garanti Emeklilik Hisse EYF",
          assetClass: "FUND" as const,
          subType: "EMEKLILIK" as const,
          currency: "TRY" as const,
          quantity: "47885",
          unitPrice: "223.99498799",
          costTry: "10726000.00",
          marketValueTry: "118115.58",
          tradeDate: "2026-01-15",
          fxAtTradeDate: "50.899900",
        },
      ],
    };

    const fixed = applyHoldingUpdate(state, "h-geh", { costTry: "107260" });
    const h = fixed.holdings[0]!;
    expect(h.costTry).toBe("107260.00");
    expect(toDecimal(h.unitPrice ?? "0").toFixed(4)).toBe("2.2399");
  });
});
