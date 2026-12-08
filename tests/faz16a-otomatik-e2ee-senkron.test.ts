// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { dispatchVaultLockedEvent } from "@/components/privacy/vaultAutoLock";
import {
  AUTO_PULL_THROTTLE_MS,
  AUTO_PUSH_DEBOUNCE_MS,
  autoPullVaultWithDeviceKey,
  autoPushVaultWithDeviceKey,
} from "@/components/privacy/vaultAutoSync";
import {
  clearDeviceVaultKey,
  getDeviceVaultKey,
  isAutoSyncEnabled,
  provisionDeviceVaultKeyFromCredentials,
  setAutoSyncEnabled,
  type DeviceVaultKeyRecord,
} from "@/components/privacy/vaultDeviceKeyStore";
import {
  clearVaultOutbox,
  flushQueuedVaultSync,
  markVaultClean,
  readVaultOutbox,
  readVaultSyncMeta,
  recordVaultConflict,
} from "@/components/privacy/vaultOfflineQueue";
import { useVaultAutoSync, type UseVaultAutoSyncOptions } from "@/components/privacy/useVaultAutoSync";
import {
  VaultCryptoError,
  bytesToBase64,
  decryptVaultRecord,
  decryptWithKey,
  deriveNonExtractableVaultKey,
  encryptVaultRecord,
  encryptWithKey,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  inspectPlaintextLeakage,
  randomBytes,
  type Argon2idParams,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import { deriveVaultDeviceId } from "@/core/finance/anonymousSession";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const TEST_RECOVERY_CODE = "K7M4-P9Q2-R3T8-W6X5";
const TEST_PASSPHRASE = "CokGizliTestParolasi2026!";
const TEST_VAULT_ID = deriveVaultDeviceId(TEST_RECOVERY_CODE);

function makeState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  return {
    version: 1,
    deviceId: TEST_VAULT_ID,
    vaultVersion: 1,
    syncedVaultDeviceId: TEST_VAULT_ID,
    displayCurrency: "TRY",
    usdTryRate: "36.50",
    holdings: [{
      id: "h-1", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST",
      currency: "TRY", quantity: "100", marketValueTry: "32000.00", costTry: "25000.00",
    }],
    cashflows: [],
    recurringTemplates: [],
    dividends: [],
    netWorthSnapshots: [],
    quickEntries: [],
    fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    ...overrides,
  };
}

function envelopeToServerRow(deviceId: string, env: EncryptedEnvelopeV2, vaultVersion: number) {
  return {
    device_id: deviceId, record_type: env.recordType, envelope_version: env.v,
    alg: env.alg, kdf: env.kdf, pq_kem: env.pqKem,
    ciphertext: env.ciphertext, auth_tag: env.authTag, iv: env.iv, salt: env.salt,
    key_version: env.keyVersion, vault_version: vaultVersion,
    kdf_params_json: JSON.stringify(env.kdfParams), pq_kem_meta_json: JSON.stringify(env.pqKemMeta),
  };
}

function AutoSyncHarness(props: UseVaultAutoSyncOptions) {
  useVaultAutoSync(props);
  return null;
}

function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: online });
}

describe("Faz 16A — Otomatik E2EE Senkronizasyon", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    await clearDeviceVaultKey();
    clearVaultOutbox();
    markVaultClean({ syncedAtIso: null, clearConflict: true });
    setAutoSyncEnabled(true);
    setNavigatorOnline(true);
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await clearDeviceVaultKey();
    clearVaultOutbox();
    recordVaultConflict(null);
  });

  it("a) extractable: false anahtar ile sifreleme/cozme + eski v1 zarf ve recovery/v1 uyumlulugu", async () => {
    const fixedSalt = bytesToBase64(randomBytes(16));
    const secret = `kendi-rotan/recovery/v1|${TEST_RECOVERY_CODE.replace(/-/g, "")}|${TEST_PASSPHRASE}`;
    const cryptoKey = await deriveNonExtractableVaultKey(secret, fixedSalt, FAST_KDF);

    expect(cryptoKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", cryptoKey)).rejects.toThrow();

    const state = makeState({ vaultVersion: 3 });
    const env1 = await encryptWithKey(state, cryptoKey, { salt: fixedSalt, kdfParams: FAST_KDF });
    const env2 = await encryptWithKey(state, cryptoKey, { salt: fixedSalt, kdfParams: FAST_KDF });
    expect(env1.salt).toBe(fixedSalt);
    expect(env1.iv).not.toBe(env2.iv);

    const decryptedWithKey = await decryptWithKey<StoredAppState>(env1, cryptoKey, { expectedSalt: fixedSalt });
    expect(decryptedWithKey.holdings[0]?.symbol).toBe("THYAO.IS");

    const decryptedWithSecret = await decryptVaultRecord<StoredAppState>(env1, secret);
    expect(decryptedWithSecret.vaultVersion).toBe(3);

    const legacyEnvelope = await encryptVaultRecord(state, secret, { kdfParams: FAST_KDF });
    await expect(
      decryptWithKey<StoredAppState>(legacyEnvelope, cryptoKey, { expectedSalt: fixedSalt }),
    ).rejects.toMatchObject({ code: "SALT_MISMATCH" } satisfies Partial<VaultCryptoError>);
    const legacyDecrypted = await decryptVaultRecord<StoredAppState>(legacyEnvelope, secret);
    expect(legacyDecrypted.deviceId).toBe(TEST_VAULT_ID);

    const { json } = await exportEncryptedVaultBackup({
      deviceId: TEST_VAULT_ID,
      recoveryCode: TEST_RECOVERY_CODE,
      passphrase: TEST_PASSPHRASE,
      payload: state,
      kdfParams: FAST_KDF,
    });
    const imported = await importEncryptedVaultBackup<StoredAppState>(json, TEST_RECOVERY_CODE, {
      passphrase: TEST_PASSPHRASE,
    });
    expect(imported.schema).toBe("kendi-rotan/recovery/v1");
    expect(imported.payload.holdings).toHaveLength(1);
  });

  it("b) veri degisikliginde 1500ms debounce ile tekil otomatik push (ardisik 3 degisiklik = 1 istek)", async () => {
    vi.useFakeTimers();
    await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_RECOVERY_CODE,
      passphrase: TEST_PASSPHRASE,
      kdfParams: FAST_KDF,
    });

    const postBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({ records: [] }), { status: 200 });
      }
      const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      postBodies.push(parsed);
      expect(inspectPlaintextLeakage(parsed).clean).toBe(true);
      return new Response(JSON.stringify({ stored: true, vaultVersion: 2 }), { status: 201 });
    }) as unknown as typeof fetch;

    const onSynced = vi.fn();
    const root: Root = createRoot(document.createElement("div"));
    const baseProps = {
      hydrated: true,
      isLocked: false,
      onSyncedVersion: onSynced,
      onRemotePulled: vi.fn(),
      debounceMs: AUTO_PUSH_DEBOUNCE_MS,
      fetchImpl: fetchMock,
    };

    await act(async () => {
      root.render(React.createElement(AutoSyncHarness, { ...baseProps, state: makeState({ vaultVersion: 1 }), userMutationSeq: 0 }));
    });

    for (const seq of [1, 2, 3]) {
      await act(async () => {
        root.render(
          React.createElement(AutoSyncHarness, {
            ...baseProps,
            state: makeState({
              vaultVersion: 1,
              fireSettings: { annualExpense: String(400000 + seq * 10000), withdrawalRate: "0.04", expectedRealReturn: "0.05" },
            }),
            userMutationSeq: seq,
          }),
        );
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
    }
    expect(postBodies).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTO_PUSH_DEBOUNCE_MS);
      // tickAsync, yavas CPU'da WebCrypto sozu bitmeden doner.
      await vi.waitFor(() => {
        expect(postBodies).toHaveLength(1);
        expect(onSynced).toHaveBeenCalledWith(2, TEST_VAULT_ID);
      }, { timeout: 15_000 });
    });
    expect(postBodies[0]?.expectedVersion).toBe(1);

    await act(async () => root.unmount());
  }, 30_000);

  it("c) acilista ve visibilitychange aninda serverVersion > localVersion icin otomatik pull", async () => {
    const keyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_RECOVERY_CODE,
      passphrase: TEST_PASSPHRASE,
      kdfParams: FAST_KDF,
    });
    const remoteV3 = makeState({
      vaultVersion: 3,
      fireSettings: { annualExpense: "650000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    });
    const remoteEnv = await encryptWithKey(remoteV3, keyRecord.key, { salt: keyRecord.kdfSalt, kdfParams: FAST_KDF });
    const rowPayload = () =>
      new Response(JSON.stringify({ records: [envelopeToServerRow(TEST_VAULT_ID, remoteEnv, 3)] }), { status: 200 });

    const pullResult = await autoPullVaultWithDeviceKey({
      localVersion: 1,
      isLocalDirty: false,
      keyRecord,
      fetchImpl: (async () => rowPayload()) as unknown as typeof fetch,
    });
    expect(pullResult.status).toBe("pulled");
    if (pullResult.status === "pulled") {
      expect(pullResult.serverVersion).toBe(3);
      expect(pullResult.state.fireSettings.annualExpense).toBe("650000");
    }

    vi.useFakeTimers();
    let getCalls = 0;
    const onPulled = vi.fn();
    const root: Root = createRoot(document.createElement("div"));

    await act(async () => {
      root.render(
        React.createElement(AutoSyncHarness, {
          state: makeState({ vaultVersion: 1 }),
          hydrated: true,
          userMutationSeq: 0,
          isLocked: false,
          onSyncedVersion: vi.fn(),
          onRemotePulled: onPulled,
          pullThrottleMs: AUTO_PULL_THROTTLE_MS,
          fetchImpl: (async () => {
            getCalls += 1;
            return rowPayload();
          }) as unknown as typeof fetch,
        }),
      );
    });
    await act(async () => {
      await vi.waitFor(() => {
        expect(getCalls).toBe(1);
        expect(onPulled).toHaveBeenCalledTimes(1);
      }, { timeout: 15_000 });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(getCalls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTO_PULL_THROTTLE_MS);
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(getCalls).toBe(2);

    await act(async () => root.unmount());
  }, 30_000);

  it("d) 409 Conflict durumunda veri ezilmeden cakisma durumuna gecilir", async () => {
    const keyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_RECOVERY_CODE,
      kdfParams: FAST_KDF,
    });

    const pushResult = await autoPushVaultWithDeviceKey({
      state: makeState({ vaultVersion: 2 }),
      keyRecord,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: "VAULT_VERSION_CONFLICT", currentVersion: 5, expectedVersion: 2 }), { status: 409 })) as unknown as typeof fetch,
    });
    expect(pushResult.status).toBe("conflict");
    expect(readVaultSyncMeta().lastConflict?.currentVersion).toBe(5);

    recordVaultConflict(null);
    const remoteEnv = await encryptWithKey(makeState({ vaultVersion: 6 }), keyRecord.key, {
      salt: keyRecord.kdfSalt,
      kdfParams: FAST_KDF,
    });
    const pullConflict = await autoPullVaultWithDeviceKey({
      localVersion: 2,
      isLocalDirty: true,
      keyRecord,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ records: [envelopeToServerRow(TEST_VAULT_ID, remoteEnv, 6)] }), { status: 200 })) as unknown as typeof fetch,
    });
    expect(pullConflict.status).toBe("conflict");
    expect(readVaultSyncMeta().lastConflict?.currentVersion).toBe(6);
  });

  it("e) cevrimdisi kuyruga yazilir ve online olunca otomatik gonderilir", async () => {
    const keyRecord: DeviceVaultKeyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_RECOVERY_CODE,
      kdfParams: FAST_KDF,
    });

    setNavigatorOnline(false);
    const queued = await autoPushVaultWithDeviceKey({ state: makeState({ vaultVersion: 4 }), keyRecord, isOnline: false });
    expect(queued.status).toBe("queued");
    expect(readVaultOutbox()).toHaveLength(1);

    setNavigatorOnline(true);
    const flushed = await flushQueuedVaultSync({
      isOnline: true,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ stored: true, vaultVersion: 5 }), { status: 201 })) as unknown as typeof fetch,
    });
    expect(flushed.status).toBe("synced");
    if (flushed.status === "synced") expect(flushed.vaultVersion).toBe(5);
    expect(readVaultOutbox()).toHaveLength(0);
  });

  it("f) kilitleme / cihaz sifirlama sonrasi CryptoKey silinir ve localStorage'da parola/ham anahtar bulunmaz", async () => {
    await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_RECOVERY_CODE,
      passphrase: TEST_PASSPHRASE,
      kdfParams: FAST_KDF,
    });
    expect(await getDeviceVaultKey(TEST_VAULT_ID)).not.toBeNull();
    expect(isAutoSyncEnabled()).toBe(true);

    for (let i = 0; i < window.localStorage.length; i += 1) {
      const v = window.localStorage.getItem(window.localStorage.key(i)!) ?? "";
      expect(v).not.toContain(TEST_PASSPHRASE);
      expect(v).not.toContain(TEST_RECOVERY_CODE);
      expect(v).not.toContain(TEST_RECOVERY_CODE.replace(/-/g, ""));
    }

    const root: Root = createRoot(document.createElement("div"));
    await act(async () => {
      root.render(
        React.createElement(AutoSyncHarness, {
          state: makeState({ vaultVersion: 1 }),
          hydrated: true,
          userMutationSeq: 0,
          isLocked: false,
          onSyncedVersion: vi.fn(),
          onRemotePulled: vi.fn(),
          fetchImpl: (async () => new Response(JSON.stringify({ records: [] }), { status: 200 })) as unknown as typeof fetch,
        }),
      );
    });
    await act(async () => {
      dispatchVaultLockedEvent("manual");
      await Promise.resolve();
    });
    expect(await getDeviceVaultKey(TEST_VAULT_ID)).toBeNull();
    await act(async () => root.unmount());

    await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_RECOVERY_CODE,
      kdfParams: FAST_KDF,
    });
    expect(await getDeviceVaultKey(TEST_VAULT_ID)).not.toBeNull();
    setAutoSyncEnabled(false);
    await clearDeviceVaultKey();
    expect(await getDeviceVaultKey(TEST_VAULT_ID)).toBeNull();
  });
});
