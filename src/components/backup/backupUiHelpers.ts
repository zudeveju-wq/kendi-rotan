import { reportAnonymousErrorCode } from "@/core/observability/anonymousErrorReporter";
import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { resolveSafeError } from "@/core/observability/errorCatalog";
import {
  BackupError,
  type BackupEnvelope,
  type BackupSummary,
} from "@/lib/backup/backupEnvelope";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import type { FileBackupExportResult } from "@/lib/backup/fileBackup";
import {
  captureDriveAuthSessionStamp,
  isValidDriveAuthSessionStamp,
  type DriveAuthSessionStamp,
} from "@/lib/backup/driveAuthSessionStamp";
import { GoogleDriveError } from "@/lib/backup/googleDriveAuth";

export const DRIVE_LAST_BACKUP_STORAGE_KEY = "kendi_rotan_drive_last_backup_at";
export const DRIVE_PENDING_INTENT_STORAGE_KEY = "kendi_rotan_drive_pending_intent";
export const STORAGE_QUOTA_RESTORE_WARNING =
  "Tarayıcı depolama kotası dolu olduğu için yedek cihaza kaydedilemedi. Eski verileri veya tarayıcı depolama alanını boşaltıp tekrar deneyin.";
const PENDING_INTENT_TTL_MS = 10 * 60 * 1000;

export type DrivePendingIntent = "backup" | "restore" | "refresh" | "switch" | "connect";

export interface PendingDriveIntentRecord {
  intent: DrivePendingIntent;
  stateFingerprint?: string;
  sessionStamp?: DriveAuthSessionStamp;
  encryptionRequested?: boolean;
  encryptionRequestSeq?: number;
}

export interface VerifiedDriveWriteBaseline {
  fileId: string;
  modifiedTime: string;
  checksum: string;
  hasEncryptedHistory?: boolean;
}

export interface PendingRestorePreview {
  source: "drive" | "file";
  envelope: BackupEnvelope;
  summary: BackupSummary;
  fileName?: string;
  remoteFileId?: string | null;
  remoteModifiedTime?: string | null;
  remoteChecksum?: string | null;
  syncedContentFingerprint?: string | null;
  knownAncestors?: Array<{ id: string; checksum: string }>;
  writeBaseline?: VerifiedDriveWriteBaseline | null;
  startedEpoch?: number;
  isHistoricalRollback?: boolean;
  keepConflictFlag?: boolean;
  conflictHeadsSnapshot?: DriveVersionSummary[];
  localNewerWarning?: boolean;
  localUpdatedAt?: string | null;
  capturedAdoptionSeq?: number;
  capturedChangeSeq?: number;
  capturedExpectedRaw?: string | null;
  capturedContentSignature?: string | null;
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readLastDriveBackupAt(): string | null {
  const storage = safeLocalStorage();
  if (!storage) return null;
  const raw = storage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY);
  if (!raw || Number.isNaN(Date.parse(raw))) {
    return null;
  }
  return raw;
}

export function writeLastDriveBackupAt(iso: string): void {
  const storage = safeLocalStorage();
  if (!storage || Number.isNaN(Date.parse(iso))) return;
  try {
    storage.setItem(DRIVE_LAST_BACKUP_STORAGE_KEY, iso);
  } catch {
    // Depolama kısıtlı gizli sekmelerde sessizce devam et.
  }
}

export function savePendingDriveIntent(
  intent: DrivePendingIntent,
  now: number = Date.now(),
  options?: {
    stateFingerprint?: string;
    sessionStamp?: DriveAuthSessionStamp;
    encryptionRequested?: boolean;
    encryptionRequestSeq?: number;
  },
): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    const fingerprint =
      typeof options?.stateFingerprint === "string" && options.stateFingerprint.length > 0
        ? options.stateFingerprint
        : undefined;
    const sessionStamp = options?.sessionStamp ?? captureDriveAuthSessionStamp();
    const encSeq =
      typeof options?.encryptionRequestSeq === "number" &&
      Number.isInteger(options.encryptionRequestSeq) &&
      options.encryptionRequestSeq >= 0
        ? options.encryptionRequestSeq
        : undefined;
    storage.setItem(
      DRIVE_PENDING_INTENT_STORAGE_KEY,
      JSON.stringify({
        intent,
        createdAt: now,
        sessionStamp,
        ...(fingerprint ? { stateFingerprint: fingerprint } : {}),
        ...(options?.encryptionRequested === true ? { encryptionRequested: true } : {}),
        ...(encSeq !== undefined ? { encryptionRequestSeq: encSeq } : {}),
      }),
    );
  } catch {
    // Depolama kısıtlı ortamlarda sessizce devam et.
  }
}

export function clearPendingDriveIntent(): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(DRIVE_PENDING_INTENT_STORAGE_KEY);
  } catch {
    // Sessizce yoksay.
  }
}

/**
 * Redirect OAuth dönüşünde bekleyen Drive işlemini ve varsa parmak izini okur, anahtarı ANINDA siler.
 */
export function consumePendingDriveIntentRecord(
  now: number = Date.now(),
): PendingDriveIntentRecord | null {
  const storage = safeSessionStorage();
  if (!storage) return null;
  const raw = storage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY);
  try {
    storage.removeItem(DRIVE_PENDING_INTENT_STORAGE_KEY);
  } catch {
    // Sessizce yoksay.
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      intent?: unknown;
      createdAt?: unknown;
      stateFingerprint?: unknown;
      sessionStamp?: unknown;
      encryptionRequested?: unknown;
      encryptionRequestSeq?: unknown;
    };
    const validIntent =
      parsed.intent === "backup" ||
      parsed.intent === "restore" ||
      parsed.intent === "refresh" ||
      parsed.intent === "switch" ||
      parsed.intent === "connect";
    const validTime =
      typeof parsed.createdAt === "number" &&
      now - parsed.createdAt >= 0 &&
      now - parsed.createdAt <= PENDING_INTENT_TTL_MS;
    if (!validIntent || !validTime) return null;
    const stateFingerprint =
      typeof parsed.stateFingerprint === "string" && parsed.stateFingerprint.length > 0
        ? parsed.stateFingerprint
        : undefined;
    const sessionStamp = isValidDriveAuthSessionStamp(parsed.sessionStamp)
      ? parsed.sessionStamp
      : undefined;
    const encryptionRequested = parsed.encryptionRequested === true ? true : undefined;
    const encryptionRequestSeq =
      typeof parsed.encryptionRequestSeq === "number" &&
      Number.isInteger(parsed.encryptionRequestSeq) &&
      parsed.encryptionRequestSeq >= 0
        ? parsed.encryptionRequestSeq
        : undefined;
    return {
      intent: parsed.intent as DrivePendingIntent,
      ...(stateFingerprint ? { stateFingerprint } : {}),
      ...(sessionStamp ? { sessionStamp } : {}),
      ...(encryptionRequested ? { encryptionRequested } : {}),
      ...(encryptionRequestSeq !== undefined ? { encryptionRequestSeq } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Redirect OAuth dönüşünde bekleyen Drive işlemini okur ve anahtarı ANINDA siler.
 */
export function consumePendingDriveIntent(now: number = Date.now()): DrivePendingIntent | null {
  return consumePendingDriveIntentRecord(now)?.intent ?? null;
}

export function formatBackupDateTimeTr(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(parsed);
  } catch {
    return parsed.toISOString().slice(0, 16).replace("T", " ");
  }
}

export function formatBackupErrorMessage(error: unknown, fallback: string): string {
  const safeEntry = resolveSafeError(error, "KR-DRV-02");
  recordBlackBoxEvent({
    code: safeEntry.code,
    module: safeEntry.module,
    severity: safeEntry.severity,
  });
  void reportAnonymousErrorCode(safeEntry.code);
  if (error instanceof BackupError || error instanceof GoogleDriveError) {
    return error.message;
  }
  return fallback;
}

export function resolveFileExportFeedback(
  result: FileBackupExportResult,
): { toast?: string; error?: string } {
  if (result.status === "shared") {
    return {
      toast: result.fileName
        ? `Yedek dosyası paylaşıldı (${result.fileName}).`
        : "Yedek dosyası paylaşıldı.",
    };
  }
  if (result.status === "downloaded") {
    return {
      toast: result.fileName
        ? `Yedek dosyası indirildi (${result.fileName}).`
        : "Yedek dosyası indirildi.",
    };
  }
  if (result.status === "failed") {
    return { error: result.error ?? "Yedek dosyası hazırlanamadı. Lütfen tekrar deneyin." };
  }
  // cancelled -> sessiz/notr kal; sahte basari toast'i gosterme.
  return {};
}

export function buildSystemBrowserSettingsUrl(): string {
  if (typeof window === "undefined") {
    return "/ayarlar";
  }
  try {
    const origin = window.location.origin;
    if (origin && origin !== "null") {
      return `${origin}/ayarlar`;
    }
  } catch {
    // Fallback olarak göreceli yol kullan.
  }
  return "/ayarlar";
}
