// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import { BulkAssetEntryForm } from "@/components/entry/BulkAssetEntryForm";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  useVaultAutoSync,
  type UseVaultAutoSyncOptions,
} from "@/components/privacy/useVaultAutoSync";
import {
  clearDeviceVaultKey,
  provisionDeviceVaultKeyFromCredentials,
  setAutoSyncEnabled,
} from "@/components/privacy/vaultDeviceKeyStore";
import {
  clearVaultOutbox,
  markVaultClean,
  readVaultSyncMeta,
  recordVaultConflict,
} from "@/components/privacy/vaultOfflineQueue";
import { encryptWithKey, type Argon2idParams, type EncryptedEnvelopeV2 } from "@/core/crypto";
import { DEFAULT_PORTFOLIO_ID, DEFAULT_PORTFOLIO_NAME } from "@/core/finance";
import { deriveVaultDeviceId } from "@/core/finance/anonymousSession";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const RECOVERY_CODE = "K7M4-P9Q2-R3T8-W6X5";
const PASSPHRASE = "SenkronYarisiTest2026!";
const VAULT_ID = deriveVaultDeviceId(RECOVERY_CODE);

function envelopeToServerRow(deviceId: string, env: EncryptedEnvelopeV2, vaultVersion: number) {
  return {
    device_id: deviceId,
    record_type: env.recordType,
    envelope_version: env.v,
    alg: env.alg,
    kdf: env.kdf,
    pq_kem: env.pqKem,
    ciphertext: env.ciphertext,
    auth_tag: env.authTag,
    iv: env.iv,
    salt: env.salt,
    key_version: env.keyVersion,
    vault_version: vaultVersion,
    kdf_params_json: JSON.stringify(env.kdfParams),
    pq_kem_meta_json: JSON.stringify(env.pqKemMeta),
  };
}

function makeState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: VAULT_ID,
    vaultVersion: 1,
    syncedVaultDeviceId: VAULT_ID,
    isDemoData: false,
    usdTryRate: "40.00",
    holdings: [
      {
        id: "h-base",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100.00000000",
        marketValueTry: "30000.00",
        costTry: "25000.00",
        tradeDate: "2026-10-01",
      },
    ],
    cashflows: [],
    netWorthSnapshots: [],
    quickEntries: [],
    ...overrides,
  };
}

function AutoSyncHarness(props: UseVaultAutoSyncOptions) {
  useVaultAutoSync(props);
  return null;
}

function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Kayıt Kalıcılığı, Atomik Store Mutasyonları ve Senkron Yarışı Koruması", () => {
  const roots: Root[] = [];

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
    while (roots.length > 0) {
      const root = roots.pop()!;
      await act(async () => {
        root.unmount();
      });
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await clearDeviceVaultKey();
    clearVaultOutbox();
    recordVaultConflict(null);
    document.body.innerHTML = "";
  });

  it("autoPull arka planda devam ederken kullanıcı yeni varlık eklerse yerel kayıt ezilmez, kayıpsız birleştirilir", async () => {
    const keyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: VAULT_ID,
      recoveryCode: RECOVERY_CODE,
      passphrase: PASSPHRASE,
      kdfParams: FAST_KDF,
    });

    const remoteState = makeState({
      vaultVersion: 2,
      holdings: [
        ...makeState().holdings,
        {
          id: "h-remote-asels",
          symbol: "ASELS.IS",
          name: "Aselsan",
          assetClass: "BIST",
          currency: "TRY",
          quantity: "50.00000000",
          marketValueTry: "5000.00",
          costTry: "4500.00",
          tradeDate: "2026-10-05",
        },
      ],
    });
    const remoteEnv = await encryptWithKey(remoteState, keyRecord.key, {
      salt: keyRecord.kdfSalt,
      kdfParams: FAST_KDF,
    });

    let resolveGet!: (res: Response) => void;
    let getStarted!: () => void;
    const getStartedPromise = new Promise<void>((resolve) => {
      getStarted = resolve;
    });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        getStarted();
        return new Promise<Response>((resolve) => {
          resolveGet = resolve;
        });
      }
      return new Response(JSON.stringify({ stored: true, vaultVersion: 3 }), { status: 201 });
    }) as unknown as typeof fetch;

    let currentState = makeState({ vaultVersion: 1 });
    const onPulled = vi.fn((next: StoredAppState) => {
      currentState = next;
    });
    const onMerged = vi.fn((remote: StoredAppState, isLocalDirty = true) => {
      currentState = mergeVaultStatesDeterministically(currentState, remote, { isLocalDirty }).state;
    });

    const root = createRoot(document.createElement("div"));
    roots.push(root);

    await act(async () => {
      root.render(
        React.createElement(AutoSyncHarness, {
          state: currentState,
          hydrated: true,
          userMutationSeq: 0,
          isLocked: false,
          onSyncedVersion: vi.fn(),
          onRemotePulled: onPulled,
          onRemoteMerged: onMerged,
          debounceMs: 5000,
          fetchImpl: fetchMock,
        }),
      );
    });

    await getStartedPromise;

    // Ağ isteği havadayken kullanıcı yeni BTC varlığı ekler (userMutationSeq: 0 -> 1)
    currentState = {
      ...currentState,
      holdings: [
        ...currentState.holdings,
        {
          id: "h-local-btc",
          symbol: "BTC",
          name: "Bitcoin",
          assetClass: "CRYPTO",
          currency: "USD",
          quantity: "0.25000000",
          marketValueTry: "900000.00",
          costTry: "850000.00",
          tradeDate: "2026-11-12",
        },
      ],
    };

    await act(async () => {
      root.render(
        React.createElement(AutoSyncHarness, {
          state: currentState,
          hydrated: true,
          userMutationSeq: 1,
          isLocked: false,
          onSyncedVersion: vi.fn(),
          onRemotePulled: onPulled,
          onRemoteMerged: onMerged,
          debounceMs: 5000,
          fetchImpl: fetchMock,
        }),
      );
    });

    // Havadaki GET yanıtı şimdi gelir (içinde BTC yok!)
    await act(async () => {
      resolveGet(
        new Response(JSON.stringify({ records: [envelopeToServerRow(VAULT_ID, remoteEnv, 2)] }), {
          status: 200,
        }),
      );
      await vi.waitFor(() => {
        expect(onMerged).toHaveBeenCalledTimes(1);
      }, { timeout: 10_000 });
    });

    // Körlemesine ezme (onRemotePulled) ASLA çağrılmamalı; BTC ve ASELS birlikte korunmalı
    expect(onPulled).not.toHaveBeenCalled();
    expect(currentState.holdings.map((h) => h.id).sort()).toEqual([
      "h-base",
      "h-local-btc",
      "h-remote-asels",
    ]);
    expect(readVaultSyncMeta().dirty).toBe(true);
  }, 20_000);

  it("art arda / aynı tick'te çağrılan recordTrade ve updateHolding eski state kapanımı yüzünden birbirini silmez ve hatalar senkron fırlatılır", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeState({ holdings: [] })));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ prices: [], usdTry: "40.00" }), { status: 200 })),
    );

    let storeRef!: ReturnType<typeof usePortfolioStore>;
    function StoreProbe() {
      storeRef = usePortfolioStore();
      return null;
    }

    const root = createRoot(document.createElement("div"));
    roots.push(root);
    await act(async () => {
      root.render(React.createElement(StoreProbe));
    });
    expect(storeRef.hydrated).toBe(true);

    // Aynı tick içinde art arda 2 farklı varlık + 1 tarih güncellemesi (re-render beklenmeden!)
    await act(async () => {
      const arb = storeRef.recordTrade({
        symbol: "ARB",
        name: "Arbitrum",
        assetClass: "CRYPTO",
        currency: "TRY",
        side: "buy",
        tradeDate: "2026-10-10",
        quantity: "500",
        unitPrice: "20",
        fxAtTradeDate: "38.00",
      });
      storeRef.recordTrade({
        symbol: "ETH",
        name: "Ethereum",
        assetClass: "CRYPTO",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-10-15",
        quantity: "1",
        unitPrice: "3000",
        fxAtTradeDate: "40.00",
      });
      storeRef.updateHolding(arb.id, {
        tradeDate: "2026-11-15",
        fxAtTradeDate: "40.00",
      });
    });

    expect(storeRef.state.holdings).toHaveLength(2);
    const savedArb = storeRef.state.holdings.find((h) => h.symbol === "ARB")!;
    const savedEth = storeRef.state.holdings.find((h) => h.symbol === "ETH")!;
    expect(savedArb).toBeDefined();
    expect(savedEth).toBeDefined();
    expect(savedArb.tradeDate).toBe("2026-11-15");
    expect(savedArb.trades?.[0]?.tradeDate).toBe("2026-11-15");
    expect(savedEth.costTry).toBe("120000.00");

    // Geçersiz güncelleme senkron hata fırlatmalı (UI try/catch yakalayabilmeli)
    expect(() =>
      storeRef.updateHolding(savedArb.id, { quantity: "-5" }),
    ).toThrow(/sıfırdan büyük/i);
    expect(() =>
      storeRef.updateTrade(savedArb.id, savedArb.trades![0]!.id, { tradeDate: "2026-99-99" }),
    ).toThrow();
    expect(storeRef.state.holdings).toHaveLength(2);

    // Aynı tick'te sil + geri al (undoLastDelete) atomik çalışmalı
    await act(async () => {
      storeRef.deleteHolding(savedEth.id);
      storeRef.undoLastDelete();
    });
    expect(storeRef.state.holdings.map((h) => h.symbol).sort()).toEqual(["ARB", "ETH"]);
  });

  it("BulkAssetEntryForm: onCommitAssets hata fırlatırsa yakalar, formu temizlemez ve 'kaydedildi' mesajı basmaz", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(BulkAssetEntryForm, {
            portfolios: [{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME }],
            selectedPortfolioId: DEFAULT_PORTFOLIO_ID,
            onSelectPortfolio: () => undefined,
            onCommitAssets: () => {
              throw new Error("Kayıt doğrulanamadı: test hatası");
            },
          }),
        ),
      );
    });

    const symbolInput = host.querySelector<HTMLInputElement>('[data-testid="bulk-input-symbol"]')!;
    const qtyInput = host.querySelector<HTMLInputElement>('[data-testid="bulk-input-quantity"]')!;
    const saveBtn = host.querySelector<HTMLButtonElement>('[data-testid="bulk-single-save"]')!;

    await act(async () => {
      setInputValue(symbolInput, "THYAO");
      setInputValue(qtyInput, "100");
    });
    await act(async () => {
      saveBtn.click();
    });

    expect(host.querySelector('[data-testid="bulk-form-error"]')?.textContent).toContain(
      "Kayıt doğrulanamadı: test hatası",
    );
    expect(host.querySelector('[data-testid="bulk-entry-status"]')).toBeNull();
    expect(symbolInput.value).toBe("THYAO");
    expect(qtyInput.value).toBe("100");
  });
});
