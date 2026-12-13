import { describe, expect, it } from "vitest";
import {
  applyCorporateAction,
  isCorporateActionEligibleAssetClass,
  previewCorporateAction,
  replayHoldingTrades,
  sanitizeCorporateActions,
  type CorporateActionRecord,
} from "@/core/finance";
import { applyCorporateActionInState } from "@/components/dashboard/corporateActionWrites";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { restoreStoredRecords, restoreUndo } from "@/components/dashboard/recordLifecycle";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";

function makeBistHolding(overrides?: Partial<HoldingRecord>): HoldingRecord {
  const replay = replayHoldingTrades("h-thyao", [
    {
      id: "tr-1",
      side: "buy",
      tradeDate: "2026-01-10",
      quantity: "100",
      unitPrice: "50",
      feeAmount: "0",
      currency: "TRY",
      fxAtTradeDate: "35.00",
    },
  ]);
  return {
    id: "h-thyao",
    symbol: "THYAO.IS",
    name: "Türk Hava Yolları",
    assetClass: "BIST",
    currency: "TRY",
    quantity: replay.openQuantity,
    costTry: replay.openCostTry,
    costUsdHistorical: replay.openCostUsdHistorical,
    averageCostTry: replay.averageCostTry,
    averageCostUsdHistorical: replay.averageCostUsdHistorical,
    marketValueTry: "6000.00",
    unitPrice: "60.00",
    fxAtTradeDate: "35.00",
    trades: replay.trades,
    ...overrides,
  };
}

describe("Kurumsal işlem motoru (bedelsiz / bölünme / bedelli)", () => {
  it("uygun varlık sınıflarını doğru filtreler", () => {
    expect(isCorporateActionEligibleAssetClass("BIST")).toBe(true);
    expect(isCorporateActionEligibleAssetClass("US")).toBe(true);
    expect(isCorporateActionEligibleAssetClass("US_EQUITY")).toBe(true);
    expect(isCorporateActionEligibleAssetClass("ETF")).toBe(true);
    expect(isCorporateActionEligibleAssetClass("TR_ETF")).toBe(true);
    expect(isCorporateActionEligibleAssetClass("FUND", "BYF")).toBe(true);

    expect(isCorporateActionEligibleAssetClass("TL_CASH")).toBe(false);
    expect(isCorporateActionEligibleAssetClass("CASH")).toBe(false);
    expect(isCorporateActionEligibleAssetClass("BES")).toBe(false);
    expect(isCorporateActionEligibleAssetClass("FUND", "EMEKLILIK")).toBe(false);
    expect(isCorporateActionEligibleAssetClass("CRYPTO")).toBe(false);
    expect(isCorporateActionEligibleAssetClass("COMMODITY")).toBe(false);
  });

  it("BIST %100 bedelsizde toplam TL ve tarihsel USD maliyetini birebir korur, birim fiyatı yarıya indirir", () => {
    const holding = makeBistHolding();
    const res = applyCorporateAction(
      holding,
      { kind: "bonus", effectiveDate: "2026-06-15", ratePct: "100" },
      { actionId: "bonus1", nowIso: "2026-12-13T08:00:00.000Z" },
    );

    expect(Number(res.holding.quantity)).toBe(200);
    expect(res.holding.costTry).toBe(holding.costTry);
    expect(res.holding.costUsdHistorical).toBe(holding.costUsdHistorical);
    expect(Number(res.holding.averageCostTry)).toBe(25);
    expect(Number(res.holding.unitPrice)).toBe(30);
    expect(res.holding.corporateActions).toHaveLength(1);
    expect(res.holding.corporateActions?.[0].kind).toBe("bonus");
  });

  it("ABD 4:1 split ve 1:5 ters bölünmede toplam maliyeti korur", () => {
    const replay = replayHoldingTrades("h-aapl", [
      {
        id: "tr-us-1",
        side: "buy",
        tradeDate: "2026-02-01",
        quantity: "10",
        unitPrice: "200",
        feeAmount: "0",
        currency: "USD",
        fxAtTradeDate: "36.00",
      },
    ]);
    const usHolding: HoldingRecord = {
      id: "h-aapl",
      symbol: "AAPL",
      name: "Apple Inc.",
      assetClass: "US_EQUITY",
      currency: "USD",
      quantity: replay.openQuantity,
      costTry: replay.openCostTry,
      costUsdHistorical: replay.openCostUsdHistorical,
      averageCostTry: replay.averageCostTry,
      averageCostUsdHistorical: replay.averageCostUsdHistorical,
      marketValueTry: "75000.00",
      unitPrice: "220.00",
      fxAtTradeDate: "36.00",
      trades: replay.trades,
    };

    const split4 = applyCorporateAction(
      usHolding,
      { kind: "split", effectiveDate: "2026-05-01", ratioNumerator: "4", ratioDenominator: "1" },
      { actionId: "sp4", nowIso: "2026-12-13T08:00:00.000Z" },
    );
    expect(Number(split4.holding.quantity)).toBe(40);
    expect(split4.holding.costTry).toBe(usHolding.costTry);
    expect(split4.holding.costUsdHistorical).toBe(usHolding.costUsdHistorical);
    expect(Number(split4.holding.averageCostUsdHistorical)).toBe(50);
    expect(Number(split4.holding.unitPrice)).toBe(55);

    const rev5 = applyCorporateAction(
      split4.holding,
      { kind: "split", effectiveDate: "2026-08-01", ratioNumerator: "1", ratioDenominator: "5" },
      { actionId: "rv5", nowIso: "2026-12-13T08:05:00.000Z" },
    );
    expect(Number(rev5.holding.quantity)).toBe(8);
    expect(rev5.holding.costTry).toBe(usHolding.costTry);
    expect(rev5.holding.costUsdHistorical).toBe(usHolding.costUsdHistorical);
    expect(Number(rev5.holding.averageCostUsdHistorical)).toBe(250);
    expect(Number(rev5.holding.unitPrice)).toBe(275);
  });

  it("tarih koruması: yalnızca effectiveDate ve önceki işlemler bölünür", () => {
    const replay = replayHoldingTrades("h-mixed", [
      {
        id: "tr-early",
        side: "buy",
        tradeDate: "2026-01-10",
        quantity: "100",
        unitPrice: "40",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "35.00",
      },
      {
        id: "tr-late",
        side: "buy",
        tradeDate: "2026-07-01",
        quantity: "50",
        unitPrice: "25",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "38.00",
      },
    ]);
    const holding: HoldingRecord = {
      id: "h-mixed",
      symbol: "SISE.IS",
      name: "Şişecam",
      assetClass: "BIST",
      currency: "TRY",
      quantity: replay.openQuantity,
      costTry: replay.openCostTry,
      costUsdHistorical: replay.openCostUsdHistorical,
      averageCostTry: replay.averageCostTry,
      averageCostUsdHistorical: replay.averageCostUsdHistorical,
      marketValueTry: "4000.00",
      trades: replay.trades,
    };

    const res = applyCorporateAction(
      holding,
      { kind: "bonus", effectiveDate: "2026-06-15", ratePct: "100" },
      { actionId: "dt1", nowIso: "2026-12-13T08:00:00.000Z" },
    );

    const early = res.holding.trades?.find((t) => t.id === "tr-early");
    const late = res.holding.trades?.find((t) => t.id === "tr-late");
    expect(Number(early?.quantity)).toBe(200);
    expect(Number(early?.unitPrice)).toBe(20);
    expect(Number(late?.quantity)).toBe(50);
    expect(Number(late?.unitPrice)).toBe(25);
    expect(Number(res.holding.quantity)).toBe(250);
    expect(res.holding.costTry).toBe("5250.00");
  });

  it("BIST %100 bedellide rüçhan maliyetini ekler ve tarihsel USD maliyetini doğru günceller", () => {
    const replay = replayHoldingTrades("h-rights", [
      {
        id: "tr-r1",
        side: "buy",
        tradeDate: "2026-01-10",
        quantity: "100",
        unitPrice: "10",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "30.00",
      },
    ]);
    const holding: HoldingRecord = {
      id: "h-rights",
      symbol: "AKBNK.IS",
      name: "Akbank",
      assetClass: "BIST",
      currency: "TRY",
      quantity: replay.openQuantity,
      costTry: replay.openCostTry,
      costUsdHistorical: replay.openCostUsdHistorical,
      averageCostTry: replay.averageCostTry,
      averageCostUsdHistorical: replay.averageCostUsdHistorical,
      marketValueTry: "1200.00",
      trades: replay.trades,
    };

    const res = applyCorporateAction(
      holding,
      {
        kind: "rights",
        effectiveDate: "2026-06-15",
        ratePct: "100",
        subscriptionPrice: "1.00",
        commission: "0",
        usdTryRate: "40.00",
      },
      { actionId: "rg1", nowIso: "2026-12-13T08:00:00.000Z" },
    );

    expect(Number(res.holding.quantity)).toBe(200);
    expect(res.holding.costTry).toBe("1100.00");
    expect(Number(res.holding.averageCostTry)).toBe(5.5);
    // Eski USD = 1000/30 = 33.3333, Yeni USD = 100/40 = 2.5000 -> toplam 35.8333
    expect(res.holding.costUsdHistorical).toBe("35.8333");
    expect(res.holding.trades?.some((t) => t.id === "corp-rights-rg1")).toBe(true);
  });

  it("hak eden lot yokken bedelliyi, negatif/sıfır oranı reddeder ve çift uygulamada uyarır", () => {
    const holding = makeBistHolding();
    expect(() =>
      applyCorporateAction(
        holding,
        { kind: "rights", effectiveDate: "2025-12-01", ratePct: "100", subscriptionPrice: "1.00" },
        { actionId: "bad1", nowIso: "2026-12-13T08:00:00.000Z" },
      ),
    ).toThrow(/hak eden lot/i);

    expect(() =>
      previewCorporateAction(holding, { kind: "bonus", effectiveDate: "2026-06-15", ratePct: "0" }),
    ).toThrow(/sıfırdan büyük/i);

    expect(() =>
      previewCorporateAction(holding, { kind: "split", effectiveDate: "2026-06-15", ratioNumerator: "-2", ratioDenominator: "1" }),
    ).toThrow(/sıfırdan büyük/i);

    const once = applyCorporateAction(
      holding,
      { kind: "bonus", effectiveDate: "2026-06-15", ratePct: "100" },
      { actionId: "dup1", nowIso: "2026-12-13T08:00:00.000Z" },
    );
    const previewAgain = previewCorporateAction(once.holding, {
      kind: "bonus",
      effectiveDate: "2026-06-15",
      ratePct: "100",
    });
    expect(previewAgain.isDuplicateWarning).toBe(true);
  });

  it("eski trades'siz kayıt için maliyet değişmezliği, sanitize, yedek round-trip ve Undo çalışır", async () => {
    const legacyHolding: HoldingRecord = {
      id: "h-legacy",
      symbol: "EREGL.IS",
      name: "Erdemir",
      assetClass: "BIST",
      currency: "TRY",
      quantity: "100",
      costTry: "5000.00",
      costUsdHistorical: "142.8571",
      averageCostTry: "50.0000",
      marketValueTry: "5500.00",
      unitPrice: "55.00",
    };

    const baseState = { ...createDefaultState(), isDemoData: false, holdings: [legacyHolding] };
    // Eski yedekte corporateActions yok -> hatasız açılmalı
    const legacyEnv = await createBackupEnvelope(baseState);
    const parsedLegacy = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(legacyEnv));
    const restoredLegacy = restoreStoredRecords(createDefaultState(), parsedLegacy.payload);
    expect(restoredLegacy.holdings[0].corporateActions).toBeUndefined();

    // Kurumsal işlem uygula -> Undo ile birebir geri al
    const applied = applyCorporateActionInState(
      baseState,
      "h-legacy",
      { kind: "bonus", effectiveDate: "2026-06-15", ratePct: "50" },
      { actionId: "leg1", nowIso: "2026-12-13T08:00:00.000Z" },
    );
    expect(Number(applied.holding.quantity)).toBe(150);
    expect(applied.holding.costTry).toBe("5000.00");
    expect(applied.holding.costUsdHistorical).toBe("142.8571");

    const undone = restoreUndo(applied.state, applied.undo);
    expect(Number(undone.holdings[0].quantity)).toBe(100);
    expect(undone.holdings[0].corporateActions).toBeUndefined();

    // Yeni yedek round-trip
    const newEnv = await createBackupEnvelope(applied.state);
    const parsedNew = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(newEnv));
    const restoredNew = restoreStoredRecords(createDefaultState(), parsedNew.payload);
    expect(restoredNew.holdings[0].corporateActions).toHaveLength(1);
    expect(sanitizeCorporateActions([{ bad: true }] as unknown as CorporateActionRecord[])).toBeUndefined();
  });
});
