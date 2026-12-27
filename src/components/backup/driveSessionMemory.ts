import { DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS } from "@/core/crypto";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";

type SessionListener = () => void;

/**
 * Yalnizca mevcut sekme oturumunda RAM icinde tutulan gecici Drive E2EE oturum durumu.
 * localStorage, sessionStorage, IndexedDB, cerez veya gunluklere ASLA yazilmaz.
 * Hareketsizlik suresi doldugunda veya kilitlemede erisim aninda kapanir.
 */
let sessionPassphrase: string | null = null;
let lastActivityMs = 0;
let sessionLockSeq = 0;
let inactivityTimeoutMs = DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS;
const listeners = new Set<SessionListener>();

export function getDriveSessionLockSeq(): number {
  return sessionLockSeq;
}

function emit(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Dinleyici hatasi oturum kilidini engellemez.
    }
  }
}

export function setDriveSessionInactivityTimeoutForTests(ms: number): void {
  inactivityTimeoutMs = Number.isFinite(ms) && ms > 0 ? Math.trunc(ms) : DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS;
}

export function unlockDriveSessionPassphrase(passphrase: string, nowMs: number = Date.now()): boolean {
  const trimmed = typeof passphrase === "string" ? passphrase.trim() : "";
  if (trimmed.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) {
    return false;
  }
  sessionPassphrase = trimmed;
  lastActivityMs = nowMs;
  emit();
  return true;
}

export function getUnlockedDriveSessionPassphrase(nowMs: number = Date.now()): string | null {
  if (sessionPassphrase === null) return null;
  if (nowMs - lastActivityMs >= inactivityTimeoutMs) {
    lockDriveSessionPassphrase();
    return null;
  }
  lastActivityMs = nowMs;
  return sessionPassphrase;
}

export function isDriveSessionUnlocked(nowMs: number = Date.now()): boolean {
  if (sessionPassphrase === null) return false;
  if (nowMs - lastActivityMs >= inactivityTimeoutMs) {
    lockDriveSessionPassphrase();
    return false;
  }
  return true;
}

export function lockDriveSessionPassphrase(): void {
  const hadPassphrase = sessionPassphrase !== null;
  sessionPassphrase = null;
  lastActivityMs = 0;
  sessionLockSeq += 1;
  if (hadPassphrase) {
    emit();
  }
}

export function subscribeDriveSessionLock(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
