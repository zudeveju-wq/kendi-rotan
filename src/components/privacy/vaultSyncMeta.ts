"use client";

import { publishCrossTabMessage } from "@/components/dashboard/crossTabSync";
import type { VaultConflictInfo } from "@/components/privacy/VaultConflictBanner";

export const VAULT_SYNC_META_STORAGE_KEY = "kendi_rotan_vault_sync_meta_v1";
export const VAULT_SYNC_META_EVENT = "kendi-rotan:vault-sync-meta";

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface VaultSyncMeta {
  dirty: boolean;
  lastSyncedAtIso: string | null;
  lastConflict: VaultConflictInfo | null;
}

const DEFAULT_SYNC_META: VaultSyncMeta = {
  dirty: false,
  lastSyncedAtIso: null,
  lastConflict: null,
};

export function resolveVaultStorage(override?: StorageLike): StorageLike | null {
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

export function notifyVaultMetaChanged(shouldBroadcast: boolean): void {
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

export function readVaultSyncMeta(storageOverride?: StorageLike): VaultSyncMeta {
  const storage = resolveVaultStorage(storageOverride);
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
  const storage = resolveVaultStorage(storageOverride);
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
