import { isUnifiedVaultEnvelopeV2 } from "@/core/crypto";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { BackupError, parseAndValidateBackupEnvelope, serializeBackupEnvelope, type BackupEnvelope } from "./backupEnvelope";
import type { RemoteDriveInspection } from "./driveBackupModePolicy";
import { isSameDriveClosedBranches, type DriveClosedBranchRef } from "./driveBranchClosure";
import { inspectRemoteDriveBackupState } from "./driveRemoteInspect";
import { readBoundedDriveText } from "./driveUploadRecovery";
import {
  buildVersionedBackupFileName,
  type DriveVersionSummary,
} from "./driveVersionChain";
import {
  isEncryptedDriveBackup,
  validateEncryptedDriveBackupPackage,
  type EncryptedDriveBackupPackage,
} from "./encryptedDriveBackup";
import { decodeDriveBackupText } from "./driveBackupDecode";
import {
  DRIVE_AUTH_SESSION_CHANGED_MESSAGE,
  isPlainUploadAllowedByExitGate,
  readDriveExitGateMeta,
  type DriveUploadWriteGate,
  type DriveUploadWriteIntent,
} from "./driveAuthSessionStamp";
export type { DriveUploadWriteGate, DriveUploadWriteIntent };
import {
  DRIVE_BACKUP_FILE_NAME,
  GoogleDriveError,
  type DriveBackupMetadata,
} from "./googleDriveAuth";
import {
  DRIVE_FILES_URL,
  DRIVE_UPLOAD_URL,
  assertFileId,
  driveFetch,
  generateDriveBackupFileId,
  getDriveBackupMetadata,
  listDriveBackupCandidates,
  newBoundary,
  toMetadata,
  verifyUploadedDriveFileById,
  type DriveBackupCandidateList,
} from "./googleDriveClient";

export * from "./googleDriveAuth";
export {
  generateDriveBackupFileId,
  getDriveBackupMetadata,
  inspectRemoteDriveBackupState,
  listDriveBackupCandidates,
  type DriveBackupCandidateList,
};

export interface UploadBackupToDriveOptions {
  writeGate: DriveUploadWriteGate;
  expectedRemoteModifiedTime?: string | null;
  pregeneratedFileId?: string;
  parentFileId?: string | null;
  parentChecksumSha256?: string | null;
  closedBranches?: DriveClosedBranchRef[];
  fileName?: string;
  beforePostCheck?: () => void;
}

function assertPrePostUploadGuards(
  isEncrypted: boolean,
  writeGate: DriveUploadWriteGate,
  beforePostCheck?: () => void,
): void {
  const prePostGate = evaluateVersionWriteGate();
  if (prePostGate.blocked) {
    throw new GoogleDriveError("VERSION_STALE", prePostGate.message ?? VERSION_STALE_BLOCK_MESSAGE);
  }
  const exitMeta = readDriveExitGateMeta();
  if (exitMeta.epoch !== writeGate.startedEpoch || exitMeta.switchInProgress) {
    throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
  }
  if (!isEncrypted && (exitMeta.e2eeEnabled || exitMeta.pendingEncryptionRequest)) {
    if (!isPlainUploadAllowedByExitGate(writeGate, exitMeta)) {
      throw new BackupError(
        "PASSPHRASE_REQUIRED",
        "Şifreli yedekleme aktif veya beklemede olduğu için düz metin yedek gönderimi engellendi.",
      );
    }
  }
  beforePostCheck?.();
}

export async function uploadBackupToDrive(
  accessToken: string,
  envelope: BackupEnvelope | EncryptedDriveBackupPackage | unknown,
  options: UploadBackupToDriveOptions,
): Promise<DriveBackupMetadata> {
  if (isUnifiedVaultEnvelopeV2(envelope)) {
    throw new BackupError(
      "UNSUPPORTED_VERSION",
      "Birleşik kasa zarfı v2 henüz ortak Google Drive dosyasına yazılamaz; mevcut verileriniz ve uzak yedeğiniz korundu.",
    );
  }
  const isEncrypted = isEncryptedDriveBackup(envelope);
  const json = isEncrypted
    ? JSON.stringify(envelope)
    : serializeBackupEnvelope(envelope as BackupEnvelope);

  const validatedPkg = isEncrypted
    ? await validateEncryptedDriveBackupPackage(json)
    : await parseAndValidateBackupEnvelope(json);
  const validatedChain = validatedPkg.driveChain;
  const validatedClosed = validatedPkg.driveClosedBranches;

  if (options.parentFileId === undefined) {
    const listed = await listDriveBackupCandidates(accessToken);
    if (listed.hasMore || listed.files.length > 1) {
      throw new BackupError(
        "INVALID_STRUCTURE",
        "Google Drive'da birden fazla veya eksik listelenmiş yedek adayı tespit edildi; yazma durduruldu.",
      );
    }
    const existing = listed.files[0] ?? null;
    if (options.expectedRemoteModifiedTime !== undefined) {
      if ((existing?.modifiedTime ?? null) !== options.expectedRemoteModifiedTime) {
        throw new BackupError(
          "CHECKSUM_MISMATCH",
          "Google Drive'daki yedek bu işlem sırasında başka bir cihazda değişti; yazma durduruldu.",
        );
      }
    }
    if (existing) {
      throw new BackupError(
        "REMOTE_OVERWRITE_BLOCKED",
        "Google Drive'da mevcut bir yedek bulunduğu için üst sürüm bağı olmadan yazma durduruldu. Mevcut Drive yedeğiniz korundu.",
      );
    }
  } else {
    if (
      !validatedChain ||
      validatedChain.parentFileId !== options.parentFileId ||
      validatedChain.parentChecksumSha256 !== (options.parentChecksumSha256 ?? null)
    ) {
      throw new BackupError("INVALID_STRUCTURE", "Sürümlü Drive yedeğinde doğrulanmış üst sürüm bağı eksik.");
    }
    if (options.pregeneratedFileId && validatedChain.fileId !== options.pregeneratedFileId) {
      throw new BackupError("INVALID_STRUCTURE", "Önceden üretilen Drive kimliği sürüm bağıyla eşleşmiyor.");
    }
    if (!isSameDriveClosedBranches(validatedClosed, options.closedBranches)) {
      throw new BackupError("INVALID_STRUCTURE", "Sürümlü Drive yedeğinde kapatılan sürüm listesi eşleşmiyor.");
    }
  }

  const targetFileId = options.pregeneratedFileId ?? validatedChain?.fileId;
  const targetFileName =
    options.fileName ??
    (validatedChain ? buildVersionedBackupFileName(validatedChain.fileId) : DRIVE_BACKUP_FILE_NAME);

  const boundary = newBoundary();
  const metadata = JSON.stringify({
    ...(targetFileId ? { id: targetFileId } : {}),
    name: targetFileName,
    parents: ["appDataFolder"],
    mimeType: "application/json",
  });
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${json}\r\n--${boundary}--`;

  assertPrePostUploadGuards(isEncrypted, options.writeGate, options.beforePostCheck);
  try {
    const response = await driveFetch(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,modifiedTime`, accessToken, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    const created = toMetadata(await response.json().catch(() => null));
    if (targetFileId && created.id !== targetFileId) {
      throw new BackupError("CHECKSUM_MISMATCH", "Google Drive beklenen dosya kimliğini döndürmedi.");
    }
    return await verifyUploadedDriveFileById(accessToken, created.id, json, created);
  } catch (error) {
    if (
      targetFileId &&
      error instanceof GoogleDriveError &&
      (error.code === "CONFLICT" || error.code === "NETWORK")
    ) {
      try {
        return await verifyUploadedDriveFileById(accessToken, targetFileId, json);
      } catch (verifyError) {
        if (error.code === "CONFLICT") {
          throw new BackupError(
            "CHECKSUM_MISMATCH",
            "Drive dosya kimliği çakıştı (409) ancak içerik doğrulanamadı. Değişiklikleriniz bu cihazda bekliyor.",
          );
        }
        throw verifyError instanceof BackupError ? verifyError : error;
      }
    }
    throw error;
  }
}

/** Uzaktaki Drive yedeginin E2EE ile sifreli olup olmadigini kontrol eder; dosya yoksa false doner. */
export async function isRemoteDriveBackupEncrypted(accessToken: string): Promise<boolean> {
  const remote = await inspectRemoteDriveBackupState(accessToken);
  if (remote.kind === "encrypted_v1") return true;
  if (remote.kind === "conflict_branches") return remote.hasEncryptedHistory;
  return false;
}

export interface DownloadDriveBackupMetadata extends DriveBackupMetadata {
  remoteChecksum?: string;
  mode?: "standard_plain" | "encrypted_v1";
  previousVersions?: DriveVersionSummary[];
}

/** Drive yedegini (veya secili surum kimligini) indirir ve SHA-256 / E2EE dogrular. */
export async function downloadBackupFromDrive(
  accessToken: string,
  options: {
    passphrase?: string;
    fileId?: string;
    preinspected?: RemoteDriveInspection;
    onMetadata?: (meta: DownloadDriveBackupMetadata) => void;
  } = {},
): Promise<BackupEnvelope> {
  if (options.fileId) {
    const safeId = assertFileId(options.fileId);
    const metaRes = await driveFetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(safeId)}?fields=id,modifiedTime`,
      accessToken,
      { cache: "no-store" },
    );
    const meta = toMetadata(await metaRes.json().catch(() => null));
    const mediaRes = await driveFetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(safeId)}?alt=media`,
      accessToken,
      { cache: "no-store" },
    );
    const text = await readBoundedDriveText(mediaRes);
    const decoded = await decodeDriveBackupText(text, meta.id, options.passphrase);
    options.onMetadata?.({ ...meta, remoteChecksum: decoded.remoteChecksum, mode: decoded.mode });
    return decoded.envelope;
  }

  const remote = options.preinspected ?? (await inspectRemoteDriveBackupState(accessToken));
  if (remote.kind === "empty") {
    throw new GoogleDriveError(
      "NOT_FOUND",
      "Google Drive'da kayıtlı yedek bulunamadı. Önce 'Şimdi Yedekle' ile yedek oluşturun.",
    );
  }
  if (remote.kind === "conflict_branches") {
    throw new BackupError(
      "INVALID_STRUCTURE",
      "Google Drive'da birbiriyle çakışan birden fazla yedek sürümü var. Lütfen geri yüklemek istediğiniz sürümü seçin.",
    );
  }
  if (remote.kind === "ambiguous_remote") {
    throw new BackupError(
      "INVALID_STRUCTURE",
      "Google Drive yedek listesi eksik veya belirsiz; geri yükleme durduruldu.",
    );
  }
  if (remote.kind === "unsupported_v2") {
    throw new BackupError(
      "UNSUPPORTED_VERSION",
      "Bu Drive yedeği henüz bu sürümde etkin olmayan v2 kasa biçimindedir. Mevcut verileriniz korundu.",
    );
  }
  if (remote.kind === "corrupted_or_unknown") {
    throw new BackupError(
      "CHECKSUM_MISMATCH",
      "Google Drive yedeği bozulmuş veya sürüm bağı doğrulanamadı. Mevcut verileriniz korundu.",
    );
  }

  const rawJson = remote.rawJson;
  if (!rawJson) {
    throw new GoogleDriveError("BAD_RESPONSE", "Drive yedeği okunamadı.");
  }
  try {
    const decoded = await decodeDriveBackupText(rawJson, remote.metadata.id, options.passphrase);
    options.onMetadata?.({
      ...remote.metadata,
      remoteChecksum: decoded.remoteChecksum,
      mode: decoded.mode,
      previousVersions: remote.previousVersions ?? [],
    });
    return decoded.envelope;
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new GoogleDriveError("BAD_RESPONSE", "Drive yedeği okunamadı.");
  }
}
