import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  deleteCashflowRecord,
  deleteHoldingRecord,
  restoreUndo,
} from "@/components/dashboard/recordLifecycle";
import { deleteTradeFromHolding } from "@/components/dashboard/recordTrade";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { PortfolioTradeRecord } from "@/core/finance";

function makeTrade(id: string, tradeDate: string, quantity: string, unitPrice: string): PortfolioTradeRecord {
  const costTry = new Decimal(quantity).mul(unitPrice).toFixed(2);
  return {
    id,
    side: "buy",
    tradeDate,
    quantity,
    unitPrice,
    feeAmount: "0.00",
    currency: "TRY",
    fxAtTradeDate: "50.00",
    costTry,
    costUsdHistorical: new Decimal(costTry).div("50.00").toFixed(2),
  };
}

function makeBaseState(): StoredAppState {
  const zkTrades = [
    makeTrade("tr-zk-bad", "2026-01-15", "69776.00000000", "18.53299432"),
    makeTrade("tr-zk-ok", "2026-12-04", "20064.00000000", "0.24500000"),
  ];
  const zk: HoldingRecord = {
    id: "h-zk",
    symbol: "ZK",
    name: "ZKsync",
    assetClass: "CRYPTO",
    currency: "TRY",
    quantity: "89840.00000000",
    marketValueTry: "29647.20",
    costTry: "1298073.89",
    trades: zkTrades,
  };
  const mogan: HoldingRecord = {
    id: "h-mogan",
    symbol: "MOGAN",
    name: "Mogan Enerji",
    assetClass: "BIST",
    currency: "TRY",
    quantity: "1000.00000000",
    marketValueTry: "7260.00",
    costTry: "15830.00",
  };
  return {
    ...createDefaultState(),
    vaultVersion: 5,
    holdings: [zk, mogan],
    cashflows: [
      {
        id: "cf-maas",
        flowType: "income",
        category: "maas",
        amount: "85000.00",
        currency: "TRY",
        flowDate: "2026-04-01",
      },
      {
        id: "cf-kira",
        flowType: "fixed_expense",
        category: "kira",
        amount: "25000.00",
        currency: "TRY",
        flowDate: "2026-04-02",
      },
    ],
  };
}

describe("Kasa Silme Kaydi (Tombstone) ve Cihazlar Arasi Senkron", () => {
  it("bir cihazda silinen varlik (ZK) diger cihazla birlesince geri dirilmez", () => {
    const phoneState = makeBaseState();
    const { state: desktopAfterDelete } = deleteHoldingRecord(makeBaseState(), "h-zk");

    expect(desktopAfterDelete.holdings.map((h) => h.id)).toEqual(["h-mogan"]);
    expect(desktopAfterDelete.deletedRecords?.["holding:h-zk"]).toBeDefined();
    expect(desktopAfterDelete.deletedRecords?.["trade:tr-zk-bad"]).toBeDefined();

    // Masaustu -> Telefon (sunucu) yonunde birlestirme
    const mergedFromDesktop = mergeVaultStatesDeterministically(desktopAfterDelete, phoneState, {
      isLocalDirty: true,
    });
    expect(mergedFromDesktop.state.holdings.map((h) => h.id)).toEqual(["h-mogan"]);
    expect(mergedFromDesktop.state.deletedRecords?.["holding:h-zk"]).toBeDefined();

    // Telefon -> Sunucu (guncel) yonunde birlestirme: telefondaki eski ZK de silinir
    const mergedFromPhone = mergeVaultStatesDeterministically(phoneState, mergedFromDesktop.state, {
      isLocalDirty: true,
    });
    expect(mergedFromPhone.state.holdings.map((h) => h.id)).toEqual(["h-mogan"]);
  });

  it("varlik icinden silinen tekil hatali islem (trade) diger cihazdan geri gelmez", () => {
    const phoneState = makeBaseState();
    const { state: desktopAfterTradeDelete } = deleteTradeFromHolding(
      makeBaseState(),
      "h-zk",
      "tr-zk-bad",
    );

    expect(desktopAfterTradeDelete.deletedRecords?.["trade:tr-zk-bad"]).toBeDefined();

    const merged = mergeVaultStatesDeterministically(desktopAfterTradeDelete, phoneState, {
      isLocalDirty: true,
    });
    const zk = merged.state.holdings.find((h) => h.id === "h-zk");
    expect(zk).toBeDefined();
    expect(zk?.trades?.map((t) => t.id)).toEqual(["tr-zk-ok"]);
    expect(zk?.quantity).toBe("20064.00000000");
    expect(zk?.costTry).toBe("4915.68");
  });

  it("silinen gelir/gider kaydi birlestirmede geri gelmez", () => {
    const phoneState = makeBaseState();
    const { state: desktopAfterDelete } = deleteCashflowRecord(makeBaseState(), "cf-kira");

    const merged = mergeVaultStatesDeterministically(desktopAfterDelete, phoneState, {
      isLocalDirty: true,
    });
    expect(merged.state.cashflows.map((c) => c.id)).toEqual(["cf-maas"]);
  });

  it("Geri Al (restoreUndo) yapildiginda tombstone silinir ve kayit senkronda korunur", () => {
    const phoneState = makeBaseState();
    const { state: afterDelete, undo } = deleteHoldingRecord(makeBaseState(), "h-zk");
    expect(undo).not.toBeNull();

    const afterUndo = restoreUndo(afterDelete, undo!);
    expect(afterUndo.deletedRecords?.["holding:h-zk"]).toBeUndefined();
    expect(afterUndo.deletedRecords?.["trade:tr-zk-bad"]).toBeUndefined();

    const merged = mergeVaultStatesDeterministically(afterUndo, phoneState, { isLocalDirty: true });
    expect(merged.state.holdings.map((h) => h.id)).toContain("h-zk");
  });

  it("deletedRecords alani olmayan eski kasalarla geriye donuk uyumludur", () => {
    const legacyLocal = makeBaseState();
    const legacyRemote = makeBaseState();
    delete legacyLocal.deletedRecords;
    delete legacyRemote.deletedRecords;

    const merged = mergeVaultStatesDeterministically(legacyLocal, legacyRemote, {
      isLocalDirty: true,
    });
    expect(merged.state.holdings.map((h) => h.id)).toEqual(["h-zk", "h-mogan"]);
  });
});
