"use client";

import type { VaultConflictInfo } from "@/components/privacy/VaultConflictBanner";
import { getDeviceVaultKey } from "@/components/privacy/vaultDeviceKeyStore";
import { VAULT_AUTH_REFRESH_MESSAGE } from "@/components/privacy/vaultRemoteEnvelope";
import {
  VAULT_SYNC_META_EVENT,
  VAULT_SYNC_META_STORAGE_KEY,
  dispatchVaultSyncMetaEvent,
  markVaultClean,
  markVaultDirty,
  notifyVaultMetaChanged,
  readVaultSyncMeta,
  recordVaultConflict,
  resolveVaultStorage,
  writeVaultSyncMeta,
  type StorageLike,
  type VaultSyncMeta,
} from "@/components/privacy/vaultSyncMeta";
import {
  inspectPlaintextLeakage,
  validateEncryptedEnvelope,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import { isValidDeviceId, isValidVaultAuthProof } from "@/core/finance/anonymousSession";

export const VAULT_OUTBOX_STORAGE_KEY = "kendi_rotan_vault_outbox_v1";

export {
  VAULT_SYNC_META_EVENT,
  VAULT_SYNC_META_STORAGE_KEY,
  dispatchVaultSyncMetaEvent,
  markVaultClean,
  markVaultDirty,
  readVaultSyncMeta,
  recordVaultConflict,
  writeVaultSyncMeta,
  type StorageLike,
  type VaultSyncMeta,
};

export interface QueuedVaultSyncItem {
  id: string;
  deviceId: string;
  envelope: EncryptedEnvelopeV2;
  expectedVersion: number;
  queuedAtIso: string;
  vaultTag: string;
}

export type FlushQueuedVaultSyncResult =
  | { status: "empty" }
  | { status: "offline"; item: QueuedVaultSyncItem }
  | {
      status: "synced";
      vaultVersion: number;
      vaultDeviceId: string;
      item: QueuedVaultSyncItem;
      message: string;
    }
  | { status: "conflict"; conflict: VaultConflictInfo; item: QueuedVaultSyncItem }
  | { status: "deferred"; item: QueuedVaultSyncItem; message: string };

function parseQueuedItem(raw: unknown): QueuedVaultSyncItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== "string" ||
    typeof obj.deviceId !== "string" ||
    !isValidDeviceId(obj.deviceId) ||
    typeof obj.expectedVersion !== "number" ||
    !Number.isInteger(obj.expectedVersion) ||
    obj.expectedVersion < 0 ||
    typeof obj.queuedAtIso !== "string" ||
    typeof obj.vaultTag !== "string"
  ) {
    return null;
  }
  try {
    const envelope = validateEncryptedEnvelope(obj.envelope);
    const leakage = inspectPlaintextLeakage({
      deviceId: obj.deviceId,
      envelope,
      expectedVersion: obj.expectedVersion,
    });
    if (!leakage.clean) return null;
    return {
      id: obj.id,
      deviceId: obj.deviceId.toLowerCase(),
      envelope,
      expectedVersion: obj.expectedVersion,
      queuedAtIso: obj.queuedAtIso,
      vaultTag: obj.vaultTag,
    };
  } catch {
    return null;
  }
}

export function readVaultOutbox(storageOverride?: StorageLike): QueuedVaultSyncItem[] {
  const storage = resolveVaultStorage(storageOverride);
  if (!storage) return [];
  try {
    const raw = storage.getItem(VAULT_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    let hadLegacyProof = false;
    const items = parsed
      .map((entry) => {
        if (entry && typeof entry === "object" && "authProof" in entry) {
          hadLegacyProof = true;
        }
        return parseQueuedItem(entry);
      })
      .filter((entry): entry is QueuedVaultSyncItem => entry !== null);

    if (hadLegacyProof) {
      try {
        if (items.length === 0) {
          storage.removeItem(VAULT_OUTBOX_STORAGE_KEY);
        } else {
          storage.setItem(VAULT_OUTBOX_STORAGE_KEY, JSON.stringify(items));
        }
      } catch {
        // Sessizce devam et.
      }
    }
    return items;
  } catch {
    return [];
  }
}

/**
 * Zero-Knowledge Poka-Yoke: Yalnizca plaintext sizintisi olmayan dogrulanmis
 * sifreli zarflari kuyruga alir. Ayni deviceId icin yalnizca en guncel tek zarf tutulur.
 * authProof degeri ASLA localStorage'a yazilmaz.
 */
export function enqueueVaultSyncItem(
  input: {
    deviceId: string;
    envelope: EncryptedEnvelopeV2;
    expectedVersion: number;
    queuedAtIso?: string;
    authProof?: string;
  },
  storageOverride?: StorageLike,
): QueuedVaultSyncItem {
  const normalizedDeviceId = input.deviceId.trim().toLowerCase();
  if (!isValidDeviceId(normalizedDeviceId)) {
    throw new Error("Çevrimdışı kuyruk için geçerli UUID cihaz kimliği zorunludur.");
  }
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) {
    throw new Error("Çevrimdışı kuyruk için expectedVersion 0 veya pozitif tamsayı olmalıdır.");
  }

  const envelope = validateEncryptedEnvelope(input.envelope);
  const leakage = inspectPlaintextLeakage({
    deviceId: normalizedDeviceId,
    envelope,
    expectedVersion: input.expectedVersion,
  });
  if (!leakage.clean) {
    throw new Error(
      `Zero-Knowledge ihlali engellendi: ${[...leakage.financialFields, ...leakage.secretFields].join(", ")}`,
    );
  }

  const item: QueuedVaultSyncItem = {
    id: `vq-${Date.now().toString(36)}-${normalizedDeviceId.slice(0, 6)}`,
    deviceId: normalizedDeviceId,
    envelope,
    expectedVersion: input.expectedVersion,
    queuedAtIso: input.queuedAtIso ?? new Date().toISOString(),
    vaultTag: `#${normalizedDeviceId.slice(0, 4).toUpperCase()}`,
  };

  const storage = resolveVaultStorage(storageOverride);
  if (storage) {
    const existing = readVaultOutbox(storage).filter(
      (entry) => entry.deviceId !== normalizedDeviceId,
    );
    const next = [...existing, item];
    try {
      storage.setItem(VAULT_OUTBOX_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Depolama kotasi dolduysa sessizce devam et.
    }
    notifyVaultMetaChanged(!storageOverride);
  }

  return item;
}

export function clearVaultOutbox(deviceId?: string, storageOverride?: StorageLike): void {
  const storage = resolveVaultStorage(storageOverride);
  if (!storage) {
    return;
  }
  const normalized = deviceId?.trim().toLowerCase();
  try {
    if (!normalized) {
      storage.removeItem(VAULT_OUTBOX_STORAGE_KEY);
    } else {
      const remaining = readVaultOutbox(storage).filter((entry) => entry.deviceId !== normalized);
      if (remaining.length === 0) {
        storage.removeItem(VAULT_OUTBOX_STORAGE_KEY);
      } else {
        storage.setItem(VAULT_OUTBOX_STORAGE_KEY, JSON.stringify(remaining));
      }
    }
  } catch {
    // Sessizce devam et.
  }
  notifyVaultMetaChanged(!storageOverride);
}

async function resolveFlushAuthProof(
  deviceId: string,
  options?: {
    authProof?: string;
    resolveAuthProof?: (deviceId: string) => Promise<string | undefined> | string | undefined;
  },
): Promise<string | undefined> {
  const explicit = options?.authProof?.trim().toLowerCase();
  if (explicit && isValidVaultAuthProof(explicit)) {
    return explicit;
  }
  if (options?.resolveAuthProof) {
    const dynamicProof = (await options.resolveAuthProof(deviceId))?.trim().toLowerCase();
    if (dynamicProof && isValidVaultAuthProof(dynamicProof)) {
      return dynamicProof;
    }
  }
  const keyRecord = await getDeviceVaultKey(deviceId).catch(() => null);
  const storedProof = keyRecord?.authProof?.trim().toLowerCase();
  return storedProof && isValidVaultAuthProof(storedProof) ? storedProof : undefined;
}

/**
 * Kuyruktaki en guncel sifreli zarfi POST /api/vault ucuna gonderir.
 * X-Vault-Proof degerini yalnizca bellek/cagirandan veya IndexedDB cihaz anahtarindan okur.
 * 409 Conflict durumunda sunucuyu asla ezmez; kuyrugu temizleyip cakismayi kaydeder.
 */
export async function flushQueuedVaultSync(options?: {
  storage?: StorageLike;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
  authProof?: string;
  resolveAuthProof?: (deviceId: string) => Promise<string | undefined> | string | undefined;
}): Promise<FlushQueuedVaultSyncResult> {
  const items = readVaultOutbox(options?.storage);
  if (items.length === 0) {
    return { status: "empty" };
  }
  const item = items[items.length - 1]!;

  const online =
    options?.isOnline ?? (typeof navigator === "undefined" ? true : navigator.onLine !== false);
  if (!online) {
    return { status: "offline", item };
  }

  const requestBody = {
    deviceId: item.deviceId,
    envelope: item.envelope,
    expectedVersion: item.expectedVersion,
  };
  const leakage = inspectPlaintextLeakage(requestBody);
  if (!leakage.clean) {
    clearVaultOutbox(item.deviceId, options?.storage);
    throw new Error(
      `Zero-Knowledge ihlali engellendi: ${[...leakage.financialFields, ...leakage.secretFields].join(", ")}`,
    );
  }

  const authProof = await resolveFlushAuthProof(item.deviceId, options);
  const fetcher = options?.fetchImpl ?? fetch;
  let response: Response;
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    };
    if (authProof) {
      headers["X-Vault-Proof"] = authProof;
    }
    response = await fetcher("/api/vault", {
      method: "POST",
      cache: "no-store",
      headers,
      body: JSON.stringify(requestBody),
    });
  } catch {
    return {
      status: "deferred",
      item,
      message:
        "Bağlantı şu an kurulamadı. Şifreli kasa çevrimdışı kuyrukta güvenle saklanıyor; internet gelince tekrar gönderilecek.",
    };
  }

  const data = (await response.json().catch(() => ({}))) as {
    vaultVersion?: number;
    currentVersion?: number;
    expectedVersion?: number;
    error?: string;
    message?: string;
  };

  if (response.ok) {
    const nextVersion =
      typeof data.vaultVersion === "number" ? data.vaultVersion : item.expectedVersion + 1;
    clearVaultOutbox(item.deviceId, options?.storage);
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true }, options?.storage);
    return {
      status: "synced",
      vaultVersion: nextVersion,
      vaultDeviceId: item.deviceId,
      item,
      message: `Çevrimdışı kuyruktaki şifreli kasa Zero-Knowledge olarak sunucuya senkronize edildi (Sürüm v${nextVersion}).`,
    };
  }

  if (response.status === 401 || data.error === "UNAUTHORIZED_VAULT_ACCESS") {
    return {
      status: "deferred",
      item,
      message: VAULT_AUTH_REFRESH_MESSAGE,
    };
  }

  if (response.status === 409 || data.error === "VAULT_VERSION_CONFLICT") {
    const conflict: VaultConflictInfo = {
      currentVersion:
        typeof data.currentVersion === "number" ? data.currentVersion : item.expectedVersion + 1,
      expectedVersion:
        typeof data.expectedVersion === "number" ? data.expectedVersion : item.expectedVersion,
      message:
        data.message ||
        "Kasa başka bir cihazda güncellenmiş. Mevcut verileri ezmemek için önce sunucudaki güncel kasayı yenileyin veya birleştirin.",
    };
    clearVaultOutbox(item.deviceId, options?.storage);
    recordVaultConflict(conflict, options?.storage);
    return { status: "conflict", conflict, item };
  }

  return {
    status: "deferred",
    item,
    message:
      data.message ||
      "Sunucu geçici olarak yanıt veremedi. Şifreli kasa çevrimdışı kuyrukta güvenle saklanıyor.",
  };
}
