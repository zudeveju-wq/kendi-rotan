"use client";

import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import type { VaultConflictInfo } from "@/components/privacy/VaultConflictBanner";
import type { DeviceVaultKeyRecord } from "@/components/privacy/vaultDeviceKeyStore";
import {
  clearVaultOutbox,
  enqueueVaultSyncItem,
  markVaultClean,
  readVaultOutbox,
  recordVaultConflict,
  type StorageLike,
} from "@/components/privacy/vaultOfflineQueue";
import {
  VaultCryptoError,
  decryptWithKey,
  encryptWithKey,
  inspectPlaintextLeakage,
  type Argon2idParams,
  type EncryptedEnvelopeV2,
  type PqKemExtension,
  type VaultRecordType,
} from "@/core/crypto";

export const AUTO_PUSH_DEBOUNCE_MS = 1500;
export const AUTO_PULL_THROTTLE_MS = 20_000;

interface VaultRecordRowResponse {
  device_id: string;
  record_type: VaultRecordType;
  envelope_version: number;
  alg: "AES-256-GCM";
  kdf: "Argon2id";
  pq_kem: "ML-KEM-768-ready" | "ML-KEM-768-hybrid";
  ciphertext: string;
  auth_tag: string;
  iv: string;
  salt: string;
  key_version: number;
  vault_version?: number;
  kdf_params_json: string;
  pq_kem_meta_json: string;
}

export type AutoPushVaultResult =
  | {
      status: "synced";
      vaultVersion: number;
      vaultDeviceId: string;
      envelope: EncryptedEnvelopeV2;
    }
  | {
      status: "queued";
      vaultVersion: number;
      vaultDeviceId: string;
      envelope: EncryptedEnvelopeV2;
    }
  | {
      status: "conflict";
      conflict: VaultConflictInfo;
    }
  | {
      status: "deferred";
      message: string;
    };

export type AutoPullVaultResult =
  | { status: "offline" }
  | { status: "up_to_date"; serverVersion: number }
  | {
      status: "pulled";
      serverVersion: number;
      vaultDeviceId: string;
      state: StoredAppState;
    }
  | {
      status: "conflict";
      conflict: VaultConflictInfo;
    }
  | {
      status: "passphrase_required";
      serverVersion: number;
      message: string;
    }
  | {
      status: "error";
      message: string;
    };

/**
 * Cihazdaki disa aktarilamaz CryptoKey ile guncel durumu sifrelenmis zarfa donusturur
 * ve /api/vault ucuna expectedVersion ile sessizce gonderir.
 * Cevrimdisiysa vaultOfflineQueue kuyruguna alir; 409 Conflict'te asla uzerine yazmaz.
 */
export async function autoPushVaultWithDeviceKey(params: {
  state: StoredAppState;
  keyRecord: DeviceVaultKeyRecord;
  expectedVersion?: number;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
  storage?: StorageLike;
}): Promise<AutoPushVaultResult> {
  const { state, keyRecord } = params;
  const expectedVersion = params.expectedVersion ?? state.vaultVersion ?? 0;

  const envelope = await encryptWithKey(state, keyRecord.key, {
    salt: keyRecord.kdfSalt,
    kdfParams: keyRecord.kdfParams,
    recordType: "full_vault",
    keyVersion: keyRecord.keyVersion,
  });

  const requestBody = {
    deviceId: keyRecord.vaultId,
    envelope,
    expectedVersion,
  };
  const leakage = inspectPlaintextLeakage(requestBody);
  if (!leakage.clean) {
    throw new Error(
      `Zero-Knowledge ihlali engellendi: ${[...leakage.financialFields, ...leakage.secretFields].join(", ")}`,
    );
  }

  const queueOffline = (): AutoPushVaultResult => {
    enqueueVaultSyncItem(
      {
        deviceId: keyRecord.vaultId,
        envelope,
        expectedVersion,
      },
      params.storage,
    );
    return {
      status: "queued",
      vaultVersion: expectedVersion,
      vaultDeviceId: keyRecord.vaultId,
      envelope,
    };
  };

  const online =
    params.isOnline ?? (typeof navigator === "undefined" ? true : navigator.onLine !== false);
  if (!online) {
    return queueOffline();
  }

  const fetcher = params.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetcher("/api/vault", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      body: JSON.stringify(requestBody),
    });
  } catch {
    return queueOffline();
  }

  const data = (await response.json().catch(() => ({}))) as {
    vaultVersion?: number;
    currentVersion?: number;
    expectedVersion?: number;
    error?: string;
    message?: string;
  };

  if (response.status === 409 || data.error === "VAULT_VERSION_CONFLICT") {
    const conflict: VaultConflictInfo = {
      currentVersion:
        typeof data.currentVersion === "number" ? data.currentVersion : expectedVersion + 1,
      expectedVersion:
        typeof data.expectedVersion === "number" ? data.expectedVersion : expectedVersion,
      message:
        data.message ||
        "Kasa başka bir cihazda güncellenmiş. Mevcut verileri ezmemek için Buluttakini Al veya Bendekini Gönder seçeneğini kullanın.",
    };
    clearVaultOutbox(keyRecord.vaultId, params.storage);
    recordVaultConflict(conflict, params.storage);
    return { status: "conflict", conflict };
  }

  if (response.ok) {
    const nextVersion =
      typeof data.vaultVersion === "number" ? data.vaultVersion : expectedVersion + 1;
    clearVaultOutbox(keyRecord.vaultId, params.storage);
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true }, params.storage);
    return {
      status: "synced",
      vaultVersion: nextVersion,
      vaultDeviceId: keyRecord.vaultId,
      envelope,
    };
  }

  return {
    status: "deferred",
    message: data.message || "Otomatik senkron geçici olarak ertelendi.",
  };
}

/**
 * Sunucudaki /api/vault surumunu kontrol eder.
 * serverVersion > localVersion ise ve yerel temizse CryptoKey ile sessizce cozer;
 * yerelde bekleyen degisiklik varsa VaultConflictBanner cakismasi kaydeder.
 */
export async function autoPullVaultWithDeviceKey(params: {
  localVersion: number;
  isLocalDirty: boolean;
  keyRecord: DeviceVaultKeyRecord;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
  storage?: StorageLike;
}): Promise<AutoPullVaultResult> {
  const { localVersion, keyRecord } = params;
  const online =
    params.isOnline ?? (typeof navigator === "undefined" ? true : navigator.onLine !== false);
  if (!online) {
    return { status: "offline" };
  }

  const fetcher = params.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetcher(
      `/api/vault?deviceId=${encodeURIComponent(keyRecord.vaultId)}&t=${Date.now()}`,
      { cache: "no-store" },
    );
  } catch {
    return { status: "error", message: "Sunucuya erişilemedi." };
  }

  if (!response.ok) {
    return { status: "error", message: "Kasa sürüm kontrolü başarısız oldu." };
  }

  const data = (await response.json().catch(() => ({}))) as {
    records?: VaultRecordRowResponse[];
  };
  const latest = data.records?.[0];
  if (!latest) {
    return { status: "up_to_date", serverVersion: 0 };
  }

  const serverVersion =
    typeof latest.vault_version === "number" && Number.isInteger(latest.vault_version)
      ? latest.vault_version
      : 1;

  if (serverVersion <= localVersion) {
    return { status: "up_to_date", serverVersion };
  }

  const hasQueuedChanges = readVaultOutbox(params.storage).some(
    (item) => item.deviceId === keyRecord.vaultId,
  );
  if (params.isLocalDirty || hasQueuedChanges) {
    const conflict: VaultConflictInfo = {
      currentVersion: serverVersion,
      expectedVersion: localVersion,
      message:
        "Sunucuda daha güncel bir kasa sürümü bulundu ve bu cihazda henüz gönderilmemiş değişiklikler var. Veri kaybını önlemek için seçim yapın.",
    };
    recordVaultConflict(conflict, params.storage);
    return { status: "conflict", conflict };
  }

  let envelope: EncryptedEnvelopeV2;
  try {
    envelope = {
      v: 2,
      alg: latest.alg,
      kdf: latest.kdf,
      kdfParams: JSON.parse(latest.kdf_params_json) as Argon2idParams,
      pqKem: latest.pq_kem,
      pqKemMeta: JSON.parse(latest.pq_kem_meta_json) as PqKemExtension,
      keyVersion: latest.key_version,
      recordType: latest.record_type,
      iv: latest.iv,
      salt: latest.salt,
      ciphertext: latest.ciphertext,
      authTag: latest.auth_tag,
    };
  } catch {
    return { status: "error", message: "Sunucudan gelen şifreli zarf ayrıştırılamadı." };
  }

  try {
    const decrypted = await decryptWithKey<StoredAppState>(envelope, keyRecord.key, {
      expectedSalt: keyRecord.kdfSalt,
    });
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true }, params.storage);
    return {
      status: "pulled",
      serverVersion,
      vaultDeviceId: keyRecord.vaultId,
      state: {
        ...decrypted,
        vaultVersion: serverVersion,
        syncedVaultDeviceId: keyRecord.vaultId,
        netWorthSnapshots: Array.isArray(decrypted.netWorthSnapshots)
          ? decrypted.netWorthSnapshots
          : [],
      },
    };
  } catch (error) {
    if (
      error instanceof VaultCryptoError &&
      (error.code === "SALT_MISMATCH" || error.code === "DECRYPTION_FAILED")
    ) {
      return {
        status: "passphrase_required",
        serverVersion,
        message:
          "Sunucudaki yeni kasa sürümü farklı bir salt ile şifrelenmiş. Otomatik senkronun sürmesi için kasa anahtarınızı bir kez girin.",
      };
    }
    return { status: "error", message: "Sunucudaki kasa çözülemedi." };
  }
}
