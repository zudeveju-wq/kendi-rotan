import {
  BackupError,
  MAX_BACKUP_BYTES,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
  type BackupEnvelope,
} from "./backupEnvelope";
import {
  decryptEncryptedDriveBackup,
  isEncryptedDriveBackup,
  validateEncryptedDriveBackupPackage,
  type EncryptedDriveBackupPackage,
} from "./encryptedDriveBackup";
import {
  DRIVE_BACKUP_FILE_NAME,
  GoogleDriveError,
  clearGoogleDriveToken,
  type DriveBackupMetadata,
} from "./googleDriveAuth";

export * from "./googleDriveAuth";

const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{5,200}$/;
const DRIVE_API_TIMEOUT_MS = 15_000;

/* ---------------------------------------------------------- Drive API v3 islemleri */

function requireToken(accessToken: string): void {
  if (typeof accessToken !== "string" || accessToken.trim() === "") {
    throw new GoogleDriveError("UNAUTHORIZED", "Google oturumu bulunamadı. Lütfen yeniden bağlanın.");
  }
}

async function driveFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  requireToken(accessToken);
  const timeoutSignal =
    !init.signal && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(DRIVE_API_TIMEOUT_MS)
      : undefined;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      ...(timeoutSignal ? { signal: timeoutSignal } : {}),
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new GoogleDriveError("NETWORK", "Google Drive'a ulaşılamadı. İnternet bağlantınızı kontrol edin.");
  }
  if (response.ok) {
    return response;
  }
  switch (response.status) {
    case 401:
      clearGoogleDriveToken();
      throw new GoogleDriveError("UNAUTHORIZED", "Google oturumunun süresi doldu. Lütfen yeniden bağlanın.");
    case 403:
      throw new GoogleDriveError("FORBIDDEN", "Google Drive erişimi reddedildi veya depolama alanınız dolu.");
    case 404:
      throw new GoogleDriveError(
        "NOT_FOUND",
        "Google Drive'da kayıtlı yedek bulunamadı. Önce 'Şimdi Yedekle' ile yedek oluşturun.",
      );
    case 429:
      throw new GoogleDriveError("RATE_LIMITED", "Google Drive istek sınırına ulaşıldı. Biraz sonra tekrar deneyin.");
    default:
      throw new GoogleDriveError("API_ERROR", `Google Drive beklenmeyen bir hata döndürdü (kod ${response.status}).`);
  }
}

function assertFileId(id: unknown): string {
  if (typeof id !== "string" || !FILE_ID_PATTERN.test(id)) {
    throw new GoogleDriveError("BAD_RESPONSE", "Google Drive geçersiz bir dosya kimliği döndürdü.");
  }
  return id;
}

function toMetadata(raw: unknown): DriveBackupMetadata {
  const record = (raw ?? {}) as { id?: unknown; modifiedTime?: unknown };
  if (typeof record.modifiedTime !== "string") {
    throw new GoogleDriveError("BAD_RESPONSE", "Google Drive yanıtı okunamadı.");
  }
  return { id: assertFileId(record.id), modifiedTime: record.modifiedTime };
}

/** Mevcut yedegin id ve modifiedTime bilgisi; yoksa null. Yalnizca appDataFolder aranir. */
export async function getDriveBackupMetadata(accessToken: string): Promise<DriveBackupMetadata | null> {
  const params = new URLSearchParams({
    spaces: "appDataFolder",
    q: `name='${DRIVE_BACKUP_FILE_NAME}' and trashed=false`,
    fields: "files(id,modifiedTime)",
    orderBy: "modifiedTime desc",
    pageSize: "1",
  });
  const response = await driveFetch(`${DRIVE_FILES_URL}?${params.toString()}`, accessToken);
  const body = (await response.json().catch(() => null)) as { files?: unknown[] } | null;
  if (!body || !Array.isArray(body.files)) {
    throw new GoogleDriveError("BAD_RESPONSE", "Google Drive yanıtı okunamadı.");
  }
  return body.files.length === 0 ? null : toMetadata(body.files[0]);
}

function newBoundary(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return `kr_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Yedegi yoksa multipart POST ile olusturur, varsa PATCH (media) ile gunceller. */
export async function uploadBackupToDrive(
  accessToken: string,
  envelope: BackupEnvelope | EncryptedDriveBackupPackage,
): Promise<DriveBackupMetadata> {
  const isEncrypted = isEncryptedDriveBackup(envelope);
  const json = isEncrypted ? JSON.stringify(envelope) : serializeBackupEnvelope(envelope as BackupEnvelope);
  // Yuklemeden once yerelde dogrula: bozuk/eksik zarf (duz veya E2EE) Drive'a gonderilmesin.
  if (isEncrypted) {
    await validateEncryptedDriveBackupPackage(json);
  } else {
    await parseAndValidateBackupEnvelope(json);
  }

  const existing = await getDriveBackupMetadata(accessToken);
  let response: Response;
  if (existing) {
    response = await driveFetch(
      `${DRIVE_UPLOAD_URL}/${encodeURIComponent(existing.id)}?uploadType=media&fields=id,modifiedTime`,
      accessToken,
      { method: "PATCH", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: json },
    );
  } else {
    const boundary = newBoundary();
    const metadata = JSON.stringify({
      name: DRIVE_BACKUP_FILE_NAME,
      parents: ["appDataFolder"],
      mimeType: "application/json",
    });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${json}\r\n--${boundary}--`;
    response = await driveFetch(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,modifiedTime`, accessToken, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
  }
  return toMetadata(await response.json().catch(() => null));
}

async function readBoundedDriveText(response: Response): Promise<string> {
  const declared = Number(response.headers?.get?.("content-length") ?? 0);
  if (declared > MAX_BACKUP_BYTES) {
    throw new GoogleDriveError("TOO_LARGE", "Drive yedeği 10 MB sınırını aşıyor.");
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) {
    throw new GoogleDriveError("TOO_LARGE", "Drive yedeği 10 MB sınırını aşıyor.");
  }
  return text;
}

/** Uzaktaki Drive yedeginin E2EE ile sifreli olup olmadigini kontrol eder; dosya yoksa false doner. */
export async function isRemoteDriveBackupEncrypted(accessToken: string): Promise<boolean> {
  const meta = await getDriveBackupMetadata(accessToken);
  if (!meta) return false;
  const response = await driveFetch(`${DRIVE_FILES_URL}/${encodeURIComponent(meta.id)}?alt=media`, accessToken);
  const text = await readBoundedDriveText(response);
  return isEncryptedDriveBackup(text);
}

/** Drive yedegini indirir ve SHA-256 butunlugu ile (varsa E2EE) dogrular; hata durumunda yerel veriye dokunulmaz. */
export async function downloadBackupFromDrive(
  accessToken: string,
  options: { passphrase?: string; onMetadata?: (meta: DriveBackupMetadata) => void } = {},
): Promise<BackupEnvelope> {
  const meta = await getDriveBackupMetadata(accessToken);
  if (!meta) {
    throw new GoogleDriveError(
      "NOT_FOUND",
      "Google Drive'da kayıtlı yedek bulunamadı. Önce 'Şimdi Yedekle' ile yedek oluşturun.",
    );
  }
  options.onMetadata?.(meta);
  const response = await driveFetch(`${DRIVE_FILES_URL}/${encodeURIComponent(meta.id)}?alt=media`, accessToken);
  const text = await readBoundedDriveText(response);
  try {
    if (isEncryptedDriveBackup(text)) {
      if (!options.passphrase || options.passphrase.trim() === "") {
        throw new BackupError(
          "PASSPHRASE_REQUIRED",
          "Bu Google Drive yedeği parola ile şifrelenmiş. Geri yüklemek için yedek parolanızı girin.",
        );
      }
      return await decryptEncryptedDriveBackup(text, options.passphrase);
    }
    return await parseAndValidateBackupEnvelope(text);
  } catch (error) {
    if (error instanceof BackupError) {
      throw error;
    }
    throw new GoogleDriveError("BAD_RESPONSE", "Drive yedeği okunamadı.");
  }
}
