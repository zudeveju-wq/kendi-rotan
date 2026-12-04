"use client";

import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import {
  decryptVaultRecord,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  inspectPlaintextLeakage,
  type Argon2idParams,
  type EncryptedEnvelopeV2,
  type PqKemExtension,
  type VaultRecordType,
} from "@/core/crypto";
import {
  createAnonymousSession,
  isValidDeviceId,
  isValidRecoveryCode,
  normalizeRecoveryCode,
} from "@/core/finance/anonymousSession";

export interface VaultSyncResult {
  synced: boolean;
  dbConfigured: boolean;
  envelope: EncryptedEnvelopeV2;
  message: string;
}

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
  kdf_params_json: string;
  pq_kem_meta_json: string;
}

/**
 * Tarayici WebCrypto entropisiyle XXXX-XXXX-XXXX-XXXX biciminde kurtarma anahtari uretir.
 */
export function generateClientRecoveryCode(): string {
  if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") {
    throw new Error("WebCrypto entropi kaynagi kullanilamiyor.");
  }
  return createAnonymousSession({
    nextBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
  }).recoveryCode;
}

function buildVaultKdfSecret(recoveryCode: string, passphrase?: string): string {
  const normalized = normalizeRecoveryCode(recoveryCode);
  if (passphrase && passphrase.length > 0) {
    return `kendi-rotan/recovery/v1|${normalized}|${passphrase}`;
  }
  return `kendi-rotan/recovery/v1|${normalized}`;
}

function validateVaultCredentials(deviceId: string, recoveryCode: string): void {
  if (!isValidDeviceId(deviceId)) {
    throw new Error("Gecerli UUID cihaz kimligi bulunamadi.");
  }
  if (!isValidRecoveryCode(recoveryCode)) {
    throw new Error("Kurtarma anahtari XXXX-XXXX-XXXX-XXXX biciminde olmalidir.");
  }
}

/**
 * Portfoy ve nakit akisi durumunu istemcide Argon2id + AES-256-GCM zarfina sifreler,
 * sifir duz-metin sizintisi denetiminden gecirir ve POST /api/vault ucuna gonderir.
 */
export async function encryptAndSyncVault(params: {
  state: StoredAppState;
  recoveryCode: string;
  passphrase?: string;
}): Promise<VaultSyncResult> {
  const { state, recoveryCode, passphrase } = params;
  validateVaultCredentials(state.deviceId, recoveryCode);

  const { backup } = await exportEncryptedVaultBackup<StoredAppState>({
    deviceId: state.deviceId,
    recoveryCode,
    passphrase: passphrase?.trim() || undefined,
    payload: state,
  });

  const requestBody = {
    deviceId: state.deviceId,
    envelope: backup.envelope,
  };

  const leakage = inspectPlaintextLeakage(requestBody);
  if (!leakage.clean) {
    throw new Error(
      `Zero-Knowledge ihlali engellendi: ${[...leakage.financialFields, ...leakage.secretFields].join(", ")}`,
    );
  }

  const response = await fetch("/api/vault", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
  });

  const data = (await response.json().catch(() => ({}))) as {
    stored?: boolean;
    zeroKnowledgeVerified?: boolean;
    message?: string;
  };

  if (response.ok) {
    return {
      synced: true,
      dbConfigured: true,
      envelope: backup.envelope,
      message: "Şifreli kasa zarfı Zero-Knowledge olarak sunucuya senkronize edildi.",
    };
  }

  if (response.status === 503 && data.zeroKnowledgeVerified) {
    return {
      synced: false,
      dbConfigured: false,
      envelope: backup.envelope,
      message:
        "E2EE zarf sunucu bekçisi tarafından doğrulandı (veritabanı bağlı olmadığından şifreli JSON yedeğini indirebilirsiniz).",
    };
  }

  throw new Error(data.message || "Şifreli kasa senkronizasyonu başarısız oldu.");
}

/**
 * Tek tikla indirilebilir kendi-rotan/recovery/v1 sifreli JSON yedek olusturur.
 */
export async function createEncryptedBackupDownload(params: {
  state: StoredAppState;
  recoveryCode: string;
  passphrase?: string;
}): Promise<string> {
  validateVaultCredentials(params.state.deviceId, params.recoveryCode);
  const { json } = await exportEncryptedVaultBackup<StoredAppState>({
    deviceId: params.state.deviceId,
    recoveryCode: params.recoveryCode,
    passphrase: params.passphrase?.trim() || undefined,
    payload: params.state,
  });
  return json;
}

/**
 * GET /api/vault uzerinden sifreli zarfi ceker ve yalnizca istemcide cozer.
 */
export async function fetchAndDecryptVault(params: {
  deviceId: string;
  recoveryCode: string;
  passphrase?: string;
}): Promise<StoredAppState> {
  validateVaultCredentials(params.deviceId, params.recoveryCode);

  const response = await fetch(`/api/vault?deviceId=${encodeURIComponent(params.deviceId)}`);
  const data = (await response.json().catch(() => ({}))) as {
    records?: VaultRecordRowResponse[];
    message?: string;
  };

  if (!response.ok) {
    throw new Error(data.message || "Şifreli kasa kaydı sunucudan okunamadı.");
  }

  const latest = data.records?.[0];
  if (!latest) {
    throw new Error("Bu cihaz kimliği için sunucuda şifreli kasa kaydı bulunamadı.");
  }

  const envelope: EncryptedEnvelopeV2 = {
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

  const kdfSecret = buildVaultKdfSecret(params.recoveryCode, params.passphrase?.trim() || undefined);
  return decryptVaultRecord<StoredAppState>(envelope, kdfSecret);
}

/**
 * Disa aktarilmis sifreli JSON yedek dosyasini istemcide dogrulayip cozer.
 */
export async function decryptUploadedBackup(params: {
  jsonText: string;
  recoveryCode: string;
  passphrase?: string;
}): Promise<StoredAppState> {
  if (!isValidRecoveryCode(params.recoveryCode)) {
    throw new Error("Kurtarma anahtari XXXX-XXXX-XXXX-XXXX biciminde olmalidir.");
  }
  const result = await importEncryptedVaultBackup<StoredAppState>(
    params.jsonText,
    params.recoveryCode,
    { passphrase: params.passphrase?.trim() || undefined },
  );
  return result.payload;
}
