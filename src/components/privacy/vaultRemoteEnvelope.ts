"use client";

import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import type { DeviceVaultKeyRecord } from "@/components/privacy/vaultDeviceKeyStore";
import {
  VaultCryptoError,
  decryptWithKey,
  type Argon2idParams,
  type EncryptedEnvelopeV2,
  type PqKemExtension,
  type VaultRecordType,
} from "@/core/crypto";

export interface VaultRecordRowResponse {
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

export type RemoteVaultDecryptOutcome =
  | {
      ok: true;
      serverVersion: number;
      envelope: EncryptedEnvelopeV2;
      state: StoredAppState;
    }
  | { ok: false; kind: "passphrase_required"; serverVersion: number; message: string }
  | { ok: false; kind: "error"; message: string };

export function parseServerVaultEnvelope(latest: VaultRecordRowResponse): EncryptedEnvelopeV2 | null {
  try {
    return {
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
    return null;
  }
}

export const VAULT_AUTH_REFRESH_MESSAGE =
  "Kasa erişim kanıtı güncellenmeli — TR & Gizlilik sekmesinden kasa anahtarınızla bir kez yeniden doğrulayın.";

export async function fetchRemoteVaultRow(
  vaultId: string,
  fetcher: typeof fetch,
  authProof?: string,
): Promise<
  | { ok: true; latest: VaultRecordRowResponse | null }
  | { ok: false; unauthorized?: boolean; message: string }
> {
  let response: Response;
  try {
    const headers: Record<string, string> = {};
    if (authProof) {
      headers["X-Vault-Proof"] = authProof;
    }
    response = await fetcher(
      `/api/vault?deviceId=${encodeURIComponent(vaultId)}&t=${Date.now()}`,
      { cache: "no-store", headers },
    );
  } catch {
    return { ok: false, message: "Sunucuya erişilemedi." };
  }
  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.status === 401 || errData.error === "UNAUTHORIZED_VAULT_ACCESS") {
      return {
        ok: false,
        unauthorized: true,
        message: VAULT_AUTH_REFRESH_MESSAGE,
      };
    }
    return { ok: false, message: "Kasa sürüm kontrolü başarısız oldu." };
  }
  const data = (await response.json().catch(() => ({}))) as {
    records?: VaultRecordRowResponse[];
  };
  return { ok: true, latest: data.records?.[0] ?? null };
}

export async function decryptRemoteVaultRow(
  latest: VaultRecordRowResponse,
  keyRecord: DeviceVaultKeyRecord,
): Promise<RemoteVaultDecryptOutcome> {
  const serverVersion =
    typeof latest.vault_version === "number" && Number.isInteger(latest.vault_version)
      ? latest.vault_version
      : 1;
  const envelope = parseServerVaultEnvelope(latest);
  if (!envelope) {
    return { ok: false, kind: "error", message: "Sunucudan gelen şifreli zarf ayrıştırılamadı." };
  }
  try {
    const decrypted = await decryptWithKey<StoredAppState>(envelope, keyRecord.key, {
      expectedSalt: keyRecord.kdfSalt,
    });
    return {
      ok: true,
      serverVersion,
      envelope,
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
        ok: false,
        kind: "passphrase_required",
        serverVersion,
        message:
          "Sunucudaki yeni kasa sürümü farklı bir salt ile şifrelenmiş. Otomatik senkronun sürmesi için kasa anahtarınızı bir kez girin.",
      };
    }
    return { ok: false, kind: "error", message: "Sunucudaki kasa çözülemedi." };
  }
}
