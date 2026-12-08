import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  createDefaultState,
  derivePortfolioMetrics,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { assertPositive } from "@/components/dashboard/recordCost";
import {
  appendQuickEntry,
  applyCashflowUpdate,
  applyHoldingUpdate,
  applyQuickEntryUpdate,
  deleteCashflowRecord,
  restoreStoredRecords,
} from "@/components/dashboard/recordCrud";
import { normalizeLocaleNumber, parseLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import {
  applyPortfolioTrade,
  deleteTradeFromHolding,
  updateTradeInHolding,
} from "@/components/dashboard/recordTrade";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  createCustomPortfolio,
  DEFAULT_PORTFOLIO_ID,
  renameCustomPortfolio,
  replayHoldingTrades,
  summarizeCustomPortfolios,
  toDecimal,
} from "@/core/finance";

function makeCleanState(): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "11111111-1111-4111-8111-111111111111",
    isDemoData: false,
    usdTryRate: "36.00",
    holdings: [],
    cashflows: [],
    quickEntries: [],
    netWorthSnapshots: [],
    deletedRecords: {},
  };
}

function assertHoldingMatchesReplay(holding: HoldingRecord): void {
  expect(Array.isArray(holding.trades) && holding.trades.length > 0).toBe(true);
  const replay = replayHoldingTrades(holding.id, holding.trades!);
  expect(holding.quantity).toBe(replay.openQuantity);
  expect(holding.costTry).toBe(replay.openCostTry);
  expect(holding.costUsdHistorical).toBe(replay.openCostUsdHistorical);
  expect(holding.averageCostTry).toBe(replay.averageCostTry);
  expect(holding.averageCostUsdHistorical).toBe(replay.averageCostUsdHistorical);
  expect(holding.tradeDate).toBe(replay.lastTradeDate);
}

describe("Veri Bütünlüğü ve Trade <-> Holding Değişmezleri", () => {
  it("karışık TRY+USD alım, kısmi satım, işlem düzenleme ve silme zincirinde holding üst alanları replay çıktısıyla birebir eşleşir", () => {
    let state = makeCleanState();

    // 1. TRY alım
    const buy1 = applyPortfolioTrade(
      state,
      {
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        side: "buy",
        tradeDate: "2026-03-10",
        quantity: "100",
        unitPrice: "250",
        feeAmount: "10",
        fxAtTradeDate: "35.00",
        portfolioId: DEFAULT_PORTFOLIO_ID,
      },
      { tradeId: "tr-1", holdingId: "h-thyao" },
    );
    state = buy1.state;
    assertHoldingMatchesReplay(buy1.holding);
    expect(buy1.holding.updatedAt).toBeTruthy();
    expect(buy1.holding.trades?.[0]?.updatedAt).toBeTruthy();

    // 2. Aynı varlığa USD cinsinden ek alım (karışık para birimi)
    const buy2 = applyPortfolioTrade(
      state,
      {
        holdingId: "h-thyao",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-04-15",
        quantity: "50",
        unitPrice: "8.00",
        feeAmount: "2.00",
        fxAtTradeDate: "36.00",
      },
      { tradeId: "tr-2", holdingId: "h-thyao" },
    );
    state = buy2.state;
    assertHoldingMatchesReplay(buy2.holding);
    expect(buy2.holding.trades?.map((t) => t.currency)).toEqual(["TRY", "USD"]);

    // 3. Kısmi satım
    const sell1 = applyPortfolioTrade(
      state,
      {
        holdingId: "h-thyao",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        side: "sell",
        tradeDate: "2026-05-20",
        quantity: "60",
        unitPrice: "320",
        feeAmount: "15",
        fxAtTradeDate: "37.00",
      },
      { tradeId: "tr-3", holdingId: "h-thyao" },
    );
    state = sell1.state;
    assertHoldingMatchesReplay(sell1.holding);

    // 4. Tekil işlem düzenleme (tarih geriye çekme + fiyat + para birimi değişimi)
    const edited = updateTradeInHolding(state, "h-thyao", "tr-2", {
      tradeDate: "2026-02-01",
      currency: "TRY",
      unitPrice: "275",
      fxAtTradeDate: "34.50",
      feeAmount: "5",
    });
    state = edited.state;
    assertHoldingMatchesReplay(edited.holding);
    expect(edited.holding.trades?.[0]?.id).toBe("tr-2");
    expect(edited.holding.trades?.[0]?.tradeDate).toBe("2026-02-01");
    expect(edited.holding.trades?.[0]?.currency).toBe("TRY");

    // 5. İşlem silme
    const deleted = deleteTradeFromHolding(state, "h-thyao", "tr-3");
    state = deleted.state;
    expect(deleted.holding).not.toBeNull();
    assertHoldingMatchesReplay(deleted.holding!);
    expect(deleted.holding!.trades).toHaveLength(2);
    expect(state.deletedRecords?.["trade:tr-3"]).toBeTruthy();
  });

  it("tek işlemli varlıkta applyHoldingUpdate sonrası trades[0] ve üst seviye alanlar birebir tutarlıdır", () => {
    const start = applyPortfolioTrade(
      makeCleanState(),
      {
        symbol: "VOO",
        name: "Vanguard S&P 500",
        assetClass: "US_EQUITY",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-11-20",
        quantity: "10",
        unitPrice: "500",
        fxAtTradeDate: "36.00",
      },
      { tradeId: "tr-voo-1", holdingId: "h-voo" },
    ).state;

    const updated = applyHoldingUpdate(start, "h-voo", {
      tradeDate: "2026-10-05",
      unitPrice: "480",
      fxAtTradeDate: "35.00",
      currency: "USD",
    });
    const holding = updated.holdings[0]!;
    assertHoldingMatchesReplay(holding);
    expect(holding.tradeDate).toBe("2026-10-05");
    expect(holding.trades?.[0]?.tradeDate).toBe("2026-10-05");
    expect(holding.costTry).toBe("168000.00");
    expect(holding.updatedAt).toBeTruthy();
    expect(holding.trades?.[0]?.updatedAt).toBe(holding.updatedAt);
  });
});

describe("Matematik, Decimal Hassasiyeti ve Poka-Yoke Değişmezleri", () => {
  it("openQuantity * averageCostTry ≈ openCostTry (±0.01 TL) ve USD karşılığı tutarlıdır", () => {
    const replay = replayHoldingTrades("h-math", [
      { id: "t1", side: "buy", tradeDate: "2026-01-10", quantity: "33.33333333", unitPrice: "123.45", feeAmount: "7.89", currency: "TRY", fxAtTradeDate: "35.123456" },
      { id: "t2", side: "buy", tradeDate: "2026-02-14", quantity: "17.75", unitPrice: "4.125", feeAmount: "1.25", currency: "USD", fxAtTradeDate: "35.876543" },
      { id: "t3", side: "sell", tradeDate: "2026-03-20", quantity: "19.5", unitPrice: "155.50", feeAmount: "5.00", currency: "TRY", fxAtTradeDate: "36.25" },
    ]);

    const qty = new Decimal(replay.openQuantity);
    const impliedTry = qty.mul(replay.averageCostTry);
    const impliedUsd = qty.mul(replay.averageCostUsdHistorical);

    expect(impliedTry.minus(replay.openCostTry).abs().lte("0.01")).toBe(true);
    expect(impliedUsd.minus(replay.openCostUsdHistorical).abs().lte("0.01")).toBe(true);
  });

  it("mikro kripto adetleri (0.00000001) ve Türkçe binlik/ondalık formatları sıfır kayıpla işlenir", () => {
    const micro = replayHoldingTrades("h-btc", [
      { id: "b1", side: "buy", tradeDate: "2026-06-01", quantity: "0.00000001", unitPrice: "95000", currency: "USD", fxAtTradeDate: "36.00" },
      { id: "b2", side: "buy", tradeDate: "2026-06-02", quantity: "0.00000002", unitPrice: "98000", currency: "USD", fxAtTradeDate: "36.50" },
    ]);
    expect(micro.openQuantity).toBe("0.00000003");
    expect(toDecimal(micro.openCostUsdHistorical).gt(0)).toBe(true);
    expect(toDecimal(micro.openCostTry).gt(0)).toBe(true);

    expect(normalizeLocaleNumber("107.260,50")).toBe("107260.50");
    expect(normalizeLocaleNumber("0,00045")).toBe("0.00045");
    expect(normalizeLocaleNumber("1.250.000,75")).toBe("1250000.75");
    expect(parseLocaleDecimal("107.260,50")?.toFixed(2)).toBe("107260.50");
    expect(assertPositive("107.260,50", "Maliyet", 2)).toBe("107260.50");
    expect(assertPositive("0,00045", "Adet", 8)).toBe("0.00045000");

    expect(normalizeLocaleNumber("12.34,5")).toBeNull();
    expect(normalizeLocaleNumber("NaN")).toBeNull();
    expect(normalizeLocaleNumber("Infinity")).toBeNull();
  });

  it("genel portföy toplamı = açık varlıklar toplamı = özel portföyler toplamı denkliği sağlanır", () => {
    let state = makeCleanState();
    const p1 = createCustomPortfolio(state.portfolios!, "Temettü", "pf-div", "2026-01-01T00:00:00.000Z");
    const p2 = createCustomPortfolio(p1.portfolios, "Kripto", "pf-cry", "2026-01-02T00:00:00.000Z");
    state = { ...state, portfolios: p2.portfolios };

    state = applyPortfolioTrade(
      state,
      { symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY", side: "buy", tradeDate: "2026-01-10", quantity: "100", unitPrice: "300", fxAtTradeDate: "36", liveUnitPrice: "320", portfolioId: DEFAULT_PORTFOLIO_ID },
      { tradeId: "t-a", holdingId: "h-a" },
    ).state;
    state = applyPortfolioTrade(
      state,
      { symbol: "EREGL.IS", name: "Ereğli", assetClass: "BIST", currency: "TRY", side: "buy", tradeDate: "2026-01-11", quantity: "200", unitPrice: "50", fxAtTradeDate: "36", liveUnitPrice: "55", portfolioId: "pf-div" },
      { tradeId: "t-b", holdingId: "h-b" },
    ).state;
    state = applyPortfolioTrade(
      state,
      { symbol: "BTC", name: "Bitcoin", assetClass: "CRYPTO", currency: "USD", side: "buy", tradeDate: "2026-01-12", quantity: "0.05", unitPrice: "90000", fxAtTradeDate: "36", liveUnitPrice: "92000", livePriceCurrency: "USD", portfolioId: "pf-cry" },
      { tradeId: "t-c", holdingId: "h-c" },
    ).state;
    // Tamamen kapatılan pozisyon toplamı etkilememeli
    state = applyPortfolioTrade(
      state,
      { symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY", side: "buy", tradeDate: "2026-01-05", quantity: "10", unitPrice: "80", fxAtTradeDate: "36", portfolioId: "pf-div" },
      { tradeId: "t-d1", holdingId: "h-d" },
    ).state;
    state = applyPortfolioTrade(
      state,
      { holdingId: "h-d", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY", side: "sell", tradeDate: "2026-01-06", quantity: "10", unitPrice: "90", fxAtTradeDate: "36" },
      { tradeId: "t-d2", holdingId: "h-d" },
    ).state;

    const metrics = derivePortfolioMetrics(state);
    const openSum = state.holdings
      .filter((h) => toDecimal(h.quantity).gt(0))
      .reduce((acc, h) => acc.plus(toDecimal(h.marketValueTry)), toDecimal("0"));
    const summaries = summarizeCustomPortfolios(state.holdings, state.portfolios!);
    const customSum = summaries.reduce((acc, s) => acc.plus(toDecimal(s.totalValueTry)), toDecimal("0"));

    expect(metrics.totalPortfolioTry).toBe(openSum.toFixed(2));
    expect(customSum.toFixed(2)).toBe(openSum.toFixed(2));
    expect(summaries.reduce((acc, s) => acc + s.holdingCount, 0)).toBe(3);
  });

  it("geçersiz/uç girdilerde Poka-Yoke reddeder ve önceki state sıfır bozulma ile korunur", () => {
    const seeded = applyPortfolioTrade(
      makeCleanState(),
      { symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY", side: "buy", tradeDate: "2026-03-10", quantity: "10", unitPrice: "250", fxAtTradeDate: "36" },
      { tradeId: "tr-valid", holdingId: "h-valid" },
    ).state;
    const stateWithCashflow: StoredAppState = {
      ...seeded,
      cashflows: [
        { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "50000.00", currency: "TRY", flowDate: "2026-03-15", isRecurring: true, note: "" },
      ],
    };
    const snapshot = structuredClone(stateWithCashflow);

    for (const bad of ["0", "-5", "NaN", "Infinity", "-Infinity", "abc", ""]) {
      expect(() => applyHoldingUpdate(stateWithCashflow, "h-valid", { quantity: bad })).toThrow();
      expect(() => applyCashflowUpdate(stateWithCashflow, "cf-1", { amount: bad })).toThrow();
      expect(() =>
        applyPortfolioTrade(
          stateWithCashflow,
          { symbol: "GARAN.IS", name: "Garanti", assetClass: "BIST", currency: "TRY", side: "buy", tradeDate: "2026-03-12", quantity: bad, unitPrice: "100", fxAtTradeDate: "36" },
          { tradeId: "tr-bad", holdingId: "h-bad" },
        ),
      ).toThrow();
    }

    // Geçersiz tarih ve açık pozisyondan fazla satış
    expect(() =>
      updateTradeInHolding(stateWithCashflow, "h-valid", "tr-valid", { tradeDate: "2026-02-30" }),
    ).toThrow();
    expect(() =>
      applyPortfolioTrade(
        stateWithCashflow,
        { holdingId: "h-valid", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY", side: "sell", tradeDate: "2026-03-15", quantity: "10.00000001", unitPrice: "260", fxAtTradeDate: "36" },
        { tradeId: "tr-oversell", holdingId: "h-valid" },
      ),
    ).toThrow();

    expect(stateWithCashflow).toEqual(snapshot);
  });
});

describe("Tam Round-Trip Kalıcılık (JSON -> parseStoredAppState -> restoreStoredRecords)", () => {
  it("tradeDate, updatedAt, currency, trades, portfolioId ve deletedRecords eksiksiz korunur", () => {
    let state = makeCleanState();
    const createdPf = createCustomPortfolio(
      state.portfolios!,
      "Uzun Vade",
      "pf-long",
      "2026-02-01T10:00:00.000Z",
      "2026-02-01T10:00:00.000Z",
    );
    state = {
      ...state,
      portfolios: renameCustomPortfolio(createdPf.portfolios, "pf-long", "Uzun Vade Rev", "2026-08-01T12:00:00.000Z"),
    };
    state = applyPortfolioTrade(
      state,
      { symbol: "VOO", name: "Vanguard S&P 500", assetClass: "US_EQUITY", currency: "USD", side: "buy", tradeDate: "2026-07-15", quantity: "4", unitPrice: "510", fxAtTradeDate: "36.25", portfolioId: "pf-long" },
      { tradeId: "tr-rt-1", holdingId: "h-rt-1" },
    ).state;
    state = appendQuickEntry(state, {
      quickId: "qe-rt-1",
      holdingId: "h-qe-1",
      kind: "CASH_ADD",
      amount: "15000",
      tradeDate: "2026-07-20",
      fxAtTradeDate: "36.25",
      portfolioId: "pf-long",
    });
    state = applyQuickEntryUpdate(state, "qe-rt-1", { tradeDate: "2026-07-18" });
    state = {
      ...state,
      cashflows: [
        { id: "cf-keep", flowType: "INCOME", category: "SALARY", amount: "90000.00", currency: "TRY", flowDate: "2026-07-01", isRecurring: true, note: "Maaş", updatedAt: "2026-07-05T09:00:00.000Z" },
        { id: "cf-del", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "1200.00", currency: "TRY", flowDate: "2026-07-02", isRecurring: false, note: "" },
      ],
    };
    state = deleteCashflowRecord(state, "cf-del").state;

    const raw = JSON.stringify(state);
    const parsed = parseStoredAppState(raw, createDefaultState());
    expect(parsed).not.toBeNull();
    const restored = restoreStoredRecords(createDefaultState(), parsed!);

    const origHolding = state.holdings.find((h) => h.id === "h-rt-1")!;
    const roundHolding = restored.holdings.find((h) => h.id === "h-rt-1")!;
    expect(roundHolding.tradeDate).toBe("2026-07-15");
    expect(roundHolding.updatedAt).toBe(origHolding.updatedAt);
    expect(roundHolding.currency).toBe("USD");
    expect(roundHolding.portfolioId).toBe("pf-long");
    expect(roundHolding.trades).toHaveLength(1);
    expect(roundHolding.trades?.[0]?.updatedAt).toBe(origHolding.trades?.[0]?.updatedAt);

    const roundCf = restored.cashflows.find((c) => c.id === "cf-keep")!;
    expect(roundCf.updatedAt).toBe("2026-07-05T09:00:00.000Z");

    const origQe = state.quickEntries?.find((q) => q.id === "qe-rt-1");
    const roundQe = restored.quickEntries?.find((q) => q.id === "qe-rt-1");
    expect(roundQe?.tradeDate).toBe("2026-07-18");
    expect(roundQe?.updatedAt).toBe(origQe?.updatedAt);

    const roundPf = restored.portfolios?.find((p) => p.id === "pf-long");
    expect(roundPf?.name).toBe("Uzun Vade Rev");
    expect(roundPf?.updatedAt).toBe("2026-08-01T12:00:00.000Z");

    expect(restored.deletedRecords?.["cashflow:cf-del"]).toBeTruthy();
  });
});
