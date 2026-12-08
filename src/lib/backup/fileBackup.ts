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
const REVOKE_DELAY_MS = 4000;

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

/** Zarfi once yeniden dogrular, sonra UTF-8 JSON olarak indirir. Dosya adini dondurur. */
export async function exportBackupToFile(envelope: BackupEnvelope, now: Date = new Date()): Promise<string> {
  const json = serializeBackupEnvelope(envelope);
  // Bozuk/oynanmis zarfin diske yazilmasini engelle.
  await parseAndValidateBackupEnvelope(json);

  if (typeof document === "undefined" || typeof URL === "undefined" || typeof Blob === "undefined") {
    throw new BackupError("INVALID_STRUCTURE", "Dosya indirme bu ortamda desteklenmiyor.");
  }
  const fileName = buildBackupFileName(now);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // iOS Safari indirmeyi baslatmadan once URL'i iptal etmesin diye kisa gecikme.
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
  return fileName;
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
