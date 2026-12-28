import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseValidIsoMs } from "./driveSyncFreshness";
import type { DriveSyncMeta } from "./driveAutoSyncState";

export const LOCAL_FILE_EXPORT_AT_KEY = "kendi_rotan_last_file_export_at_v1";
export const BACKUP_REMINDER_SNOOZE_UNTIL_KEY = "kendi_rotan_backup_reminder_snooze_until_v1";
export const ONBOARDING_DISMISSED_KEY = "kr_onboarding_dismissed_v1";
export const BACKUP_REMINDER_MIN_RECORDS = 3;
export const BACKUP_REMINDER_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
export const LOCAL_BACKUP_STATE_EVENT = "kendi-rotan:local-backup-state-changed";

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function dispatchLocalBackupStateEvent(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(LOCAL_BACKUP_STATE_EVENT));
  } catch {
    // Olay yayini engellenirse sessizce devam et.
  }
}

export function readLastFileExportAt(): string | null {
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(LOCAL_FILE_EXPORT_AT_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed || parseValidIsoMs(trimmed) === null) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function writeLastFileExportAt(iso: string = new Date().toISOString()): void {
  const storage = safeStorage();
  if (!storage) return;
  const trimmed = iso.trim();
  if (!trimmed || parseValidIsoMs(trimmed) === null) return;
  try {
    storage.setItem(LOCAL_FILE_EXPORT_AT_KEY, trimmed);
    dispatchLocalBackupStateEvent();
  } catch {
    // Depolama kisitli ortamlarda sessizce devam et.
  }
}

export function clearLocalBackupKeys(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.removeItem(LOCAL_FILE_EXPORT_AT_KEY);
    storage.removeItem(BACKUP_REMINDER_SNOOZE_UNTIL_KEY);
    dispatchLocalBackupStateEvent();
  } catch {
    // Sessizce yoksay.
  }
}

export function readOnboardingDismissed(): boolean {
  const storage = safeStorage();
  if (!storage) return false;
  try {
    return storage.getItem(ONBOARDING_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeOnboardingDismissed(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(ONBOARDING_DISMISSED_KEY, "1");
    dispatchLocalBackupStateEvent();
  } catch {
    // Sessizce yoksay.
  }
}

export function readBackupReminderSnoozeUntil(): number | null {
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(BACKUP_REMINDER_SNOOZE_UNTIL_KEY);
    if (!raw) return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num;
  } catch {
    return null;
  }
}

export function snoozeBackupReminder(nowMs: number = Date.now()): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(BACKUP_REMINDER_SNOOZE_UNTIL_KEY, String(nowMs + BACKUP_REMINDER_SNOOZE_MS));
    dispatchLocalBackupStateEvent();
  } catch {
    // Sessizce yoksay.
  }
}

export function isBackupReminderSnoozed(nowMs: number = Date.now()): boolean {
  const until = readBackupReminderSnoozeUntil();
  if (until === null) return false;
  return nowMs < until;
}

/**
 * Tek "yedek var" kaynagi (KR-DEMO-KALDIR-02 / EK3):
 * Drive'da lastKnownRemoteFileId dolu VE clearedLocalDataAt bos ise ya da bu
 * cihazda dosyaya disa aktarma basariyla tamamlandiysa true doner.
 * lastAutoSyncAt tek basina yeterli degildir; bozuk degerler "yedek yok" sayilir.
 */
export function hasAnyBackup(
  meta: Pick<DriveSyncMeta, "lastKnownRemoteFileId" | "clearedLocalDataAt">,
): boolean {
  const hasRemoteId =
    typeof meta.lastKnownRemoteFileId === "string" && meta.lastKnownRemoteFileId.trim().length > 0;
  const hasClearedFlag =
    typeof meta.clearedLocalDataAt === "string" && meta.clearedLocalDataAt.trim().length > 0;
  if (hasRemoteId && !hasClearedFlag) return true;
  return readLastFileExportAt() !== null;
}

/**
 * Aktif kayit sayisi: varlik + gelir/gider + tekrarlayan sablon + BES sozlesmesi
 * + borc + mevduat. Silinmis (deletedAt dolu) kayitlar sayilmaz.
 */
export function countActiveVaultRecords(state: Pick<
  StoredAppState,
  "holdings" | "cashflows" | "recurringTemplates" | "besContracts" | "debts" | "termDeposits"
>): number {
  const holdings = state.holdings.length;
  const cashflows = state.cashflows.length;
  const recurring = state.recurringTemplates?.length ?? 0;
  const bes = state.besContracts?.length ?? 0;
  const debts = (state.debts ?? []).filter((d) => !d.deletedAt).length;
  const deposits = (state.termDeposits ?? []).filter((t) => !t.deletedAt).length;
  return holdings + cashflows + recurring + bes + debts + deposits;
}
