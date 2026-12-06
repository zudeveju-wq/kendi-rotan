"use client";

import {
  DEFAULT_ARGON2ID_PARAMS,
  base64ToBytes,
  bytesToBase64,
  deriveNonExtractableVaultKey,
  randomBytes,
  validateArgon2idParams,
  type Argon2idParams,
} from "@/core/crypto";
import {
  deriveVaultAuthProof,
  isValidDeviceId,
  isValidRecoveryCode,
  normalizeRecoveryCode,
} from "@/core/finance/anonymousSession";

export const VAULT_KEY_DB_NAME = "kendi_rotan_vault_keys";
export const VAULT_KEY_STORE_NAME = "keys";
export const VAULT_KEY_DB_VERSION = 1;
export const VAULT_AUTOSYNC_PREF_KEY = "kendi_rotan_vault_autosync_enabled";
export const VAULT_DEVICE_KEY_CHANGED_EVENT = "kendi-rotan:vault-device-key-changed";

export interface DeviceVaultKeyRecord {
  vaultId: string;
  kdfSalt: string;
  kdfParams: Argon2idParams;
  key: CryptoKey;
  keyVersion: number;
  updatedAtIso: string;
  authProof?: string;
}

export interface StoragePrefLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

const memoryFallbackStore = new Map<string, DeviceVaultKeyRecord>();

function dispatchDeviceKeyChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(VAULT_DEVICE_KEY_CHANGED_EVENT));
  }
}

function getIndexedDbFactory(): IDBFactory | null {
  if (typeof globalThis === "undefined" || !("indexedDB" in globalThis)) {
    return null;
  }
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

function openVaultKeyDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDbFactory();
  if (!idb) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = idb.open(VAULT_KEY_DB_NAME, VAULT_KEY_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(VAULT_KEY_STORE_NAME)) {
          db.createObjectStore(VAULT_KEY_STORE_NAME, { keyPath: "vaultId" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function isValidDeviceKeyRecord(raw: unknown): raw is DeviceVaultKeyRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.vaultId !== "string" || !isValidDeviceId(rec.vaultId)) return false;
  if (typeof rec.kdfSalt !== "string" || rec.kdfSalt.length === 0) return false;
  if (typeof rec.keyVersion !== "number" || !Number.isInteger(rec.keyVersion) || rec.keyVersion < 1) {
    return false;
  }
  if (typeof rec.updatedAtIso !== "string") return false;
  const key = rec.key as CryptoKey | undefined;
  if (
    !key ||
    typeof key !== "object" ||
    key.type !== "secret" ||
    key.extractable !== false ||
    key.algorithm?.name !== "AES-GCM"
  ) {
    return false;
  }
  try {
    validateArgon2idParams(rec.kdfParams as Argon2idParams);
    return base64ToBytes(rec.kdfSalt).length >= 16;
  } catch {
    return false;
  }
}

function pickLatestRecord(records: DeviceVaultKeyRecord[]): DeviceVaultKeyRecord | null {
  if (records.length === 0) return null;
  return [...records].sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))[0] ?? null;
}

/**
 * "Bu cihazda otomatik senkron acik" tercihini okur. Varsayilan olarak etkindir (true).
 */
export function isAutoSyncEnabled(storageOverride?: StoragePrefLike): boolean {
  try {
    const storage =
      storageOverride ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    if (!storage) return true;
    const raw = storage.getItem(VAULT_AUTOSYNC_PREF_KEY);
    if (raw === null) return true;
    return raw !== "0" && raw !== "false";
  } catch {
    return true;
  }
}

/**
 * "Bu cihazda otomatik senkron acik" tercihini kaydeder.
 * Kapatildiginda cihazdaki disa aktarilamaz CryptoKey kaydini aninda temizler.
 */
export function setAutoSyncEnabled(
  enabled: boolean,
  storageOverride?: StoragePrefLike,
): void {
  try {
    const storage =
      storageOverride ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    storage?.setItem(VAULT_AUTOSYNC_PREF_KEY, enabled ? "1" : "0");
  } catch {
    // Depolama kisitliysa sessizce devam et.
  }
  if (!enabled) {
    void clearDeviceVaultKey();
  } else {
    dispatchDeviceKeyChanged();
  }
}

/**
 * Disa aktarilamaz (extractable: false) AES-256-GCM CryptoKey + kdfSalt kaydini
 * IndexedDB (kendi_rotan_vault_keys) uzerinde saklar; IndexedDB yoksa bellek ici fallback kullanir.
 */
export async function saveDeviceVaultKey(record: DeviceVaultKeyRecord): Promise<void> {
  const normalized: DeviceVaultKeyRecord = {
    ...record,
    vaultId: record.vaultId.trim().toLowerCase(),
    kdfParams: { ...record.kdfParams },
  };
  if (!isValidDeviceKeyRecord(normalized)) {
    throw new Error("Yalnızca dışa aktarılamaz (extractable: false) AES-GCM cihaz anahtarı saklanabilir.");
  }

  memoryFallbackStore.clear();
  memoryFallbackStore.set(normalized.vaultId, normalized);

  const db = await openVaultKeyDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(VAULT_KEY_STORE_NAME, "readwrite");
        const store = tx.objectStore(VAULT_KEY_STORE_NAME);
        store.clear();
        store.put(normalized);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
      // IndexedDB yazimi basarisizsa bellek ici fallback aktif kalir.
    } finally {
      db.close();
    }
  }

  dispatchDeviceKeyChanged();
}

/**
 * Belirli bir vaultId icin veya en son aktif cihaz anahtarini okur.
 */
export async function getDeviceVaultKey(vaultId?: string): Promise<DeviceVaultKeyRecord | null> {
  const normalizedId = vaultId?.trim().toLowerCase();

  const db = await openVaultKeyDb();
  if (db) {
    try {
      const fromDb = await new Promise<DeviceVaultKeyRecord | null>((resolve) => {
        const tx = db.transaction(VAULT_KEY_STORE_NAME, "readonly");
        const store = tx.objectStore(VAULT_KEY_STORE_NAME);
        if (normalizedId) {
          const req = store.get(normalizedId);
          req.onsuccess = () => resolve(isValidDeviceKeyRecord(req.result) ? req.result : null);
          req.onerror = () => resolve(null);
        } else {
          const req = store.getAll();
          req.onsuccess = () => {
            const valid = Array.isArray(req.result)
              ? req.result.filter((entry): entry is DeviceVaultKeyRecord => isValidDeviceKeyRecord(entry))
              : [];
            resolve(pickLatestRecord(valid));
          };
          req.onerror = () => resolve(null);
        }
      });
      if (fromDb) {
        memoryFallbackStore.set(fromDb.vaultId, fromDb);
        return fromDb;
      }
    } catch {
      // Sessiz degradasyon: bellek ici fallback'e dus.
    } finally {
      db.close();
    }
  }

  if (normalizedId) {
    return memoryFallbackStore.get(normalizedId) ?? null;
  }
  return pickLatestRecord(Array.from(memoryFallbackStore.values()));
}

/**
 * Cihazdaki CryptoKey kaydini IndexedDB ve bellek ici depodan aninda temizler.
 */
export async function clearDeviceVaultKey(vaultId?: string): Promise<void> {
  const normalizedId = vaultId?.trim().toLowerCase();
  if (normalizedId) {
    memoryFallbackStore.delete(normalizedId);
  } else {
    memoryFallbackStore.clear();
  }

  const db = await openVaultKeyDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(VAULT_KEY_STORE_NAME, "readwrite");
        const store = tx.objectStore(VAULT_KEY_STORE_NAME);
        if (normalizedId) {
          store.delete(normalizedId);
        } else {
          store.clear();
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
      // Sessizce devam et.
    } finally {
      db.close();
    }
  }

  dispatchDeviceKeyChanged();
}

export async function hasActiveDeviceVaultKey(vaultId?: string): Promise<boolean> {
  const rec = await getDeviceVaultKey(vaultId);
  return rec !== null;
}

export function buildVaultDeviceKdfSecret(recoveryCode: string, passphrase?: string): string {
  const normalized = normalizeRecoveryCode(recoveryCode);
  const trimmedPass = passphrase?.trim();
  if (trimmedPass && trimmedPass.length > 0) {
    return `kendi-rotan/recovery/v1|${normalized}|${trimmedPass}`;
  }
  return `kendi-rotan/recovery/v1|${normalized}`;
}

/**
 * Kurtarma kodu (+ opsiyonel ek parola) ve kasa duzeyindeki sabit kdfSalt ile
 * extractable: false CryptoKey turetir ve cihaz deposuna kaydeder.
 */
export async function provisionDeviceVaultKeyFromCredentials(params: {
  vaultId: string;
  recoveryCode: string;
  passphrase?: string;
  kdfSalt?: string;
  kdfParams?: Argon2idParams;
  keyVersion?: number;
}): Promise<DeviceVaultKeyRecord> {
  const normalizedVaultId = params.vaultId.trim().toLowerCase();
  if (!isValidDeviceId(normalizedVaultId)) {
    throw new Error("Cihaz anahtarı için geçerli UUID vaultId zorunludur.");
  }
  if (!isValidRecoveryCode(params.recoveryCode)) {
    throw new Error("Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.");
  }
  const kdfSalt = params.kdfSalt ?? bytesToBase64(randomBytes(16));
  const kdfParams = params.kdfParams ?? DEFAULT_ARGON2ID_PARAMS;
  const secret = buildVaultDeviceKdfSecret(params.recoveryCode, params.passphrase);
  const key = await deriveNonExtractableVaultKey(secret, kdfSalt, kdfParams);

  const record: DeviceVaultKeyRecord = {
    vaultId: normalizedVaultId,
    kdfSalt,
    kdfParams: { ...kdfParams },
    key,
    keyVersion: params.keyVersion ?? 1,
    updatedAtIso: new Date().toISOString(),
    authProof: deriveVaultAuthProof(params.recoveryCode),
  };
  await saveDeviceVaultKey(record);
  return record;
}

/**
 * Otomatik senkron aciksa, verilen kasa zarfinin salt ve KDF parametreleriyle
 * cihaz ici disa aktarilamaz CryptoKey'i sessizce hazirlar ve saklar.
 */
export async function syncDeviceKeyFromEnvelopeIfEnabled(params: {
  vaultId: string;
  recoveryCode: string;
  passphrase?: string;
  envelope: { salt: string; kdfParams: Argon2idParams; keyVersion: number };
}): Promise<void> {
  if (!isAutoSyncEnabled()) return;
  await provisionDeviceVaultKeyFromCredentials({
    vaultId: params.vaultId,
    recoveryCode: params.recoveryCode,
    passphrase: params.passphrase,
    kdfSalt: params.envelope.salt,
    kdfParams: params.envelope.kdfParams,
    keyVersion: params.envelope.keyVersion,
  }).catch(() => undefined);
}
