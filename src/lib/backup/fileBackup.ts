import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import {
  MAX_BACKUP_BYTES,
  BackupError,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
  summarizeBackupEnvelope,
  type BackupEnvelope,
  type BackupSummary,
} from "./backupEnvelope";

export const BACKUP_FILE_PREFIX = "kendi-rotan-yedek-";
export const REVOKE_DELAY_MS = 15_000;

export type FileBackupExportStatus = "shared" | "downloaded" | "cancelled" | "failed";

export interface FileBackupExportResult {
  status: FileBackupExportStatus;
  fileName?: string;
  error?: string;
}

export interface FileBackupReadResult {
  envelope: BackupEnvelope;
  summary: BackupSummary;
}

function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function buildBackupFileName(now: Date = new Date()): string {
  return `${BACKUP_FILE_PREFIX}${formatLocalDate(now)}.json`;
}

function isMobileOrTouchEnvironment(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
    return true;
  }
  const hasCoarsePointer =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;
  return hasCoarsePointer || navigator.maxTouchPoints > 1;
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  return (error as { name?: unknown }).name === "AbortError";
}

function canShareBackupFile(file: File): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function"
  ) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/**
 * Zarfi once yeniden dogrular, sonra mobil/dokunmatik ortamda Web Share API ile
 * paylasmayi dener; desteklenmiyorsa veya masaustundeyse gecikmeli revokeObjectURL
 * ile klasik `<a download>` yoluna duser.
 */
export async function exportBackupToFile(
  envelope: BackupEnvelope,
  now: Date = new Date(),
): Promise<FileBackupExportResult> {
  const json = serializeBackupEnvelope(envelope);
  // Bozuk/oynanmis zarfin diske yazilmasini engelle.
  await parseAndValidateBackupEnvelope(json);

  const fileName = buildBackupFileName(now);

  if (typeof Blob === "undefined") {
    return {
      status: "failed",
      fileName,
      error: "Dosya indirme bu ortamda desteklenmiyor.",
    };
  }

  const blob = new Blob([json], { type: "application/json;charset=utf-8" });

  if (isMobileOrTouchEnvironment() && typeof File !== "undefined") {
    const file = new File([blob], fileName, { type: "application/json" });
    if (canShareBackupFile(file)) {
      try {
        await navigator.share({
          files: [file],
          title: "Kendi Rotan Yedek Dosyası",
          text: `${fileName} yedeğini güvenle kaydedin.`,
        });
        return { status: "shared", fileName };
      } catch (error) {
        if (isAbortError(error)) {
          return { status: "cancelled", fileName };
        }
        recordBlackBoxEvent({ code: "KR-BCK-01", module: "backup", severity: "warn" });
        // Paylasim API beklenmeyen bir sekilde basarisiz olursa klasik indirmeye dus.
      }
    }
  }

  if (typeof document === "undefined" || typeof URL === "undefined") {
    return {
      status: "failed",
      fileName,
      error: "Dosya indirme bu ortamda desteklenmiyor.",
    };
  }

  let url: string | null = null;
  try {
    url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return { status: "downloaded", fileName };
  } catch {
    recordBlackBoxEvent({ code: "KR-BCK-01", module: "backup", severity: "error" });
    return {
      status: "failed",
      fileName,
      error: "Yedek dosyası indirilemedi. Lütfen tekrar deneyin.",
    };
  } finally {
    if (url) {
      const objectUrl = url;
      // Android WebView/Chrome ve iOS Safari indirmeyi tamamlamadan URL iptal olmasin diye 15 sn gecikme.
      setTimeout(() => URL.revokeObjectURL(objectUrl), REVOKE_DELAY_MS);
    }
  }
}

/** Secilen dosyayi boyut sinirini ve zarf butunlugunu dogrulayarak okur. */
export async function readBackupFromFile(file: File): Promise<FileBackupReadResult> {
  if (file.size === 0) {
    throw new BackupError("INVALID_JSON", "Seçilen yedek dosyası boş.");
  }
  if (file.size > MAX_BACKUP_BYTES) {
    throw new BackupError("TOO_LARGE", "Yedek dosyası 10 MB sınırını aşıyor; yüklenmedi.");
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new BackupError("INVALID_JSON", "Yedek dosyası okunamadı. Dosyayı tekrar seçin.");
  }
  const envelope = await parseAndValidateBackupEnvelope(text);
  return { envelope, summary: summarizeBackupEnvelope(envelope) };
}
