import { BackupError } from "./backupEnvelope";
import { matchesUploadedBytes } from "./driveUploadRecovery";
import {
  DRIVE_FILE_ID_PATTERN,
  DRIVE_VERSIONED_BACKUP_PREFIX,
  isDriveBackupFileName,
} from "./driveVersionChain";
import {
  DRIVE_BACKUP_FILE_NAME,
  GoogleDriveError,
  clearGoogleDriveToken,
  type DriveBackupMetadata,
} from "./googleDriveAuth";

export const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
export const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_API_TIMEOUT_MS = 15_000;
const MAX_LIST_PAGES = 50;

export interface DriveBackupCandidateList {
  files: DriveBackupMetadata[];
  hasMore: boolean;
  incompleteSearch?: boolean;
  legacyCount?: number;
}

function requireToken(accessToken: string): void {
  if (typeof accessToken !== "string" || accessToken.trim() === "") {
    throw new GoogleDriveError("UNAUTHORIZED", "Google oturumu bulunamadı. Lütfen yeniden bağlanın.");
  }
}

export async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<Response> {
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
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new GoogleDriveError("NETWORK", "Google Drive'a ulaşılamadı. İnternet bağlantınızı kontrol edin.");
  }
  if (response.ok) return response;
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
    case 409:
      throw new GoogleDriveError("CONFLICT", "Google Drive dosya kimliği zaten kullanımda (409).");
    case 429:
      throw new GoogleDriveError("RATE_LIMITED", "Google Drive istek sınırına ulaşıldı. Biraz sonra tekrar deneyin.");
    default:
      throw new GoogleDriveError("API_ERROR", `Google Drive beklenmeyen bir hata döndürdü (kod ${response.status}).`);
  }
}

export function assertFileId(id: unknown): string {
  if (typeof id !== "string" || !DRIVE_FILE_ID_PATTERN.test(id)) {
    throw new GoogleDriveError("BAD_RESPONSE", "Google Drive geçersiz bir dosya kimliği döndürdü.");
  }
  return id;
}

export function toMetadata(raw: unknown): DriveBackupMetadata {
  const record = (raw ?? {}) as { id?: unknown; modifiedTime?: unknown };
  if (typeof record.modifiedTime !== "string") {
    throw new GoogleDriveError("BAD_RESPONSE", "Google Drive yanıtı okunamadı.");
  }
  return { id: assertFileId(record.id), modifiedTime: record.modifiedTime };
}

export function newBoundary(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return `kr_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Her mantiksal gonderim icin appDataFolder dosya kimligini onceden uretir. */
export async function generateDriveBackupFileId(accessToken: string): Promise<string> {
  const params = new URLSearchParams({ count: "1", space: "appDataFolder" });
  const response = await driveFetch(`${DRIVE_FILES_URL}/generateIds?${params.toString()}`, accessToken, {
    cache: "no-store",
  });
  const body = (await response.json().catch(() => null)) as { ids?: unknown[] } | null;
  if (!body || !Array.isArray(body.ids) || body.ids.length === 0) {
    throw new GoogleDriveError("BAD_RESPONSE", "Google Drive yeni dosya kimliği üretemedi.");
  }
  return assertFileId(body.ids[0]);
}

/**
 * appDataFolder icindeki eski tek dosyayi ve surumlu dosyalari tum sayfalari okuyarak toplar.
 * incompleteSearch=true, tekrarli nextPageToken veya sayfa sinirinda hasMore=true doner.
 */
export async function listDriveBackupCandidates(
  accessToken: string,
): Promise<DriveBackupCandidateList> {
  const files: DriveBackupMetadata[] = [];
  const seenTokens = new Set<string>();
  let pageToken: string | undefined;
  let legacyCount = 0;

  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const params = new URLSearchParams({
      spaces: "appDataFolder",
      q: `(name='${DRIVE_BACKUP_FILE_NAME}' or name contains '${DRIVE_VERSIONED_BACKUP_PREFIX}') and trashed=false`,
      fields: "nextPageToken,incompleteSearch,files(id,name,modifiedTime)",
      pageSize: "100",
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await driveFetch(`${DRIVE_FILES_URL}?${params.toString()}`, accessToken, {
      cache: "no-store",
    });
    const body = (await response.json().catch(() => null)) as {
      files?: unknown[];
      nextPageToken?: unknown;
      incompleteSearch?: unknown;
    } | null;
    if (!body || !Array.isArray(body.files)) {
      throw new GoogleDriveError("BAD_RESPONSE", "Google Drive yanıtı okunamadı.");
    }
    for (const item of body.files) {
      const rec = (item ?? {}) as { name?: unknown };
      if (!isDriveBackupFileName(rec.name)) continue;
      if (rec.name === undefined || rec.name === DRIVE_BACKUP_FILE_NAME) {
        legacyCount += 1;
      }
      files.push(toMetadata(item));
    }
    if (body.incompleteSearch === true) {
      return { files, hasMore: true, incompleteSearch: true, legacyCount };
    }
    const nextToken =
      typeof body.nextPageToken === "string" && body.nextPageToken.trim().length > 0
        ? body.nextPageToken.trim()
        : undefined;
    if (!nextToken) {
      return { files, hasMore: false, incompleteSearch: false, legacyCount };
    }
    if (seenTokens.has(nextToken)) {
      return { files, hasMore: true, incompleteSearch: false, legacyCount };
    }
    seenTokens.add(nextToken);
    pageToken = nextToken;
  }
  return { files, hasMore: true, incompleteSearch: false, legacyCount };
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

export async function verifyUploadedDriveFileById(
  accessToken: string,
  fileId: string,
  json: string,
  knownMeta?: DriveBackupMetadata,
): Promise<DriveBackupMetadata> {
  const meta =
    knownMeta ??
    toMetadata(
      await (
        await driveFetch(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?fields=id,modifiedTime`, accessToken, {
          cache: "no-store",
        })
      )
        .json()
        .catch(() => null),
    );
  if (meta.id !== fileId) {
    throw new BackupError("CHECKSUM_MISMATCH", "Drive'daki yedek kimliği doğrulanamadı.");
  }
  const media = await driveFetch(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`, accessToken, {
    cache: "no-store",
  });
  if (media.status !== 200 || !(await matchesUploadedBytes(media, json))) {
    throw new BackupError(
      "CHECKSUM_MISMATCH",
      "Drive'daki yedek doğrulanamadı. Değişiklikleriniz bu cihazda bekliyor.",
    );
  }
  return meta;
}
