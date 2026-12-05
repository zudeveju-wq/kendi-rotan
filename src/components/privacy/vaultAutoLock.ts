export const VAULT_AUTOLOCK_STORAGE_KEY = "kendi_rotan_vault_autolock_min";
export const VAULT_LOCKED_EVENT = "kendi-rotan:vault-locked";
export const VAULT_AUTOLOCK_PREF_EVENT = "kendi-rotan:vault-autolock-pref";

export const VAULT_AUTOLOCK_OPTIONS = [5, 15, 30, 0] as const;
export type VaultAutoLockMinutes = (typeof VAULT_AUTOLOCK_OPTIONS)[number];
export const DEFAULT_VAULT_AUTOLOCK_MINUTES: VaultAutoLockMinutes = 15;

export type VaultLockReason = "timeout" | "manual";

export interface VaultLockedEventDetail {
  reason: VaultLockReason;
}

export function isVaultAutoLockMinutes(value: number): value is VaultAutoLockMinutes {
  return value === 5 || value === 15 || value === 30 || value === 0;
}

export function parseVaultAutoLockMinutes(raw: string | null | undefined): VaultAutoLockMinutes {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return DEFAULT_VAULT_AUTOLOCK_MINUTES;
  }
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && isVaultAutoLockMinutes(parsed)) {
    return parsed;
  }
  return DEFAULT_VAULT_AUTOLOCK_MINUTES;
}

export function readVaultAutoLockMinutes(
  getItem?: (key: string) => string | null,
): VaultAutoLockMinutes {
  try {
    const reader =
      getItem ??
      (typeof window !== "undefined" ? (k: string) => window.localStorage.getItem(k) : null);
    if (!reader) {
      return DEFAULT_VAULT_AUTOLOCK_MINUTES;
    }
    return parseVaultAutoLockMinutes(reader(VAULT_AUTOLOCK_STORAGE_KEY));
  } catch {
    return DEFAULT_VAULT_AUTOLOCK_MINUTES;
  }
}

export function writeVaultAutoLockMinutes(
  minutes: VaultAutoLockMinutes,
  setItem?: (key: string, value: string) => void,
): void {
  const safeValue: VaultAutoLockMinutes = isVaultAutoLockMinutes(minutes)
    ? minutes
    : DEFAULT_VAULT_AUTOLOCK_MINUTES;
  try {
    const writer =
      setItem ??
      (typeof window !== "undefined"
        ? (k: string, v: string) => window.localStorage.setItem(k, v)
        : null);
    writer?.(VAULT_AUTOLOCK_STORAGE_KEY, String(safeValue));
  } catch {
    // Depolama kisitli gizli sekmelerde sessizce devam et
  }
}

export function getVaultAutoLockDurationMs(minutes: VaultAutoLockMinutes): number | null {
  if (minutes === 0) {
    return null;
  }
  return minutes * 60 * 1000;
}

export function isAutoLockExpired(
  lastActivityMs: number,
  nowMs: number,
  minutes: VaultAutoLockMinutes,
): boolean {
  const thresholdMs = getVaultAutoLockDurationMs(minutes);
  if (thresholdMs === null) {
    return false;
  }
  return nowMs - lastActivityMs >= thresholdMs;
}

/**
 * Sekme arka plandan (hidden) tekrar gorunur (visible) duruma dondugunde
 * gecen surenin veya son etkinlikten beri gecen surenin esigi asip asmadigini hesaplar.
 * Uyku modu ve arka plan zamanlayici donmalarina karsi dayaniklidir.
 */
export function shouldLockOnVisibilityReturn(
  hiddenAtMs: number | null,
  lastActivityMs: number,
  nowMs: number,
  minutes: VaultAutoLockMinutes,
): boolean {
  const thresholdMs = getVaultAutoLockDurationMs(minutes);
  if (thresholdMs === null) {
    return false;
  }
  if (hiddenAtMs !== null && nowMs - hiddenAtMs >= thresholdMs) {
    return true;
  }
  return nowMs - lastActivityMs >= thresholdMs;
}

export function getRemainingAutoLockMs(
  lastActivityMs: number,
  nowMs: number,
  minutes: VaultAutoLockMinutes,
): number | null {
  const thresholdMs = getVaultAutoLockDurationMs(minutes);
  if (thresholdMs === null) {
    return null;
  }
  return Math.max(0, thresholdMs - (nowMs - lastActivityMs));
}

export function dispatchVaultLockedEvent(reason: VaultLockReason): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<VaultLockedEventDetail>(VAULT_LOCKED_EVENT, {
      detail: { reason },
    }),
  );
}

export function dispatchVaultAutoLockPrefEvent(minutes: VaultAutoLockMinutes): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<VaultAutoLockMinutes>(VAULT_AUTOLOCK_PREF_EVENT, {
      detail: minutes,
    }),
  );
}
