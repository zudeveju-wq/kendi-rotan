import fs from "node:fs";
import path from "node:path";
import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ARGON2ID_PARAMS,
  NonceRegistry,
  RECOVERY_SCHEMA_V1,
  VaultCryptoError,
  ZeroKnowledgeViolationError,
  assertZeroKnowledgeVaultPayload,
  base64ToBytes,
  bytesToBase64,
  decryptVaultRecord,
  deriveKeyArgon2id,
  encryptVaultRecord,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  inspectPlaintextLeakage,
  randomBytes,
  type Argon2idParams,
  type HybridKemProvider,
} from "@/core/crypto";
import { insertEncryptedVaultRecord, type SqlExecutor, type SqlParam } from "@/core/db";
import { createAnonymousSession, type EntropySource } from "@/core/finance";
import { deriveVaultAuthProof } from "@/core/finance/anonymousSession";
import { POST as postVaultRoute } from "@/app/api/vault/route";

const ROOT = path.resolve(__dirname, "..");

/** Anayasa minimumu (16 MiB, t=2, p=1) — tum testlerde gercek Argon2id calisir. */
const TEST_KDF_PARAMS: Argon2idParams = {
  memoryKiB: 16_384,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

function createDeterministicEntropy(seedStart = 17): EntropySource {
  let cursor = seedStart;
  return {
    nextBytes(length: number): Uint8Array {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) {
        cursor = (cursor * 31 + 7) & 0xff;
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

describe("Faz 6 — Argon2id Anahtar Turetimi ve Parametre Dogrulamasi", () => {
  it("ayni parola ve salt ile deterministik 256-bit anahtar uretir, farkli salt ile degisir", () => {
    const saltA = new Uint8Array(16).fill(0x2a);
    const saltB = new Uint8Array(16).fill(0x2b);

    const key1 = deriveKeyArgon2id("Guclu-Parola-2026!", saltA, TEST_KDF_PARAMS);
    const key2 = deriveKeyArgon2id("Guclu-Parola-2026!", saltA, TEST_KDF_PARAMS);
    const keyDiffSalt = deriveKeyArgon2id("Guclu-Parola-2026!", saltB, TEST_KDF_PARAMS);

    expect(key1).toHaveLength(32);
    // OpenSSL RFC 9106 Argon2id (m=16384, t=2, p=1) bit-for-bit referans vektoru
    expect(bytesToBase64(key1)).toBe("AcxTsIScM50PZIIEVuIk5H3kL5EO0ahEjJ+7RFX1kos=");
    expect(bytesToBase64(key1)).toBe(bytesToBase64(key2));
    expect(bytesToBase64(key1)).not.toBe(bytesToBase64(keyDiffSalt));
  });

  it("anayasa minimumunun altindaki bellek, iterasyon, kisa salt veya bos parolayi reddeder", () => {
    const validSalt = new Uint8Array(16).fill(0x11);

    expect(() =>
      deriveKeyArgon2id("parola", validSalt, {
        ...DEFAULT_ARGON2ID_PARAMS,
        memoryKiB: 8_192,
      }),
    ).toThrow(VaultCryptoError);

    expect(() =>
      deriveKeyArgon2id("parola", validSalt, {
        ...DEFAULT_ARGON2ID_PARAMS,
        iterations: 1,
      }),
    ).toThrow(VaultCryptoError);

    expect(() =>
      deriveKeyArgon2id("parola", new Uint8Array(8), TEST_KDF_PARAMS),
    ).toThrow(VaultCryptoError);

    expect(() => deriveKeyArgon2id("", validSalt, TEST_KDF_PARAMS)).toThrow(VaultCryptoError);
  });
});

describe("Faz 6 — AES-256-GCM Zarf, ML-KEM-768 Hazirligi ve Saldiri Testleri", () => {
  it("yuksek hassasiyetli decimal.js portfoy verisini kayipsiz sifreler ve cozer", async () => {
    const precisionPayload = {
      holdings: [
        {
          symbol: "THYAO.IS",
          quantity: new Decimal("123456.78901234").toFixed(8),
          costTry: new Decimal("9876543210.12345678").toFixed(8),
          costUsdHistorical: new Decimal("274348422.50342936").toFixed(8),
        },
        {
          symbol: "VOO",
          quantity: new Decimal("42.00000001").toFixed(8),
          costTry: new Decimal("756000.00000000").toFixed(8),
          costUsdHistorical: new Decimal("21000.00000000").toFixed(8),
        },
      ],
      cashflows: [
        { flowType: "INCOME", amount: new Decimal("145000.50").toFixed(2), currency: "TRY" },
      ],
      fireSettings: {
        annualExpense: new Decimal("600000.00").toFixed(2),
        withdrawalRate: new Decimal("0.04").toFixed(4),
      },
    };

    const envelope = await encryptVaultRecord(precisionPayload, "KendiRotan#2026!E2EE", {
      recordType: "portfolio",
      keyVersion: 1,
      kdfParams: TEST_KDF_PARAMS,
    });

    expect(envelope.v).toBe(2);
    expect(envelope.alg).toBe("AES-256-GCM");
    expect(envelope.kdf).toBe("Argon2id");
    expect(envelope.pqKem).toBe("ML-KEM-768-ready");
    expect(envelope.pqKemMeta.standard).toBe("FIPS-203");
    expect(base64ToBytes(envelope.iv)).toHaveLength(12);
    expect(base64ToBytes(envelope.authTag)).toHaveLength(16);

    const rawSerialized = JSON.stringify(envelope);
    expect(rawSerialized).not.toContain("THYAO.IS");
    expect(rawSerialized).not.toContain("9876543210.12345678");
    expect(rawSerialized).not.toContain("KendiRotan#2026!E2EE");

    const decrypted = await decryptVaultRecord<typeof precisionPayload>(
      envelope,
      "KendiRotan#2026!E2EE",
    );
    expect(decrypted).toEqual(precisionPayload);
    expect(new Decimal(decrypted.holdings[0].costTry).eq("9876543210.12345678")).toBe(true);
  });

  it("yanlis parola, degistirilmis ciphertext, bozuk authTag ve AAD kurcalamasini reddeder", async () => {
    const envelope = await encryptVaultRecord(
      { symbol: "ASELS.IS", costTry: "500000.00" },
      "dogru-parola",
      { recordType: "transaction", kdfParams: TEST_KDF_PARAMS },
    );

    await expect(decryptVaultRecord(envelope, "yanlis-parola")).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "DECRYPTION_FAILED",
    });

    const tamperedCipher = { ...envelope, ciphertext: flipFirstByteBase64(envelope.ciphertext) };
    await expect(decryptVaultRecord(tamperedCipher, "dogru-parola")).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "DECRYPTION_FAILED",
    });

    const tamperedTag = { ...envelope, authTag: flipFirstByteBase64(envelope.authTag) };
    await expect(decryptVaultRecord(tamperedTag, "dogru-parola")).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "DECRYPTION_FAILED",
    });

    // AAD baslik kurcalamasi (recordType degistirilirse GCM dogrulamasi reddeder)
    const tamperedHeader = { ...envelope, recordType: "cashflow" as const };
    await expect(decryptVaultRecord(tamperedHeader, "dogru-parola")).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "DECRYPTION_FAILED",
    });
  });

  it("tekrar kullanilan 96-bit IV (nonce reuse) girisimini aninda reddeder", async () => {
    const registry = new NonceRegistry();
    const fixedIv = randomBytes(12);

    await encryptVaultRecord({ note: "ilk-kayit" }, "parola-1", {
      iv: fixedIv,
      nonceRegistry: registry,
      kdfParams: TEST_KDF_PARAMS,
    });

    await expect(
      encryptVaultRecord({ note: "ikinci-kayit" }, "parola-1", {
        iv: fixedIv,
        nonceRegistry: registry,
        kdfParams: TEST_KDF_PARAMS,
      }),
    ).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "IV_REUSE_DETECTED",
    });
  });

  it("ML-KEM-768 hibrit saglayicisini veri gocu gerektirmeden v2 zarfina takabilir", async () => {
    const sharedSecret = new Uint8Array(32).fill(0x5c);
    const encapsulated = new Uint8Array(64).fill(0x9a);

    const mockMlKemProvider: HybridKemProvider = {
      algorithm: "ML-KEM-768",
      keyId: "mlkem-768-key-01",
      async encapsulate() {
        return {
          sharedSecret: new Uint8Array(sharedSecret),
          encapsulatedKey: new Uint8Array(encapsulated),
        };
      },
      async decapsulate(encapKey: Uint8Array) {
        expect(bytesToBase64(encapKey)).toBe(bytesToBase64(encapsulated));
        return new Uint8Array(sharedSecret);
      },
    };

    const envelope = await encryptVaultRecord({ fireTarget: "7500000.00" }, "hibrit-parola", {
      recordType: "fire_settings",
      kdfParams: TEST_KDF_PARAMS,
      hybridKemProvider: mockMlKemProvider,
    });

    expect(envelope.pqKem).toBe("ML-KEM-768-hybrid");
    expect(envelope.pqKemMeta.keyId).toBe("mlkem-768-key-01");
    expect(envelope.pqKemMeta.encapsulatedKey).toBe(bytesToBase64(encapsulated));

    const decrypted = await decryptVaultRecord<{ fireTarget: string }>(envelope, "hibrit-parola", {
      hybridKemProvider: mockMlKemProvider,
    });
    expect(decrypted.fireTarget).toBe("7500000.00");
  });
});

describe("Faz 6 — Neon Zero-Knowledge Semasi ve Sunucu Poka-Yoke Bekcisi", () => {
  it("schema.sql encrypted_vault_records tablosunu ve IV benzersizlik kisitini icerir", () => {
    const sql = fs.readFileSync(path.join(ROOT, "src", "core", "db", "schema.sql"), "utf8");
    expect(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+encrypted_vault_records\b/i.test(sql)).toBe(true);
    expect(/\bciphertext\s+TEXT\s+NOT\s+NULL/i.test(sql)).toBe(true);
    expect(/\bauth_tag\s+TEXT\s+NOT\s+NULL/i.test(sql)).toBe(true);
    expect(/\biv\s+TEXT\s+NOT\s+NULL/i.test(sql)).toBe(true);
    expect(/\bsalt\s+TEXT\s+NOT\s+NULL/i.test(sql)).toBe(true);
    expect(/\bkey_version\s+INTEGER\s+NOT\s+NULL/i.test(sql)).toBe(true);
    expect(/\buq_vault_device_iv\b/i.test(sql)).toBe(true);
  });

  it("Poka-Yoke bekcisi duz metin finansal alanlari ve parola sizintisini reddeder", async () => {
    const session = createAnonymousSession(createDeterministicEntropy(41));
    const validEnvelope = await encryptVaultRecord(
      { costTry: "120000.00", symbol: "GARAN.IS" },
      "zero-knowledge-pass",
      { recordType: "portfolio", kdfParams: TEST_KDF_PARAMS },
    );

    const plaintextLeak = {
      deviceId: session.deviceId,
      envelope: validEnvelope,
      costTry: "120000.00",
      balance: "500000.00",
    };

    expect(() => assertZeroKnowledgeVaultPayload(plaintextLeak)).toThrow(
      ZeroKnowledgeViolationError,
    );
    const inspection = inspectPlaintextLeakage(plaintextLeak);
    expect(inspection.clean).toBe(false);
    expect(inspection.financialFields).toEqual(expect.arrayContaining(["costTry", "balance"]));

    // HTTP POST /api/vault rotasi duz metin finansal yukte HTTP 400 dondurmeli
    const badReq = new Request("http://localhost/api/vault", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Vault-Proof": deriveVaultAuthProof(session.recoveryCode) },
      body: JSON.stringify({
        deviceId: session.deviceId,
        amount: "85000",
        envelope: validEnvelope,
      }),
    });
    const badRes = await postVaultRoute(badReq);
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { error: string; offendingPaths: string[] };
    expect(badBody.error).toBe("PLAINTEXT_FINANCIAL_FIELD");
    expect(badBody.offendingPaths).toContain("amount");

    // Parola sizintisi da reddedilmeli
    expect(() =>
      assertZeroKnowledgeVaultPayload({
        deviceId: session.deviceId,
        passphrase: "gizli",
        envelope: validEnvelope,
      }),
    ).toThrow(ZeroKnowledgeViolationError);

    // Gecerli sifreli zarf DB deposuna yalnizca ciphertext ve zarf meta alanlariyla yazilmali
    const sqlCalls: Array<{ sql: string; params: ReadonlyArray<SqlParam> }> = [];
    const mockExec: SqlExecutor = async (sql, params = []) => {
      sqlCalls.push({ sql, params });
      return { rows: [], rowCount: 1 };
    };
    const stored = await insertEncryptedVaultRecord(mockExec, {
      deviceId: session.deviceId,
      envelope: validEnvelope,
    });
    expect(stored).toEqual({
      stored: true,
      deviceId: session.deviceId,
      recordType: "portfolio",
      keyVersion: 1,
    });
    expect(sqlCalls).toHaveLength(2);
    expect(sqlCalls[0].sql).toMatch(/INSERT\s+INTO\s+devices/i);
    expect(sqlCalls[0].params[1]).toBe(`zk-device:${session.deviceId}`);
    expect(sqlCalls[1].sql).toMatch(/INSERT\s+INTO\s+encrypted_vault_records/i);
    expect(JSON.stringify(sqlCalls[1].params)).not.toContain("GARAN.IS");
  });
});

describe("Faz 6 — Tek Tikla Sifreli Disa Aktarim ve Geri Yukleme (kendi-rotan/recovery/v1)", () => {
  it("tum kasayi sifreli JSON yedek olarak disa aktarir ve baska cihazda dogrulayip geri yukler", async () => {
    const session = createAnonymousSession(createDeterministicEntropy(73));
    const vaultData = {
      holdings: [{ symbol: "TUPRS.IS", costTry: "410000.25", quantity: "2500.0000" }],
      cashflows: [{ flowType: "INCOME", amount: "92000.00", flowDate: "2026-04-01" }],
      fireSettings: { annualExpense: "480000.00", withdrawalRate: "0.04" },
    };

    const { backup, json } = await exportEncryptedVaultBackup({
      deviceId: session.deviceId,
      recoveryCode: session.recoveryCode,
      passphrase: "ek-cihaz-parolasi",
      payload: vaultData,
      exportedAt: "2026-04-10T10:00:00.000Z",
      kdfParams: TEST_KDF_PARAMS,
    });

    expect(backup.schema).toBe(RECOVERY_SCHEMA_V1);
    expect(backup.backupFormatVersion).toBe(2);
    expect(backup.recoveryCodeHash).toBe(session.recoveryCodeHash);
    expect(json).not.toContain(session.recoveryCode);
    expect(json).not.toContain("ek-cihaz-parolasi");
    expect(json).not.toContain("TUPRS.IS");
    expect(json).not.toContain("410000.25");

    const restored = await importEncryptedVaultBackup<typeof vaultData>(json, session.recoveryCode, {
      passphrase: "ek-cihaz-parolasi",
    });
    expect(restored.schema).toBe(RECOVERY_SCHEMA_V1);
    expect(restored.deviceId).toBe(session.deviceId);
    expect(restored.pqKem).toBe("ML-KEM-768-ready");
    expect(restored.payload).toEqual(vaultData);

    // Yanlis kurtarma kodu acik hata dondurmeli
    const otherSession = createAnonymousSession(createDeterministicEntropy(99));
    await expect(
      importEncryptedVaultBackup(json, otherSession.recoveryCode, {
        passphrase: "ek-cihaz-parolasi",
      }),
    ).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "RECOVERY_CODE_MISMATCH",
    });

    // Yanlis ek parola acik hata dondurmeli
    await expect(
      importEncryptedVaultBackup(json, session.recoveryCode, {
        passphrase: "yanlis-ek-parola",
      }),
    ).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "DECRYPTION_FAILED",
    });

    // Bozuk authTag sessiz hata yerine acik DECRYPTION_FAILED dondurmeli
    const corruptedBackup = {
      ...backup,
      envelope: {
        ...backup.envelope,
        authTag: flipFirstByteBase64(backup.envelope.authTag),
      },
    };
    await expect(
      importEncryptedVaultBackup(JSON.stringify(corruptedBackup), session.recoveryCode, {
        passphrase: "ek-cihaz-parolasi",
      }),
    ).rejects.toMatchObject({
      name: "VaultCryptoError",
      code: "DECRYPTION_FAILED",
    });
  });
});
