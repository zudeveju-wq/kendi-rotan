// @vitest-environment happy-dom
import Decimal from "decimal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import { autoPullVaultWithDeviceKey, autoPushVaultWithDeviceKey } from "@/components/privacy/vaultAutoSync";
import { encryptAndSyncVault } from "@/components/privacy/vaultClient";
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
import {
  decryptVaultRecord,
  decryptWithKey,
  encryptWithKey,
  exportEncryptedVaultBackup,
  inspectPlaintextLeakage,
  type Argon2idParams,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import {
  createBesContract,
  createNetWorthSnapshot,
  deriveVaultDeviceId,
  type BesPendingContribution,
  type PortfolioTradeRecord,
} from "@/core/finance";

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const RECOVERY_CODE = "K7M4-P9Q2-R3T8-W6X5";
const PASSPHRASE = "OtomatikBirlesmeTest2026!";
const VAULT_ID = deriveVaultDeviceId(RECOVERY_CODE);
const KDF_SECRET = `kendi-rotan/recovery/v1|${RECOVERY_CODE.replace(/-/g, "")}|${PASSPHRASE}`;

function envelopeToRow(deviceId: string, env: EncryptedEnvelopeV2, vaultVersion: number) {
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
    fxAtTradeDate: "36.50",
    costTry,
    costUsdHistorical: new Decimal(costTry).div("36.50").toFixed(2),
    realizedPnlTry: "0.00",
    realizedPnlUsd: "0.00",
  };
}

function makePending(
  id: string,
  idempotencyKey: string,
  status: BesPendingContribution["status"],
  settledDate: string | null = null,
): BesPendingContribution {
  return {
    id,
    contractId: "bes-remote",
    kind: "RECURRING",
    monthKey: "2026-12",
    idempotencyKey,
    amountTry: "5000.00",
    paymentDate: "2026-12-01",
    expectedSettlementDate: "2026-12-03",
    paymentMethod: "BANK_ACCOUNT",
    settlementDays: 2,
    status,
    settledDate,
  };
}

function makeBaseState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  return {
    version: 1,
    deviceId: VAULT_ID,
    vaultVersion: 3,
    syncedVaultDeviceId: VAULT_ID,
    displayCurrency: "TRY",
    usdTryRate: "36.50",
    holdings: [],
    cashflows: [],
    recurringTemplates: [],
    dividends: [],
    besContracts: [],
    besPendingContributions: [],
    netWorthSnapshots: [],
    quickEntries: [],
    fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    ...overrides,
  };
}

function buildConcurrentPair(): { localState: StoredAppState; remoteState: StoredAppState } {
  const remoteContract = createBesContract({
    id: "bes-remote",
    provider: "Anadolu Hayat",
    label: "Ana BES",
    startDate: "2024-01-15",
    funds: [{ symbol: "AH2", weightPercent: "100" }],
    recurringPlan: { enabled: true, paused: false, amountTry: "5000", dayOfMonth: 1, paymentMethod: "BANK_ACCOUNT" },
  });
  const localContract = createBesContract({
    id: "bes-local",
    provider: "Agesa",
    label: "Ek BES",
    startDate: "2025-05-10",
    funds: [{ symbol: "AEH", weightPercent: "100" }],
    recurringPlan: { enabled: false, paused: false, amountTry: "0", dayOfMonth: 15, paymentMethod: "BANK_ACCOUNT" },
  });

  const remoteState = makeBaseState({
    vaultVersion: 4,
    holdings: [
      {
        id: "h-shared", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY",
        quantity: "10", marketValueTry: "3200.00", costTry: "3000.00", priceAsOf: "2026-12-04T10:00:00.000Z",
        trades: [makeTrade("tr-remote", "2026-12-02", "10", "300")],
      },
      {
        id: "h-remote", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
        quantity: "50", marketValueTry: "4500.00", costTry: "4000.00",
      },
    ],
    cashflows: [
      { id: "cf-remote", flowType: "INCOME", category: "SALARY", amount: "90000", currency: "TRY", flowDate: "2026-12-01" },
    ],
    besContracts: [remoteContract],
    besPendingContributions: [makePending("bpc-shared", "bes-remote:2026-12", "SETTLED", "2026-12-03")],
    netWorthSnapshots: [createNetWorthSnapshot("2026-11", "1100000.00", "TRY")],
    quickEntries: [
      {
        id: "qe-remote", holdingId: "h-remote", kind: "ASSET_BUY", amount: "4000.00", tradeDate: "2026-12-02",
        quantity: "50", unitPrice: "80", fxAtTradeDate: "36.50", costTry: "4000.00", costUsdHistorical: "109.59",
      },
    ],
  });

  const localState = makeBaseState({
    vaultVersion: 3,
    holdings: [
      {
        id: "h-shared", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY",
        quantity: "5", marketValueTry: "1650.00", costTry: "1600.00", priceAsOf: "2026-12-05T10:00:00.000Z",
        trades: [makeTrade("tr-local", "2026-12-04", "5", "320")],
      },
      {
        id: "h-local", symbol: "VOO", name: "Vanguard S&P 500", assetClass: "US_EQUITY", currency: "USD",
        quantity: "2", marketValueTry: "40000.00", costTry: "38000.00",
      },
    ],
    cashflows: [
      { id: "cf-local", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "4500", currency: "TRY", flowDate: "2026-12-05" },
    ],
    besContracts: [localContract],
    besPendingContributions: [
      makePending("bpc-shared", "bes-remote:2026-12", "PENDING", null),
      makePending("bpc-local", "bes-local:2026-12", "PENDING", null),
    ],
    netWorthSnapshots: [createNetWorthSnapshot("2026-12", "1250000.00", "TRY")],
    quickEntries: [
      {
        id: "qe-local", holdingId: "h-local", kind: "CASH_ADD", amount: "38000.00", tradeDate: "2026-12-05",
        quantity: "2", unitPrice: "19000", fxAtTradeDate: "36.50", costTry: "38000.00", costUsdHistorical: "1041.10",
      },
    ],
  });

  return { localState, remoteState };
}

describe("Kasa Otomatik Senkronizasyon ve Deterministik Birleştirme", () => {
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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await clearDeviceVaultKey();
    clearVaultOutbox();
    recordVaultConflict(null);
  });

  it("Adım 1: 409 Conflict ve yerelde kişisel veri yokken uzaktaki güncel kasa otomatik çekilip uygulanır", async () => {
    const keyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: VAULT_ID, recoveryCode: RECOVERY_CODE, passphrase: PASSPHRASE, kdfParams: FAST_KDF,
    });
    const { remoteState } = buildConcurrentPair();
    const remoteEnv = await encryptWithKey(remoteState, keyRecord.key, { salt: keyRecord.kdfSalt, kdfParams: FAST_KDF });
    const demoLocal = { ...createDefaultState(), deviceId: VAULT_ID, vaultVersion: 0 };
    let postCalls = 0;
    let getCalls = 0;

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "POST") {
        postCalls += 1;
        return new Response(JSON.stringify({ error: "VAULT_VERSION_CONFLICT", currentVersion: 4, expectedVersion: 0 }), { status: 409 });
      }
      getCalls += 1;
      return new Response(JSON.stringify({ records: [envelopeToRow(VAULT_ID, remoteEnv, 4)] }), { status: 200 });
    }) as unknown as typeof fetch;

    const result = await autoPushVaultWithDeviceKey({ state: demoLocal, keyRecord, fetchImpl: fetchMock });

    expect(postCalls).toBe(1);
    expect(getCalls).toBe(1);
    expect(result.status).toBe("synced");
    if (result.status === "synced") {
      expect(result.resolution).toBe("auto_pulled");
      expect(result.vaultVersion).toBe(4);
      expect(result.mergedState?.holdings.map((h) => h.id)).toEqual(["h-shared", "h-remote"]);
      expect(result.mergedState?.besContracts).toHaveLength(1);
    }
    expect(readVaultSyncMeta().lastConflict).toBeNull();
  });

  it("Adım 2: İki cihazda eşzamanlı değişiklik varken 409 Conflict otomatik birleştirilir, kayıt kaybı olmaz ve E2EE uyumu korunur", async () => {
    const keyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: VAULT_ID, recoveryCode: RECOVERY_CODE, passphrase: PASSPHRASE, kdfParams: FAST_KDF,
    });
    const { localState, remoteState } = buildConcurrentPair();
    let serverVersion = 4;
    let serverEnvelope = await encryptWithKey(remoteState, keyRecord.key, { salt: keyRecord.kdfSalt, kdfParams: FAST_KDF });
    const postedExpectedVersions: number[] = [];

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({ records: [envelopeToRow(VAULT_ID, serverEnvelope, serverVersion)] }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as { expectedVersion: number; envelope: EncryptedEnvelopeV2 };
      expect(inspectPlaintextLeakage(body).clean).toBe(true);
      postedExpectedVersions.push(body.expectedVersion);
      if (body.expectedVersion !== serverVersion) {
        return new Response(
          JSON.stringify({ error: "VAULT_VERSION_CONFLICT", currentVersion: serverVersion, expectedVersion: body.expectedVersion }),
          { status: 409 },
        );
      }
      serverVersion += 1;
      serverEnvelope = body.envelope;
      return new Response(JSON.stringify({ stored: true, vaultVersion: serverVersion }), { status: 201 });
    }) as unknown as typeof fetch;

    const result = await autoPushVaultWithDeviceKey({ state: localState, keyRecord, fetchImpl: fetchMock });

    expect(result.status).toBe("synced");
    expect(postedExpectedVersions).toEqual([3, 4]);
    expect(readVaultSyncMeta().lastConflict).toBeNull();

    if (result.status === "synced") {
      expect(result.resolution).toBe("auto_merged");
      expect(result.vaultVersion).toBe(5);
      const merged = result.mergedState!;

      expect(merged.holdings.map((h) => h.id).sort()).toEqual(["h-local", "h-remote", "h-shared"]);
      const shared = merged.holdings.find((h) => h.id === "h-shared")!;
      expect(shared.trades?.map((t) => t.id).sort()).toEqual(["tr-local", "tr-remote"]);
      expect(new Decimal(shared.quantity).eq("15")).toBe(true);
      expect(new Decimal(shared.costTry).eq("4600")).toBe(true);

      expect(merged.cashflows.map((c) => c.id).sort()).toEqual(["cf-local", "cf-remote"]);
      expect(merged.besContracts?.map((c) => c.id).sort()).toEqual(["bes-local", "bes-remote"]);
      expect(merged.besPendingContributions?.map((p) => p.id).sort()).toEqual(["bpc-local", "bpc-shared"]);
      expect(merged.besPendingContributions?.find((p) => p.id === "bpc-shared")?.status).toBe("SETTLED");
      expect(merged.netWorthSnapshots.map((s) => s.month).sort()).toEqual(["2026-11", "2026-12"]);
      expect(merged.quickEntries?.map((q) => q.id).sort()).toEqual(["qe-local", "qe-remote"]);

      const viaKey = await decryptWithKey<StoredAppState>(serverEnvelope, keyRecord.key, { expectedSalt: keyRecord.kdfSalt });
      const viaSecret = await decryptVaultRecord<StoredAppState>(serverEnvelope, KDF_SECRET);
      expect(viaKey.holdings).toHaveLength(3);
      expect(viaSecret.besContracts).toHaveLength(2);
      expect(viaSecret.netWorthSnapshots).toHaveLength(2);
    }
  });

  it("Kirli yerelde autoPullVaultWithDeviceKey uzaktaki yeni sürümü çekip birleştirerek sunucuya senkronize eder", async () => {
    const keyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: VAULT_ID, recoveryCode: RECOVERY_CODE, passphrase: PASSPHRASE, kdfParams: FAST_KDF,
    });
    const { localState, remoteState } = buildConcurrentPair();
    let serverVersion = 4;
    let serverEnvelope = await encryptWithKey(remoteState, keyRecord.key, { salt: keyRecord.kdfSalt, kdfParams: FAST_KDF });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({ records: [envelopeToRow(VAULT_ID, serverEnvelope, serverVersion)] }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as { envelope: EncryptedEnvelopeV2 };
      expect(inspectPlaintextLeakage(body).clean).toBe(true);
      serverVersion += 1;
      serverEnvelope = body.envelope;
      return new Response(JSON.stringify({ stored: true, vaultVersion: serverVersion }), { status: 201 });
    }) as unknown as typeof fetch;

    const pulled = await autoPullVaultWithDeviceKey({
      localVersion: 3, isLocalDirty: true, localState, keyRecord, fetchImpl: fetchMock,
    });

    expect(pulled.status).toBe("pulled");
    if (pulled.status === "pulled") {
      expect(pulled.resolution).toBe("auto_merged");
      expect(pulled.serverVersion).toBe(5);
      expect(pulled.state.holdings).toHaveLength(3);
      expect(pulled.state.besContracts).toHaveLength(2);
      expect(pulled.state.quickEntries).toHaveLength(2);
    }
    expect(readVaultSyncMeta().lastConflict).toBeNull();
  });

  it("Manuel encryptAndSyncVault 409 Conflict'te uzaktaki E2EE kasayı çekip birleştirerek otomatik eşitler", async () => {
    const { localState, remoteState } = buildConcurrentPair();
    let serverVersion = 4;
    const initialBackup = await exportEncryptedVaultBackup({
      deviceId: VAULT_ID, recoveryCode: RECOVERY_CODE, passphrase: PASSPHRASE, payload: remoteState, kdfParams: FAST_KDF,
    });
    let serverEnvelope = initialBackup.backup.envelope;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? "GET") === "GET") {
          return new Response(JSON.stringify({ records: [envelopeToRow(VAULT_ID, serverEnvelope, serverVersion)] }), { status: 200 });
        }
        const body = JSON.parse(String(init?.body ?? "{}")) as { expectedVersion: number; envelope: EncryptedEnvelopeV2 };
        expect(inspectPlaintextLeakage(body).clean).toBe(true);
        if (body.expectedVersion !== serverVersion) {
          return new Response(
            JSON.stringify({ error: "VAULT_VERSION_CONFLICT", currentVersion: serverVersion, expectedVersion: body.expectedVersion }),
            { status: 409 },
          );
        }
        serverVersion += 1;
        serverEnvelope = body.envelope;
        return new Response(JSON.stringify({ stored: true, vaultVersion: serverVersion }), { status: 201 });
      }),
    );

    const res = await encryptAndSyncVault({ state: localState, recoveryCode: RECOVERY_CODE, passphrase: PASSPHRASE });
    expect(res.synced).toBe(true);
    expect(res.resolution).toBe("auto_merged");
    expect(res.vaultVersion).toBe(5);
    expect(res.resolvedState?.holdings).toHaveLength(3);
    expect(res.resolvedState?.besContracts).toHaveLength(2);

    const m1 = mergeVaultStatesDeterministically(localState, remoteState, { isLocalDirty: true });
    const m2 = mergeVaultStatesDeterministically(localState, remoteState, { isLocalDirty: true });
    expect(m1.state).toEqual(m2.state);
  });
});
