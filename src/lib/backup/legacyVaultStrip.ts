export const LEGACY_VAULT_FIELDS = [
  "vaultVersion",
  "syncedVaultDeviceId",
  "deletedTombstones",
] as const;

/**
 * Kaldirilmis eski Bulut Kasa'ya ait artik alanlari temizler (graceful strip).
 * Yeni yazilan yerel kayit ve yedek zarflarinda eski alanlarin birikmesini onler.
 */
export function stripLegacyVaultFields<T extends object>(value: T): T {
  const clone = { ...(value as Record<string, unknown>) };
  for (const field of LEGACY_VAULT_FIELDS) {
    delete clone[field];
  }
  return clone as T;
}
