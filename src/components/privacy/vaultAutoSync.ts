"use client";

import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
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
  VAULT_AUTH_REFRESH_MESSAGE,
  decryptRemoteVaultRow,
  fetchRemoteVaultRow,
} from "@/components/privacy/vaultRemoteEnvelope";
import {
  encryptWithKey,
  inspectPlaintextLeakage,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";

export const AUTO_PUSH_DEBOUNCE_MS = 1500;
export const AUTO_PULL_THROTTLE_MS = 20_000;
const MAX_CONFLICT_RETRIES = 2;

export type AutoSyncResolutionKind = "direct" | "auto_pulled" | "auto_merged";

export type AutoPushVaultResult =
  | {
      status: "synced";
      vaultVersion: number;
      vaultDeviceId: string;
      envelope: EncryptedEnvelopeV2;
      mergedState?: StoredAppState;
      resolution?: AutoSyncResolutionKind;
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
      status: "passphrase_required";
      serverVersion: number;
      message: string;
    }
  | {
      status: "auth_required";
      message: string;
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
      resolution?: Exclude<AutoSyncResolutionKind, "direct">;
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
      status: "auth_required";
      message: string;
    }
  | {
      status: "error";
      message: string;
    };

/**
 * Cihazdaki disa aktarilamaz CryptoKey ile guncel durumu sifrelenmis zarfa donusturur
 * ve /api/vault ucuna expectedVersion ile sessizce gonderir.
 * 409 Conflict'te once uzaktaki guncel kasayi cekip cozer (Adim 1), iki tarafta degisiklik
 * varsa deterministik birlestirip yeni surumle gonderir (Adim 2).
 */
export async function autoPushVaultWithDeviceKey(params: {
  state: StoredAppState;
  keyRecord: DeviceVaultKeyRecord;
  expectedVersion?: number;
  isLocalDirty?: boolean;
  autoResolveConflict?: boolean;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
  storage?: StorageLike;
}): Promise<AutoPushVaultResult> {
  const { keyRecord } = params;
  const online =
    params.isOnline ?? (typeof navigator === "undefined" ? true : navigator.onLine !== false);
  const fetcher = params.fetchImpl ?? fetch;

  let currentState = params.state;
  let expectedVersion = params.expectedVersion ?? currentState.vaultVersion ?? 0;
  let resolution: AutoSyncResolutionKind = "direct";

  for (let attempt = 0; attempt <= MAX_CONFLICT_RETRIES; attempt += 1) {
    const envelope = await encryptWithKey(currentState, keyRecord.key, {
      salt: keyRecord.kdfSalt,
      kdfParams: keyRecord.kdfParams,
      recordType: "full_vault",
      keyVersion: keyRecord.keyVersion,
    });
    const requestBody = { deviceId: keyRecord.vaultId, envelope, expectedVersion };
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
      return { status: "queued", vaultVersion: expectedVersion, vaultDeviceId: keyRecord.vaultId, envelope };
    };
    if (!online) return queueOffline();

    let response: Response;
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      };
      if (keyRecord.authProof) {
        headers["X-Vault-Proof"] = keyRecord.authProof;
      }
      response = await fetcher("/api/vault", {
        method: "POST",
        cache: "no-store",
        headers,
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

    if (response.ok) {
      const nextVersion = typeof data.vaultVersion === "number" ? data.vaultVersion : expectedVersion + 1;
      clearVaultOutbox(keyRecord.vaultId, params.storage);
      markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true }, params.storage);
      return {
        status: "synced",
        vaultVersion: nextVersion,
        vaultDeviceId: keyRecord.vaultId,
        envelope,
        ...(resolution !== "direct"
          ? { mergedState: { ...currentState, vaultVersion: nextVersion, syncedVaultDeviceId: keyRecord.vaultId } }
          : {}),
        resolution,
      };
    }

    if (response.status === 401 || data.error === "UNAUTHORIZED_VAULT_ACCESS") {
      clearVaultOutbox(keyRecord.vaultId, params.storage);
      return {
        status: "auth_required",
        message: VAULT_AUTH_REFRESH_MESSAGE,
      };
    }

    if (response.status === 409 || data.error === "VAULT_VERSION_CONFLICT") {
      const conflict: VaultConflictInfo = {
        currentVersion: typeof data.currentVersion === "number" ? data.currentVersion : expectedVersion + 1,
        expectedVersion: typeof data.expectedVersion === "number" ? data.expectedVersion : expectedVersion,
        message:
          data.message ||
          "Kasa başka bir cihazda güncellenmiş. Mevcut verileri ezmemek için Buluttakini Al veya Bendekini Gönder seçeneğini kullanın.",
      };
      const recordAndReturnConflict = (): AutoPushVaultResult => {
        clearVaultOutbox(keyRecord.vaultId, params.storage);
        recordVaultConflict(conflict, params.storage);
        return { status: "conflict", conflict };
      };
      if (params.autoResolveConflict === false || attempt >= MAX_CONFLICT_RETRIES) {
        return recordAndReturnConflict();
      }
      const fetched = await fetchRemoteVaultRow(keyRecord.vaultId, fetcher, keyRecord.authProof);
      if (!fetched.ok) {
        if (fetched.unauthorized) {
          clearVaultOutbox(keyRecord.vaultId, params.storage);
          return { status: "auth_required", message: VAULT_AUTH_REFRESH_MESSAGE };
        }
        return recordAndReturnConflict();
      }
      if (!fetched.latest) return recordAndReturnConflict();

      const decryptedRemote = await decryptRemoteVaultRow(fetched.latest, keyRecord);
      if (!decryptedRemote.ok) {
        if (decryptedRemote.kind === "passphrase_required") {
          clearVaultOutbox(keyRecord.vaultId, params.storage);
          return {
            status: "passphrase_required",
            serverVersion: decryptedRemote.serverVersion,
            message: decryptedRemote.message,
          };
        }
        return recordAndReturnConflict();
      }

      const merged = mergeVaultStatesDeterministically(currentState, decryptedRemote.state, {
        isLocalDirty: params.isLocalDirty ?? true,
      });
      if (merged.strategy === "remote_adopted") {
        clearVaultOutbox(keyRecord.vaultId, params.storage);
        markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true }, params.storage);
        return {
          status: "synced",
          vaultVersion: decryptedRemote.serverVersion,
          vaultDeviceId: keyRecord.vaultId,
          envelope: decryptedRemote.envelope,
          mergedState: merged.state,
          resolution: "auto_pulled",
        };
      }
      currentState = {
        ...merged.state,
        vaultVersion: decryptedRemote.serverVersion,
        syncedVaultDeviceId: keyRecord.vaultId,
      };
      expectedVersion = decryptedRemote.serverVersion;
      resolution = "auto_merged";
      continue;
    }

    return {
      status: "deferred",
      message: data.message || "Otomatik senkron geçici olarak ertelendi.",
    };
  }

  return { status: "deferred", message: "Otomatik senkron geçici olarak ertelendi." };
}

/**
 * Sunucudaki /api/vault surumunu kontrol eder.
 * serverVersion > localVersion ise Adim 1'de uzaktan kasayi cozer; yerelde degisiklik ve
 * localState varsa Adim 2'de deterministik birlestirip yeni surumle otomatik gonderir.
 */
export async function autoPullVaultWithDeviceKey(params: {
  localVersion: number;
  isLocalDirty: boolean;
  localState?: StoredAppState;
  keyRecord: DeviceVaultKeyRecord;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
  storage?: StorageLike;
}): Promise<AutoPullVaultResult> {
  const { localVersion, keyRecord } = params;
  const online =
    params.isOnline ?? (typeof navigator === "undefined" ? true : navigator.onLine !== false);
  if (!online) return { status: "offline" };

  const fetcher = params.fetchImpl ?? fetch;
  const fetched = await fetchRemoteVaultRow(keyRecord.vaultId, fetcher, keyRecord.authProof);
  if (!fetched.ok) {
    if (fetched.unauthorized) {
      return { status: "auth_required", message: VAULT_AUTH_REFRESH_MESSAGE };
    }
    return { status: "error", message: fetched.message };
  }
  if (!fetched.latest) return { status: "up_to_date", serverVersion: 0 };

  const serverVersion =
    typeof fetched.latest.vault_version === "number" && Number.isInteger(fetched.latest.vault_version)
      ? fetched.latest.vault_version
      : 1;
  if (serverVersion <= localVersion) {
    return { status: "up_to_date", serverVersion };
  }

  const hasQueuedChanges = readVaultOutbox(params.storage).some(
    (item) => item.deviceId === keyRecord.vaultId,
  );
  const needsMerge = params.isLocalDirty || hasQueuedChanges;
  if (needsMerge && !params.localState) {
    const conflict: VaultConflictInfo = {
      currentVersion: serverVersion,
      expectedVersion: localVersion,
      message:
        "Sunucuda daha güncel bir kasa sürümü bulundu ve bu cihazda henüz gönderilmemiş değişiklikler var. Veri kaybını önlemek için seçim yapın.",
    };
    recordVaultConflict(conflict, params.storage);
    return { status: "conflict", conflict };
  }

  const decryptedRemote = await decryptRemoteVaultRow(fetched.latest, keyRecord);
  if (!decryptedRemote.ok) {
    return decryptedRemote.kind === "passphrase_required"
      ? { status: "passphrase_required", serverVersion: decryptedRemote.serverVersion, message: decryptedRemote.message }
      : { status: "error", message: decryptedRemote.message };
  }

  if (!needsMerge) {
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true }, params.storage);
    return {
      status: "pulled",
      serverVersion: decryptedRemote.serverVersion,
      vaultDeviceId: keyRecord.vaultId,
      state: decryptedRemote.state,
      resolution: "auto_pulled",
    };
  }

  const merged = mergeVaultStatesDeterministically(params.localState!, decryptedRemote.state, {
    isLocalDirty: true,
  });
  if (merged.strategy === "remote_adopted") {
    clearVaultOutbox(keyRecord.vaultId, params.storage);
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true }, params.storage);
    return {
      status: "pulled",
      serverVersion: decryptedRemote.serverVersion,
      vaultDeviceId: keyRecord.vaultId,
      state: merged.state,
      resolution: "auto_pulled",
    };
  }

  const pushResult = await autoPushVaultWithDeviceKey({
    state: merged.state,
    keyRecord,
    expectedVersion: decryptedRemote.serverVersion,
    isLocalDirty: true,
    isOnline: online,
    fetchImpl: fetcher,
    storage: params.storage,
  });
  if (pushResult.status === "synced") {
    return {
      status: "pulled",
      serverVersion: pushResult.vaultVersion,
      vaultDeviceId: keyRecord.vaultId,
      state: pushResult.mergedState ?? {
        ...merged.state,
        vaultVersion: pushResult.vaultVersion,
        syncedVaultDeviceId: keyRecord.vaultId,
      },
      resolution: "auto_merged",
    };
  }
  if (pushResult.status === "passphrase_required") return pushResult;
  if (pushResult.status === "auth_required") return pushResult;
  if (pushResult.status === "conflict") return pushResult;
  return {
    status: "pulled",
    serverVersion: decryptedRemote.serverVersion,
    vaultDeviceId: keyRecord.vaultId,
    state: merged.state,
    resolution: "auto_merged",
  };
}
