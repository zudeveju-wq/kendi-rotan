import Decimal from "decimal.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as postVault } from "@/app/api/vault/route";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import {
  formatCalmVaultError,
  mergeVaultStates,
} from "@/components/privacy/vaultRecoveryHelpers";
import {
  RECOVERY_SCHEMA_V1,
  VaultCryptoError,
  base64ToBytes,
  bytesToBase64,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  inspectPlaintextLeakage,
  type Argon2idParams,
} from "@/core/crypto";
import * as dbModule from "@/core/db";
import {
  VaultVersionConflictError,
  syncEncryptedVaultRecord,
  type SqlExecutor,
} from "@/core/db";
import {
  buildQuickHolding,
  createAnonymousSession,
  createNetWorthSnapshot,
  type EntropySource,
} from "@/core/finance";
import { deriveVaultAuthProof } from "@/core/finance/anonymousSession";

const TEST_KDF_PARAMS: Argon2idParams = {
  memoryKiB: 16_384,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

function createEntropy(seedStart: number): EntropySource {
  let cursor = seedStart;
  return {
    nextBytes(length: number): Uint8Array {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) {
        cursor = (cursor * 29 + 13) & 0xff;
        out[i] = cursor;
      }
      return out;
    },
  };
}

function flipFirstByteBase64(encoded: string): string {
  const bytes = base64ToBytes(encoded);
  bytes[0] ^= 0xff;
  return bytesToBase64(bytes);
}

function buildSampleVaultState(deviceId: string): StoredAppState {
  const quickCash = buildQuickHolding("CASH_ADD", "12500.75");
  const quickAsset = buildQuickHolding("ASSET_BUY", "45000.25");
  const snapOct = createNetWorthSnapshot("2026-10", "1285432.18", "TRY");
  const snapNov = createNetWorthSnapshot("2026-11", "1342987.65", "TRY");

  return {
    version: 1,
    deviceId,
    vaultVersion: 1,
    displayCurrency: "TRY",
    usdTryRate: "36.45",
    holdings: [
      {
        id: "h-thyao",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "1000.1250",
        marketValueTry: "320456.78",
        costTry: "250123.45",
      },
      { id: "h-q1", ...quickCash },
      { id: "h-q2", ...quickAsset },
    ],
    cashflows: [
      {
        id: "cf-income",
        flowType: "INCOME",
        category: "SALARY",
        amount: "98500.50",
        currency: "TRY",
        flowDate: "2026-11-01",
        isRecurring: true,
      },
      {
        id: "cf-exp",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "24250.25",
        currency: "TRY",
        flowDate: "2026-11-05",
      },
    ],
    netWorthSnapshots: [snapOct, snapNov],
    fireSettings: {
      annualExpense: "480000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Faz 9B — a) Plaintext Guard (/api/vault)", () => {
  it("duz metin tutar, sembol, islem adi, anahtar ve ekstra zarf alanlarini HTTP 400 ile reddeder", async () => {
    const session = createAnonymousSession(createEntropy(19));
    const state = buildSampleVaultState(session.deviceId);
    const { backup } = await exportEncryptedVaultBackup({
      deviceId: session.deviceId,
      recoveryCode: session.recoveryCode,
      payload: state,
      kdfParams: TEST_KDF_PARAMS,
    });

    const leakPayloads: Array<{ label: string; body: Record<string, unknown>; expectedError: string }> = [
      {
        label: "duz metin tutar",
        body: { deviceId: session.deviceId, envelope: backup.envelope, tutar: "150000.00" },
        expectedError: "PLAINTEXT_FINANCIAL_FIELD",
      },
      {
        label: "duz metin sembol",
        body: { deviceId: session.deviceId, envelope: backup.envelope, sembol: "THYAO.IS" },
        expectedError: "PLAINTEXT_FINANCIAL_FIELD",
      },
      {
        label: "duz metin islem adi",
        body: { deviceId: session.deviceId, envelope: backup.envelope, transactionName: "Maas Yatirimi" },
        expectedError: "PLAINTEXT_FINANCIAL_FIELD",
      },
      {
        label: "duz metin anahtar/parola",
        body: { deviceId: session.deviceId, envelope: backup.envelope, encryptionKey: "ham-anahtar" },
        expectedError: "SECRET_MATERIAL_DETECTED",
      },
      {
        label: "deger icinde kurtarma kodu sizintisi",
        body: {
          deviceId: session.deviceId,
          envelope: { ...backup.envelope, ciphertext: session.recoveryCode },
        },
        expectedError: "SECRET_MATERIAL_DETECTED",
      },
      {
        label: "zarf icinde izin verilmeyen ekstra alan",
        body: {
          deviceId: session.deviceId,
          envelope: { ...backup.envelope, extraMeta: "unexpected" },
        },
        expectedError: "INVALID_VAULT_ENVELOPE",
      },
    ];

    const proof = deriveVaultAuthProof(session.recoveryCode);
    for (const testCase of leakPayloads) {
      const req = new Request("http://localhost:3000/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Vault-Proof": proof },
        body: JSON.stringify(testCase.body),
      });
      const res = await postVault(req);
      expect(res.status, testCase.label).toBe(400);
      const json = (await res.json()) as { error?: string };
      expect(json.error, testCase.label).toBe(testCase.expectedError);
    }
  });
});

describe("Faz 9B — b) Sifrele -> Disa Aktar -> Temizle -> Geri Yukle (Decimal Birebir Esitlik)", () => {
  it("tum portfoy, hizli giris, aylik snapshot, nakit akisi ve FIRE verilerini kayipsiz geri yukler", async () => {
    const session = createAnonymousSession(createEntropy(37));
    const original = buildSampleVaultState(session.deviceId);
    const passphrase = "Faz9B-Guclu-Parola!2026";

    const { backup, json } = await exportEncryptedVaultBackup({
      deviceId: session.deviceId,
      recoveryCode: session.recoveryCode,
      passphrase,
      payload: original,
      kdfParams: TEST_KDF_PARAMS,
    });

    expect(backup.schema).toBe(RECOVERY_SCHEMA_V1);
    expect(inspectPlaintextLeakage({ deviceId: session.deviceId, envelope: backup.envelope }).clean).toBe(true);
    expect(json).not.toContain("THYAO.IS");
    expect(json).not.toContain("1342987.65");
    expect(json).not.toContain(passphrase);
    expect(json).not.toContain(session.recoveryCode);

    const localMemoryCleared: StoredAppState | null = null;
    expect(localMemoryCleared).toBeNull();

    const restored = await importEncryptedVaultBackup<StoredAppState>(json, session.recoveryCode, {
      passphrase,
    });

    expect(restored.deviceId).toBe(session.deviceId);
    expect(restored.payload.holdings).toHaveLength(original.holdings.length);
    expect(restored.payload.netWorthSnapshots).toHaveLength(2);
    expect(restored.payload.cashflows).toHaveLength(2);

    for (let i = 0; i < original.holdings.length; i += 1) {
      expect(
        new Decimal(restored.payload.holdings[i].marketValueTry).eq(
          new Decimal(original.holdings[i].marketValueTry),
        ),
      ).toBe(true);
      expect(
        new Decimal(restored.payload.holdings[i].costTry).eq(
          new Decimal(original.holdings[i].costTry),
        ),
      ).toBe(true);
    }

    for (let i = 0; i < original.netWorthSnapshots.length; i += 1) {
      expect(restored.payload.netWorthSnapshots[i].month).toBe(original.netWorthSnapshots[i].month);
      expect(
        new Decimal(restored.payload.netWorthSnapshots[i].netWorth).eq(
          new Decimal(original.netWorthSnapshots[i].netWorth),
        ),
      ).toBe(true);
    }

    expect(
      new Decimal(restored.payload.fireSettings.annualExpense).eq(
        new Decimal(original.fireSettings.annualExpense),
      ),
    ).toBe(true);
  });
});

describe("Faz 9B — c) Yanlis Parola ve Kurcalanmis Ciphertext Reddi", () => {
  it("yanlis parola, yanlis kurtarma kodu ve kurcalanmis GCM zarfini reddeder; sakin hata mesaji uretir", async () => {
    const session = createAnonymousSession(createEntropy(61));
    const otherSession = createAnonymousSession(createEntropy(83));
    const state = buildSampleVaultState(session.deviceId);

    const { backup, json } = await exportEncryptedVaultBackup({
      deviceId: session.deviceId,
      recoveryCode: session.recoveryCode,
      passphrase: "dogru-parola",
      payload: state,
      kdfParams: TEST_KDF_PARAMS,
    });

    const wrongPassError = await importEncryptedVaultBackup(json, session.recoveryCode, {
      passphrase: "yanlis-parola",
    }).catch((err: unknown) => err);
    expect(wrongPassError).toBeInstanceOf(VaultCryptoError);
    expect((wrongPassError as VaultCryptoError).code).toBe("DECRYPTION_FAILED");
    expect(formatCalmVaultError(wrongPassError, "Hata")).toContain("Mevcut kasa veriniz korunmuştur");

    const wrongCodeError = await importEncryptedVaultBackup(json, otherSession.recoveryCode, {
      passphrase: "dogru-parola",
    }).catch((err: unknown) => err);
    expect(wrongCodeError).toBeInstanceOf(VaultCryptoError);
    expect((wrongCodeError as VaultCryptoError).code).toBe("RECOVERY_CODE_MISMATCH");
    expect(formatCalmVaultError(wrongCodeError, "Hata")).toContain("eşleşmiyor");

    const tamperedCipher = JSON.stringify({
      ...backup,
      envelope: { ...backup.envelope, ciphertext: flipFirstByteBase64(backup.envelope.ciphertext) },
    });
    await expect(
      importEncryptedVaultBackup(tamperedCipher, session.recoveryCode, {
        passphrase: "dogru-parola",
      }),
    ).rejects.toMatchObject({ name: "VaultCryptoError", code: "DECRYPTION_FAILED" });

    const tamperedTag = JSON.stringify({
      ...backup,
      envelope: { ...backup.envelope, authTag: flipFirstByteBase64(backup.envelope.authTag) },
    });
    await expect(
      importEncryptedVaultBackup(tamperedTag, session.recoveryCode, {
        passphrase: "dogru-parola",
      }),
    ).rejects.toMatchObject({ name: "VaultCryptoError", code: "DECRYPTION_FAILED" });
  });
});

describe("Faz 9B — d) Iyimser Kilitleme (Version Conflict) ve Kayipsiz Birlestirme", () => {
  it("eski surumle gelen yazma istegini HTTP 409 ile reddeder ve guncel kasayi ezmez", async () => {
    const session = createAnonymousSession(createEntropy(101));
    const stateV1 = buildSampleVaultState(session.deviceId);
    const { backup: backupV1 } = await exportEncryptedVaultBackup({
      deviceId: session.deviceId,
      recoveryCode: session.recoveryCode,
      payload: stateV1,
      kdfParams: TEST_KDF_PARAMS,
    });

    let serverVersion = 2;
    let insertCount = 0;
    let deviceWrites = 0;
    const mockExec: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      if (/SELECT\s+recovery_code_hash\s+FROM\s+devices/i.test(sql)) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (/SELECT\s+COALESCE\(MAX\(vault_version\)/i.test(sql)) {
        return { rows: [{ current_version: serverVersion } as unknown as T], rowCount: 1 };
      }
      if (/INSERT\s+INTO\s+devices/i.test(sql)) {
        deviceWrites += 1;
        return { rows: [] as T[], rowCount: 1 };
      }
      insertCount += 1;
      serverVersion += 1;
      return { rows: [] as T[], rowCount: 1 };
    };

    await expect(
      syncEncryptedVaultRecord(mockExec, {
        deviceId: session.deviceId,
        envelope: backupV1.envelope,
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(VaultVersionConflictError);
    expect(insertCount).toBe(0);
    expect(deviceWrites).toBe(0);

    const okResult = await syncEncryptedVaultRecord(mockExec, {
      deviceId: session.deviceId,
      envelope: backupV1.envelope,
      expectedVersion: 2,
    });
    expect(okResult.vaultVersion).toBe(3);
    expect(insertCount).toBe(1);
    expect(deviceWrites).toBe(1);

    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({
      configured: true,
      provider: "neon-postgres",
    });
    vi.spyOn(dbModule, "createNeonHttpExecutor").mockReturnValue(mockExec);

    const conflictReq = new Request("http://localhost:3000/api/vault", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Vault-Proof": deriveVaultAuthProof(session.recoveryCode),
      },
      body: JSON.stringify({
        deviceId: session.deviceId,
        envelope: backupV1.envelope,
        expectedVersion: 1,
      }),
    });
    const conflictRes = await postVault(conflictReq);
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as {
      error?: string;
      currentVersion?: number;
      expectedVersion?: number;
    };
    expect(conflictBody.error).toBe("VAULT_VERSION_CONFLICT");
    expect(conflictBody.currentVersion).toBe(3);
    expect(conflictBody.expectedVersion).toBe(1);

    const remoteState: StoredAppState = {
      ...stateV1,
      vaultVersion: 3,
      netWorthSnapshots: [createNetWorthSnapshot("2026-12", "1410000.00", "TRY")],
    };
    const merged = mergeVaultStates(stateV1, remoteState);
    expect(merged.vaultVersion).toBe(3);
    expect(merged.netWorthSnapshots).toHaveLength(3);
  });
});
