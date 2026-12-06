"use client";

import { publishCrossTabMessage } from "@/components/dashboard/crossTabSync";
import type { VaultConflictInfo } from "@/components/privacy/VaultConflictBanner";
import {
  inspectPlaintextLeakage,
  validateEncryptedEnvelope,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import { isValidDeviceId } from "@/core/finance/anonymousSession";

export const VAULT_OUTBOX_STORAGE_KEY = "kendi_rotan_vault_outbox_v1";
export const VAULT_SYNC_META_STORAGE_KEY = "kendi_rotan_vault_sync_meta_v1";
export const VAULT_SYNC_META_EVENT = "kendi-rotan:vault-sync-meta";

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface QueuedVaultSyncItem {
  id: string;
  deviceId: string;
  envelope: EncryptedEnvelopeV2;
  expectedVersion: number;
  queuedAtIso: string;
  vaultTag: string;
  authProof?: string;
}

export interface VaultSyncMeta {
  dirty: boolean;
  lastSyncedAtIso: string | null;
  lastConflict: VaultConflictInfo | null;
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

const DEFAULT_SYNC_META: VaultSyncMeta = {
  dirty: false,
  lastSyncedAtIso: null,
  lastConflict: null,
};

function resolveStorage(override?: StorageLike): StorageLike | null {
  if (override) return override;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function dispatchVaultSyncMetaEvent(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(VAULT_SYNC_META_EVENT));
  }
}

function notifyVaultMetaChanged(shouldBroadcast: boolean): void {
  dispatchVaultSyncMetaEvent();
  if (shouldBroadcast) publishCrossTabMessage("VAULT_META_UPDATED");
}

function isValidConflict(raw: unknown): raw is VaultConflictInfo {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.currentVersion === "number" &&
    Number.isInteger(obj.currentVersion) &&
    obj.currentVersion >= 0 &&
    typeof obj.expectedVersion === "number" &&
    Number.isInteger(obj.expectedVersion) &&
    obj.expectedVersion >= 0 &&
    typeof obj.message === "string"
  );
}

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
  const storage = resolveStorage(storageOverride);
  if (!storage) return [];
  try {
    const raw = storage.getItem(VAULT_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => parseQueuedItem(entry))
      .filter((entry): entry is QueuedVaultSyncItem => entry !== null);
  } catch {
    return [];
  }
}

/**
 * Zero-Knowledge Poka-Yoke: Yalnizca plaintext sizintisi olmayan dogrulanmis
 * sifreli zarflari kuyruga alir. Ayni deviceId icin yalnizca en guncel tek zarf tutulur.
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
    ...(input.authProof ? { authProof: input.authProof } : {}),
  };

  const storage = resolveStorage(storageOverride);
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
  const storage = resolveStorage(storageOverride);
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

export function readVaultSyncMeta(storageOverride?: StorageLike): VaultSyncMeta {
  const storage = resolveStorage(storageOverride);
  if (!storage) return { ...DEFAULT_SYNC_META };
  try {
    const raw = storage.getItem(VAULT_SYNC_META_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SYNC_META };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      dirty: parsed.dirty === true,
      lastSyncedAtIso: typeof parsed.lastSyncedAtIso === "string" ? parsed.lastSyncedAtIso : null,
      lastConflict: isValidConflict(parsed.lastConflict) ? parsed.lastConflict : null,
    };
  } catch {
    return { ...DEFAULT_SYNC_META };
  }
}

export function writeVaultSyncMeta(meta: VaultSyncMeta, storageOverride?: StorageLike): void {
  const storage = resolveStorage(storageOverride);
  if (!storage) return;
  const sanitized: VaultSyncMeta = {
    dirty: Boolean(meta.dirty),
    lastSyncedAtIso: typeof meta.lastSyncedAtIso === "string" ? meta.lastSyncedAtIso : null,
    lastConflict: isValidConflict(meta.lastConflict) ? meta.lastConflict : null,
  };
  try {
    storage.setItem(VAULT_SYNC_META_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Sessizce devam et.
  }
  notifyVaultMetaChanged(!storageOverride);
}

export function markVaultDirty(storageOverride?: StorageLike): void {
  const current = readVaultSyncMeta(storageOverride);
  if (!current.dirty) writeVaultSyncMeta({ ...current, dirty: true }, storageOverride);
}

export function markVaultClean(
  options?: { syncedAtIso?: string | null; clearConflict?: boolean },
  storageOverride?: StorageLike,
): void {
  const current = readVaultSyncMeta(storageOverride);
  writeVaultSyncMeta(
    {
      dirty: false,
      lastSyncedAtIso: options?.syncedAtIso !== undefined ? options.syncedAtIso : current.lastSyncedAtIso,
      lastConflict: options?.clearConflict === false ? current.lastConflict : null,
    },
    storageOverride,
  );
}

export function recordVaultConflict(
  conflict: VaultConflictInfo | null,
  storageOverride?: StorageLike,
): void {
  const current = readVaultSyncMeta(storageOverride);
  writeVaultSyncMeta({ ...current, lastConflict: conflict }, storageOverride);
}

/**
 * Kuyruktaki en guncel sifreli zarfi POST /api/vault ucuna gonderir.
 * 409 Conflict durumunda sunucuyu asla ezmez; kuyrugu temizleyip cakismayi kaydeder.
 */
export async function flushQueuedVaultSync(options?: {
  storage?: StorageLike;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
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

  const fetcher = options?.fetchImpl ?? fetch;
  let response: Response;
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    };
    if (item.authProof) {
      headers["X-Vault-Proof"] = item.authProof;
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
