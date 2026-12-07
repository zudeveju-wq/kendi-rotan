"use client";

import {
  deriveVaultAuthProof,
  deriveVaultDeviceId,
  isValidDeviceId,
  isValidRecoveryCode,
  isValidVaultAuthProof,
} from "@/core/finance/anonymousSession";
import { clearDeviceVaultKey, getDeviceVaultKey } from "./vaultDeviceKeyStore";
import { clearVaultOutbox, recordVaultConflict } from "./vaultOfflineQueue";

export interface DeleteCloudVaultParams {
  deviceId?: string;
  recoveryCode?: string;
  authProof?: string;
  fetchImpl?: typeof fetch;
}

export interface DeleteCloudVaultResult {
  deleted: true;
  deviceId: string;
  deletedRecords: number;
  message: string;
}

interface ResolvedCloudDeleteCredentials {
  deviceId: string;
  authProof: string;
}

/**
 * Verilen kurtarma kodu, acik authProof veya cihazdaki IndexedDB anahtar kaydindan
 * bulut kasasini silmek icin gereken (deviceId, authProof) ciftini cozer.
 */
export async function resolveCloudVaultDeleteCredentials(params: {
  deviceId?: string;
  recoveryCode?: string;
  authProof?: string;
}): Promise<ResolvedCloudDeleteCredentials | null> {
  const trimmedCode = params.recoveryCode?.trim() ?? "";
  const explicitDeviceId = params.deviceId?.trim().toLowerCase() || "";
  const explicitProof = params.authProof?.trim().toLowerCase() || "";

  if (trimmedCode.length > 0) {
    if (!isValidRecoveryCode(trimmedCode)) {
      throw new Error("Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.");
    }
    const targetDeviceId = explicitDeviceId || deriveVaultDeviceId(trimmedCode);
    const proof = explicitProof || deriveVaultAuthProof(trimmedCode);
    if (!isValidDeviceId(targetDeviceId) || !isValidVaultAuthProof(proof)) {
      return null;
    }
    return { deviceId: targetDeviceId, authProof: proof };
  }

  if (explicitProof && isValidVaultAuthProof(explicitProof) && isValidDeviceId(explicitDeviceId)) {
    return { deviceId: explicitDeviceId, authProof: explicitProof };
  }

  const keyRecord = await getDeviceVaultKey(explicitDeviceId || undefined);
  if (keyRecord && keyRecord.authProof && isValidVaultAuthProof(keyRecord.authProof)) {
    const targetDeviceId = explicitDeviceId || keyRecord.vaultId;
    if (isValidDeviceId(targetDeviceId)) {
      return { deviceId: targetDeviceId, authProof: keyRecord.authProof };
    }
  }

  return null;
}

/**
 * DELETE /api/vault?deviceId=<uuid> uzerinden sunucudaki sifreli bulut kasasini kalici olarak siler.
 * Basari halinde cihazdaki IndexedDB anahtarini ve cevrimdisi senkron kuyrugunu temizler.
 */
export async function deleteCloudVault(
  params: DeleteCloudVaultParams,
): Promise<DeleteCloudVaultResult> {
  const credentials = await resolveCloudVaultDeleteCredentials(params);
  if (!credentials) {
    throw new Error(
      "Bulut kasasını silmek için aktif bir cihaz anahtarı veya geçerli XXXX-XXXX-XXXX-XXXX kasa anahtarı gereklidir.",
    );
  }

  const fetcher = params.fetchImpl ?? fetch;
  const response = await fetcher(
    `/api/vault?deviceId=${encodeURIComponent(credentials.deviceId)}`,
    {
      method: "DELETE",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-store",
        "X-Vault-Proof": credentials.authProof,
      },
    },
  );

  const data = (await response.json().catch(() => ({}))) as {
    deleted?: boolean;
    deviceId?: string;
    deletedRecords?: number;
    error?: string;
    message?: string;
  };

  if (!response.ok) {
    if (response.status === 401 || data.error === "UNAUTHORIZED_VAULT_ACCESS") {
      throw new Error(
        data.message ||
          "Bulut kasası silme yetkisi doğrulanamadı. Kasa anahtarınızı kontrol edip tekrar deneyin.",
      );
    }
    throw new Error(data.message || "Bulut kasası sunucudan silinemedi.");
  }

  await clearDeviceVaultKey(credentials.deviceId);
  clearVaultOutbox(credentials.deviceId);
  recordVaultConflict(null);

  const deletedRecords =
    typeof data.deletedRecords === "number" && Number.isInteger(data.deletedRecords) && data.deletedRecords > 0
      ? data.deletedRecords
      : 0;

  return {
    deleted: true,
    deviceId: credentials.deviceId,
    deletedRecords,
    message:
      deletedRecords > 0
        ? "Buluttaki şifreli kasa kaydınız kalıcı olarak silindi ve bu cihazdaki kasa anahtarı temizlendi."
        : "Sunucuda silinecek şifreli bulut kasası kaydı bulunamadı; bu cihazdaki kasa anahtarı ve kuyruk temizlendi.",
  };
}
