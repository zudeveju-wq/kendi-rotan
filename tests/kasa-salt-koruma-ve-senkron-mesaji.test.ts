// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { encryptAndSyncVault } from "@/components/privacy/vaultClient";
import {
  clearDeviceVaultKey,
  provisionDeviceVaultKeyFromCredentials,
  setAutoSyncEnabled,
} from "@/components/privacy/vaultDeviceKeyStore";
import { clearVaultOutbox, markVaultClean } from "@/components/privacy/vaultOfflineQueue";
import { decryptRemoteVaultRow } from "@/components/privacy/vaultRemoteEnvelope";
import {
  decryptWithKey,
  encryptWithKey,
  exportEncryptedVaultBackup,
  type Argon2idParams,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import { deriveVaultDeviceId } from "@/core/finance";

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const RECOVERY_CODE = "K7M4-P9Q2-R3T8-W6X5";
const PASSPHRASE = "SaltKorumaTest2026!";
const VAULT_ID = deriveVaultDeviceId(RECOVERY_CODE);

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

describe("Kasa Salt Koruma ve Kullanici Dostu Senkron Mesaji", () => {
  beforeEach(async () => {
    localStorage.clear();
    clearVaultOutbox(VAULT_ID);
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true });
    await clearDeviceVaultKey();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearDeviceVaultKey();
    localStorage.clear();
  });

  it("yeni cihazda existingKey yokken 409 otomatik birlestirmesi sunucudaki mevcut salt'i korur", async () => {
    // 1. Cihaz (A): Kendi anahtarini ve salt'ini uretir, sunucuya v2 yukler.
    setAutoSyncEnabled(true);
    const deviceAKey = await provisionDeviceVaultKeyFromCredentials({
      vaultId: VAULT_ID,
      recoveryCode: RECOVERY_CODE,
      passphrase: PASSPHRASE,
    });
    const remoteState: StoredAppState = {
      ...createDefaultState(),
      deviceId: VAULT_ID,
      vaultVersion: 2,
      syncedVaultDeviceId: VAULT_ID,
      usdTryRate: "36.50",
    };
    let serverVersion = 2;
    let serverEnvelope = await encryptWithKey(remoteState, deviceAKey.key, {
      salt: deviceAKey.kdfSalt,
    });

    // 2. Cihaz (B): Yeni cihaz gibi davranir — IndexedDB'de existingKey yoktur ve autoSync kapali olsa bile
    // sunucudaki salt korunmalidir.
    await clearDeviceVaultKey();
    setAutoSyncEnabled(false);

    const localState: StoredAppState = {
      ...createDefaultState(),
      deviceId: VAULT_ID,
      vaultVersion: 0,
      cashflows: [
        {
          id: "cf-device-b",
          flowType: "income",
          category: "maas",
          amount: "75000.00",
          currency: "TRY",
          flowDate: "2026-03-01",
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if ((init?.method ?? "GET").toUpperCase() === "GET") {
          return new Response(
            JSON.stringify({ records: [envelopeToRow(VAULT_ID, serverEnvelope, serverVersion)] }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        const body = JSON.parse(String(init?.body)) as {
          expectedVersion: number;
          envelope: EncryptedEnvelopeV2;
        };
        if (body.expectedVersion !== serverVersion) {
          return new Response(
            JSON.stringify({
              error: "VAULT_VERSION_CONFLICT",
              currentVersion: serverVersion,
              expectedVersion: body.expectedVersion,
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }
        serverVersion += 1;
        serverEnvelope = body.envelope;
        return new Response(
          JSON.stringify({ synced: true, vaultVersion: serverVersion }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const res = await encryptAndSyncVault({
      state: localState,
      recoveryCode: RECOVERY_CODE,
      passphrase: PASSPHRASE,
    });

    expect(res.synced).toBe(true);
    expect(res.resolution).toBe("auto_merged");
    // Kritik kilitleme: B cihazinin birlestirme push'u A cihazinin salt'ini degistirmemis olmalidir.
    expect(serverEnvelope.salt).toBe(deviceAKey.kdfSalt);

    // A cihazi mevcut CryptoKey ile yeni v3 zarfini SALT_MISMATCH almadan dogrudan cozebilir.
    const decryptedByA = await decryptWithKey<StoredAppState>(serverEnvelope, deviceAKey.key, {
      expectedSalt: deviceAKey.kdfSalt,
    });
    expect(decryptedByA.cashflows.some((c) => c.id === "cf-device-b")).toBe(true);
  });

  it("farkli salt ile sifrelenmis uzak zarfta teknik jargon olmadan anlasilir Turkce dogrulama mesaji verir", async () => {
    const localKey = await provisionDeviceVaultKeyFromCredentials({
      vaultId: VAULT_ID,
      recoveryCode: RECOVERY_CODE,
      passphrase: PASSPHRASE,
      kdfParams: FAST_KDF,
    });
    const { backup } = await exportEncryptedVaultBackup<StoredAppState>({
      deviceId: VAULT_ID,
      recoveryCode: RECOVERY_CODE,
      passphrase: PASSPHRASE,
      payload: { ...createDefaultState(), deviceId: VAULT_ID, vaultVersion: 3 },
      kdfParams: FAST_KDF,
    });
    // Farkli rastgele salt ile sifrelenmis satir
    expect(backup.envelope.salt).not.toBe(localKey.kdfSalt);

    const outcome = await decryptRemoteVaultRow(
      envelopeToRow(VAULT_ID, backup.envelope, 3),
      localKey,
    );

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.kind).toBe("passphrase_required");
      expect(outcome.message.toLowerCase()).not.toContain("salt");
      expect(outcome.message).toContain("başka bir cihazdan");
      expect(outcome.message).toContain("kasa anahtarınızı");
    }
  });
});
