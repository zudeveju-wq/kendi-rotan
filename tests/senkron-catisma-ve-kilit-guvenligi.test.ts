// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  deleteCashflowRecord,
  deleteHoldingRecord,
  restoreUndo,
} from "@/components/dashboard/recordCrud";
import { applyPortfolioTrade, deleteTradeFromHolding } from "@/components/dashboard/recordTrade";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import { useVaultAutoSync, type UseVaultAutoSyncOptions } from "@/components/privacy/useVaultAutoSync";
import { dispatchVaultLockedEvent } from "@/components/privacy/vaultAutoLock";
import { AUTO_PUSH_DEBOUNCE_MS } from "@/components/privacy/vaultAutoSync";
import {
  clearDeviceVaultKey,
  getDeviceVaultKey,
  provisionDeviceVaultKeyFromCredentials,
  setAutoSyncEnabled,
} from "@/components/privacy/vaultDeviceKeyStore";
import {
  clearVaultOutbox,
  markVaultClean,
  markVaultDirty,
  recordVaultConflict,
} from "@/components/privacy/vaultOfflineQueue";
import type { Argon2idParams } from "@/core/crypto";
import { DEFAULT_PORTFOLIO_ID, replayHoldingTrades } from "@/core/finance";
import { deriveVaultDeviceId } from "@/core/finance/anonymousSession";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const TEST_CODE = "K7M4-P9Q2-R3T8-W6X5";
const TEST_PASS = "SavunmaKilitTesti2026!";
const TEST_VAULT_ID = deriveVaultDeviceId(TEST_CODE);

function makeBaseState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: TEST_VAULT_ID,
    syncedVaultDeviceId: TEST_VAULT_ID,
    vaultVersion: 2,
    isDemoData: false,
    usdTryRate: "36.00",
    holdings: [],
    cashflows: [],
    quickEntries: [],
    netWorthSnapshots: [],
    deletedRecords: {},
    ...overrides,
  };
}

describe("Senkron Çatışma Çözümü — Tarihi Geriye Çekme ve updatedAt Önceliği", () => {
  it("Kasım tarihli varlık işlemi ve nakit akışı Ekim'e geri çekildiğinde daha yeni updatedAt her iki yönde de galip gelir", () => {
    const oldUpdatedAt = "2026-11-21T10:00:00.000Z";
    const newerUpdatedAt = "2026-12-08T14:30:00.000Z";

    const novReplay = replayHoldingTrades("h-thyao", [
      { id: "tr-1", side: "buy", tradeDate: "2026-11-20", quantity: "100", unitPrice: "300", currency: "TRY", fxAtTradeDate: "36.00", updatedAt: oldUpdatedAt },
    ]);
    const octReplay = replayHoldingTrades("h-thyao", [
      { id: "tr-1", side: "buy", tradeDate: "2026-10-10", quantity: "100", unitPrice: "280", currency: "TRY", fxAtTradeDate: "35.00", updatedAt: newerUpdatedAt },
    ]);

    const deviceOld = makeBaseState({
      portfolios: [
        { id: DEFAULT_PORTFOLIO_ID, name: "Eski Ad", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: oldUpdatedAt },
      ],
      holdings: [{
        id: "h-thyao", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY",
        quantity: novReplay.openQuantity, marketValueTry: "31000.00", costTry: novReplay.openCostTry,
        tradeDate: novReplay.lastTradeDate, unitPrice: novReplay.lastUnitPrice, fxAtTradeDate: novReplay.lastFxAtTradeDate,
        costUsdHistorical: novReplay.openCostUsdHistorical, averageCostTry: novReplay.averageCostTry,
        averageCostUsdHistorical: novReplay.averageCostUsdHistorical, trades: novReplay.trades,
        portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: oldUpdatedAt,
      }],
      cashflows: [
        { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "80000.00", currency: "TRY", flowDate: "2026-11-20", isRecurring: true, note: "Kasım", updatedAt: oldUpdatedAt },
      ],
      quickEntries: [{
        id: "qe-1", holdingId: "h-qe", kind: "CASH_ADD", amount: "5000.00", tradeDate: "2026-11-20",
        quantity: "1.00000000", unitPrice: "5000.00000000", fxAtTradeDate: "36.000000",
        costTry: "5000.00", costUsdHistorical: "138.8889", updatedAt: oldUpdatedAt,
      }],
    });

    const deviceEdited = makeBaseState({
      portfolios: [
        { id: DEFAULT_PORTFOLIO_ID, name: "Güncel Ana Portföy", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: newerUpdatedAt },
      ],
      holdings: [{
        id: "h-thyao", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY",
        quantity: octReplay.openQuantity, marketValueTry: "31000.00", costTry: octReplay.openCostTry,
        tradeDate: octReplay.lastTradeDate, unitPrice: octReplay.lastUnitPrice, fxAtTradeDate: octReplay.lastFxAtTradeDate,
        costUsdHistorical: octReplay.openCostUsdHistorical, averageCostTry: octReplay.averageCostTry,
        averageCostUsdHistorical: octReplay.averageCostUsdHistorical, trades: octReplay.trades,
        portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: newerUpdatedAt,
      }],
      cashflows: [
        { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "80000.00", currency: "TRY", flowDate: "2026-10-10", isRecurring: true, note: "Ekim düzeltmesi", updatedAt: newerUpdatedAt },
      ],
      quickEntries: [{
        id: "qe-1", holdingId: "h-qe", kind: "CASH_ADD", amount: "5000.00", tradeDate: "2026-10-10",
        quantity: "1.00000000", unitPrice: "5000.00000000", fxAtTradeDate: "35.000000",
        costTry: "5000.00", costUsdHistorical: "142.8571", updatedAt: newerUpdatedAt,
      }],
    });

    for (const merged of [
      mergeVaultStatesDeterministically(deviceEdited, deviceOld, { isLocalDirty: true }).state,
      mergeVaultStatesDeterministically(deviceOld, deviceEdited, { isLocalDirty: true }).state,
    ]) {
      const h = merged.holdings.find((item) => item.id === "h-thyao")!;
      expect(h.tradeDate).toBe("2026-10-10");
      expect(h.trades?.[0]?.tradeDate).toBe("2026-10-10");
      expect(h.costTry).toBe("28000.00");

      const cf = merged.cashflows.find((item) => item.id === "cf-1")!;
      expect(cf.flowDate).toBe("2026-10-10");
      expect(cf.note).toBe("Ekim düzeltmesi");

      const qe = merged.quickEntries?.find((item) => item.id === "qe-1");
      expect(qe?.tradeDate).toBe("2026-10-10");

      const pf = merged.portfolios?.find((item) => item.id === DEFAULT_PORTFOLIO_ID);
      expect(pf?.name).toBe("Güncel Ana Portföy");
    }
  });

  it("karışık TRY+USD işlemler, tombstone silme, Geri Al ve eski (updatedAt/deletedRecords yok) kasalarla uyumlu birleşir", () => {
    const deviceA = applyPortfolioTrade(
      makeBaseState(),
      { symbol: "BTC", name: "Bitcoin", assetClass: "CRYPTO", currency: "TRY", side: "buy", tradeDate: "2026-05-01", quantity: "0.02", unitPrice: "3400000", fxAtTradeDate: "35.50" },
      { tradeId: "tr-btc-try", holdingId: "h-btc" },
    ).state;
    const deviceB = applyPortfolioTrade(
      makeBaseState(),
      { symbol: "BTC", name: "Bitcoin", assetClass: "CRYPTO", currency: "USD", side: "buy", tradeDate: "2026-05-10", quantity: "0.03", unitPrice: "96000", fxAtTradeDate: "36.00" },
      { tradeId: "tr-btc-usd", holdingId: "h-btc" },
    ).state;

    const mixedMerged = mergeVaultStatesDeterministically(deviceA, deviceB, { isLocalDirty: true }).state;
    const mergedBtc = mixedMerged.holdings.find((h) => h.id === "h-btc")!;
    expect(mergedBtc.trades).toHaveLength(2);
    expect(mergedBtc.trades?.map((t) => t.currency)).toEqual(["TRY", "USD"]);
    expect(mergedBtc.quantity).toBe("0.05000000");

    // Silinen varlık, işlem ve nakit akışı birleşmede dirilmemeli
    const withCf: StoredAppState = {
      ...mixedMerged,
      cashflows: [{ id: "cf-gone", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "20000.00", currency: "TRY", flowDate: "2026-05-05" }],
    };
    const tradeDeleted = deleteTradeFromHolding(withCf, "h-btc", "tr-btc-usd").state;
    const cfDelRes = deleteCashflowRecord(tradeDeleted, "cf-gone");
    const holdDelRes = deleteHoldingRecord(cfDelRes.state, "h-btc");

    const afterDeleteMerge = mergeVaultStatesDeterministically(holdDelRes.state, withCf, { isLocalDirty: true }).state;
    expect(afterDeleteMerge.holdings.find((h) => h.id === "h-btc")).toBeUndefined();
    expect(afterDeleteMerge.cashflows.find((c) => c.id === "cf-gone")).toBeUndefined();

    // Geri Al sonrası tombstone kalktığı için kayıt tekrar senkronlanır
    const undoneHolding = restoreUndo(holdDelRes.state, holdDelRes.undo!);
    const undoneBoth = restoreUndo(undoneHolding, cfDelRes.undo!);
    const afterUndoMerge = mergeVaultStatesDeterministically(undoneBoth, deviceA, { isLocalDirty: true }).state;
    expect(afterUndoMerge.holdings.find((h) => h.id === "h-btc")).toBeDefined();
    expect(afterUndoMerge.cashflows.find((c) => c.id === "cf-gone")).toBeDefined();

    // Eski format kasa (updatedAt ve deletedRecords yok) geriye dönük uyumlu
    const legacyLocal = makeBaseState({
      deletedRecords: undefined,
      cashflows: [{ id: "cf-leg", flowType: "INCOME", category: "SALARY", amount: "50000.00", currency: "TRY", flowDate: "2026-04-01" }],
    });
    const legacyRemote = makeBaseState({
      deletedRecords: undefined,
      cashflows: [{ id: "cf-leg", flowType: "INCOME", category: "SALARY", amount: "55000.00", currency: "TRY", flowDate: "2026-05-01" }],
    });
    const legacyMerged = mergeVaultStatesDeterministically(legacyLocal, legacyRemote, { isLocalDirty: true }).state;
    expect(legacyMerged.cashflows.find((c) => c.id === "cf-leg")?.amount).toBe("55000.00");
  });
});

describe("Gizlilik Kilidi ve Otomatik Senkron Anahtar Sürekliliği", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    await clearDeviceVaultKey();
    clearVaultOutbox();
    markVaultClean({ syncedAtIso: null, clearConflict: true });
    setAutoSyncEnabled(true);
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await clearDeviceVaultKey();
    clearVaultOutbox();
    recordVaultConflict(null);
  });

  it("VAULT_LOCKED_EVENT / isLocked: true push'u duraklatır ama cihaz anahtarını silmez; kilit açılınca parola istemeden devam eder", async () => {
    vi.useFakeTimers();
    await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_CODE,
      passphrase: TEST_PASS,
      kdfParams: FAST_KDF,
    });

    let postCount = 0;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({ records: [] }), { status: 200 });
      }
      postCount += 1;
      return new Response(JSON.stringify({ stored: true, vaultVersion: 3 }), { status: 201 });
    }) as unknown as typeof fetch;

    let latestHookState = { hasDeviceKey: false, passphraseRequiredNotice: null as string | null };
    function Harness(props: UseVaultAutoSyncOptions) {
      const res = useVaultAutoSync(props);
      latestHookState = {
        hasDeviceKey: res.hasDeviceKey,
        passphraseRequiredNotice: res.passphraseRequiredNotice,
      };
      return null;
    }

    const onSynced = vi.fn();
    const state = makeBaseState({ vaultVersion: 2 });
    const root: Root = createRoot(document.createElement("div"));
    const commonProps = {
      state,
      hydrated: true,
      onSyncedVersion: onSynced,
      onRemotePulled: vi.fn(),
      debounceMs: AUTO_PUSH_DEBOUNCE_MS,
      fetchImpl: fetchMock,
    };

    await act(async () => {
      root.render(React.createElement(Harness, { ...commonProps, userMutationSeq: 0, isLocked: false }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Mutasyon gerçekleşir ve dirty işaretlenir
    markVaultDirty();
    await act(async () => {
      root.render(React.createElement(Harness, { ...commonProps, userMutationSeq: 1, isLocked: false }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    // Debounce dolmadan gizlilik kilidi açılır
    await act(async () => {
      dispatchVaultLockedEvent("manual");
      root.render(React.createElement(Harness, { ...commonProps, userMutationSeq: 1, isLocked: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTO_PUSH_DEBOUNCE_MS * 2);
    });

    // Kilitliyken push atılmamalı AMA IndexedDB cihaz anahtarı korunmalı
    expect(postCount).toBe(0);
    expect(await getDeviceVaultKey(TEST_VAULT_ID)).not.toBeNull();

    // Kullanıcı "Göster" ile kilidi kaldırınca anahtar yeniden yüklenip parola sormadan push tamamlanır
    await act(async () => {
      root.render(React.createElement(Harness, { ...commonProps, userMutationSeq: 1, isLocked: false }));
    });
    await act(async () => {
      await vi.waitFor(() => {
        expect(latestHookState.hasDeviceKey).toBe(true);
      }, { timeout: 5_000 });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTO_PUSH_DEBOUNCE_MS + 200);
      await vi.waitFor(() => {
        expect(postCount).toBe(1);
        expect(onSynced).toHaveBeenCalledWith(3, TEST_VAULT_ID);
      }, { timeout: 15_000 });
    });

    expect(latestHookState.hasDeviceKey).toBe(true);
    expect(latestHookState.passphraseRequiredNotice).toBeNull();

    // Yalnızca açık temizleme aksiyonunda anahtar silinir
    await clearDeviceVaultKey();
    expect(await getDeviceVaultKey(TEST_VAULT_ID)).toBeNull();

    await act(async () => root.unmount());
  }, 30_000);
});
