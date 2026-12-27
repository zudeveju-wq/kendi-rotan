import type { DriveClosedBranchRef } from "./driveBranchClosure";
import {
  resolveConflictBranchesWriteDecision,
  type DriveConflictResolutionChoice,
} from "./driveConflictResolutionPolicy";
import type { DriveBackupChainMeta, DriveVersionSummary } from "./driveVersionChain";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "./encryptedDriveBackup";
import type { DriveBackupMetadata } from "./googleDriveAuth";

export type RemoteDriveInspection =
  | { kind: "empty" }
  | {
      kind: "ambiguous_remote";
      count: number;
      hasMore: boolean;
      reason?: "incomplete_list" | "ambiguous";
    }
  | {
      kind: "conflict_branches";
      heads: DriveVersionSummary[];
      versions: DriveVersionSummary[];
      hasEncryptedHistory: boolean;
      headRawJsons?: Record<string, string>;
    }
  | {
      kind: "standard_plain";
      metadata: DriveBackupMetadata;
      deviceId: string;
      exportedAt: string;
      checksumSha256: string;
      rawJson?: string;
      driveChain?: DriveBackupChainMeta;
      previousVersions?: DriveVersionSummary[];
      hasEncryptedHistory?: boolean;
    }
  | {
      kind: "encrypted_v1";
      metadata: DriveBackupMetadata;
      exportedAt: string;
      integritySha256: string;
      rawJson: string;
      driveChain?: DriveBackupChainMeta;
      previousVersions?: DriveVersionSummary[];
      hasEncryptedHistory?: boolean;
    }
  | { kind: "unsupported_v2"; metadata: DriveBackupMetadata }
  | {
      kind: "corrupted_or_unknown";
      metadata: DriveBackupMetadata;
      reason?: "corrupted" | "broken_chain" | "cycle_detected" | "mode_downgrade";
    };

export interface DriveWritePolicyMeta {
  e2eeEnabled?: boolean;
  accountSwitchInProgress?: boolean;
  syncSessionEpoch?: number;
  lastKnownRemoteFileId?: string | null;
  lastKnownRemoteModifiedAt?: string | null;
  lastSyncedRemoteChecksum?: string | null;
  pendingConflictResolution?: DriveConflictResolutionChoice | null;
}

export interface ResolveDriveWriteModeInput {
  remoteState: RemoteDriveInspection;
  localMeta: DriveWritePolicyMeta;
  localDeviceId?: string;
  passphrase?: string;
  /** Uzakta mevcut encrypted_v1 varsa girilen parolanin o yedege gercekten erisebildigi teyit edildi mi? */
  remoteDecryptionVerified?: boolean;
  /** conflict_branches durumunda D4 parola dogrulamasi (tutulan sifreliyse onu, duzse kapatilan sifreliyi acma). */
  conflictPassphraseVerified?: boolean;
  /** Tek uc soru karti (executeConflictUseDevice) secim kaydini hic kullanmaz. */
  ignoreConflictResolution?: boolean;
  hasLocalData: boolean;
  explicitManual: boolean;
}

export type DriveWriteBlockReason =
  | "empty_or_demo_state"
  | "account_uncertain"
  | "remote_ambiguous"
  | "remote_conflict_branches"
  | "remote_unsupported_format"
  | "remote_corrupted_or_unknown"
  | "invalid_passphrase"
  | "e2ee_passphrase_required"
  | "remote_passphrase_unverified"
  | "mode_conflict"
  | "remote_unverified_account_or_conflict"
  | "remote_conflict_newer"
  | "remote_overwrite_blocked";

export type DriveWriteDecision =
  | {
      action: "write_standard_plain";
      expectedRemoteModifiedTime: string | null;
      parentFileId: string | null;
      parentChecksumSha256: string | null;
      closedBranches?: DriveClosedBranchRef[];
    }
  | {
      action: "write_encrypted_v1";
      passphrase: string;
      expectedRemoteModifiedTime: string | null;
      parentFileId: string | null;
      parentChecksumSha256: string | null;
      closedBranches?: DriveClosedBranchRef[];
    }
  | {
      action: "block";
      reason: DriveWriteBlockReason;
      message: string;
      markE2eePaused?: boolean;
      invalidateConflictResolution?: boolean;
    };

function verifyExactBaseline(
  localMeta: DriveWritePolicyMeta,
  remoteId: string,
  remoteModifiedTime: string,
  remoteChecksum: string,
): DriveWriteDecision | null {
  const hasExactBaseline =
    Boolean(localMeta.lastKnownRemoteFileId) &&
    Boolean(localMeta.lastKnownRemoteModifiedAt) &&
    Boolean(localMeta.lastSyncedRemoteChecksum);
  const sameFileId =
    Boolean(localMeta.lastKnownRemoteFileId) &&
    localMeta.lastKnownRemoteFileId === remoteId;
  const sameExactTime =
    Boolean(localMeta.lastKnownRemoteModifiedAt) &&
    localMeta.lastKnownRemoteModifiedAt === remoteModifiedTime;
  const sameChecksum =
    Boolean(localMeta.lastSyncedRemoteChecksum) &&
    localMeta.lastSyncedRemoteChecksum === remoteChecksum;

  if (!hasExactBaseline || !sameFileId) {
    return {
      action: "block",
      reason: "remote_unverified_account_or_conflict",
      message:
        "Google Drive'daki mevcut yedek bu oturumun doğrulanmış dosya kimliğiyle eşleşmiyor; üzerine yazma durduruldu.",
    };
  }
  if (!sameChecksum || !sameExactTime) {
    return {
      action: "block",
      reason: "remote_conflict_newer",
      message:
        "Google Drive'daki mevcut yedeğin içeriği veya zaman damgası değişmiş; üzerine yazma durduruldu.",
    };
  }
  return null;
}

/**
 * Manuel ve otomatik Google Drive yazma yollari icin ortak fail-closed mod karar motoru.
 *
 * Kurallar (KR-DRIVE-02):
 * - Her degisiklik ayri dosya olarak onceki dogrulanmis surume baglanir; mevcut dosya degistirilmez.
 * - Eksik liste, cakisan dallar, kopuk/dongulu/bozuk/v2 gecmis veya hesap degisiminde yazim durur.
 * - Bilinmeyen taban asla uzaktaki en yeni surume baglanmaz.
 * - Sifreli gecmise duz metin eklenmez; mevcut sifreli yedek parola cozme teyidi olmadan ilerletilemez.
 */
export function resolveDriveWriteMode(input: ResolveDriveWriteModeInput): DriveWriteDecision {
  if (!input.hasLocalData) {
    return {
      action: "block",
      reason: "empty_or_demo_state",
      message: "Boş veri uzak Google Drive yedeğinin üzerine yazılamaz.",
    };
  }

  if (input.localMeta.accountSwitchInProgress) {
    return {
      action: "block",
      reason: "account_uncertain",
      message: "Google hesabı değişimi doğrulanmadan yedekleme yazımı durduruldu.",
    };
  }

  if (input.remoteState.kind === "ambiguous_remote") {
    return {
      action: "block",
      reason: "remote_ambiguous",
      message:
        "Google Drive'da eksik listelenmiş veya belirsiz yedek adayları tespit edildi; yazma durduruldu.",
    };
  }

  const trimmedPass = typeof input.passphrase === "string" ? input.passphrase.trim() : "";
  const hasPartialPass = trimmedPass.length > 0 && trimmedPass.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;
  const hasValidPass = trimmedPass.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;

  if (input.remoteState.kind === "conflict_branches") {
    if (hasPartialPass) {
      return {
        action: "block",
        reason: "invalid_passphrase",
        message: `Yedek parolası en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.`,
      };
    }
    return resolveConflictBranchesWriteDecision({
      heads: input.remoteState.heads,
      hasEncryptedHistory: input.remoteState.hasEncryptedHistory,
      choice: input.localMeta.pendingConflictResolution,
      sessionEpoch: input.localMeta.syncSessionEpoch ?? 0,
      localProtected: input.localMeta.e2eeEnabled === true,
      trimmedPass,
      hasValidPass,
      conflictPassphraseVerified: input.conflictPassphraseVerified === true,
      explicitManual: input.explicitManual,
      ignoreConflictResolution: input.ignoreConflictResolution,
    });
  }

  if (input.remoteState.kind === "unsupported_v2") {
    return {
      action: "block",
      reason: "remote_unsupported_format",
      message: "Google Drive'da bu sürümün yazamayacağı yeni biçimli bir yedek var; mevcut yedek korundu.",
    };
  }

  if (input.remoteState.kind === "corrupted_or_unknown") {
    return {
      action: "block",
      reason: "remote_corrupted_or_unknown",
      message:
        "Google Drive'daki yedek geçmişi doğrulanamadı (bozuk, kopuk veya döngülü bağ); yazma engellendi.",
    };
  }

  if (hasPartialPass) {
    return {
      action: "block",
      reason: "invalid_passphrase",
      message: `Yedek parolası en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.`,
    };
  }

  const localProtected = input.localMeta.e2eeEnabled === true;

  if (input.remoteState.kind === "encrypted_v1") {
    if (!hasValidPass) {
      return {
        action: "block",
        reason: "e2ee_passphrase_required",
        message:
          "Google Drive'da Gelişmiş Gizlilik (şifreli) yedek bulunuyor. Şifresiz gönderim engellendi; parolanızı girin.",
        markE2eePaused: true,
      };
    }
    if (!input.remoteDecryptionVerified) {
      return {
        action: "block",
        reason: "remote_passphrase_unverified",
        message:
          "Girilen parola Google Drive'daki mevcut şifreli yedeği doğrulayamadı; mevcut yedek korundu.",
        markE2eePaused: true,
      };
    }
    const baselineBlock = verifyExactBaseline(
      input.localMeta,
      input.remoteState.metadata.id,
      input.remoteState.metadata.modifiedTime,
      input.remoteState.integritySha256,
    );
    if (baselineBlock) return baselineBlock;

    return {
      action: "write_encrypted_v1",
      passphrase: trimmedPass,
      expectedRemoteModifiedTime: input.remoteState.metadata.modifiedTime,
      parentFileId: input.remoteState.metadata.id,
      parentChecksumSha256: input.remoteState.integritySha256,
    };
  }

  if (input.remoteState.kind === "standard_plain") {
    if (input.remoteState.hasEncryptedHistory) {
      return {
        action: "block",
        reason: "e2ee_passphrase_required",
        message:
          "Google Drive geçmişinde şifreli yedek bulunduğu için Standart (şifresiz) gönderim engellendi.",
        markE2eePaused: true,
      };
    }
    if (localProtected) {
      return {
        action: "block",
        reason: "mode_conflict",
        message:
          "Yerel şifreli koruma ayarı ile Google Drive'daki Standart yedek çelişiyor; yazma durduruldu.",
        markE2eePaused: true,
      };
    }
    if (hasValidPass && !input.explicitManual) {
      return {
        action: "block",
        reason: "mode_conflict",
        message: "Standart yedekten Gelişmiş Gizlilik moduna geçiş otomatik yapılmaz.",
      };
    }
    const baselineBlock = verifyExactBaseline(
      input.localMeta,
      input.remoteState.metadata.id,
      input.remoteState.metadata.modifiedTime,
      input.remoteState.checksumSha256,
    );
    if (baselineBlock) return baselineBlock;

    if (hasValidPass && input.explicitManual) {
      return {
        action: "write_encrypted_v1",
        passphrase: trimmedPass,
        expectedRemoteModifiedTime: input.remoteState.metadata.modifiedTime,
        parentFileId: input.remoteState.metadata.id,
        parentChecksumSha256: input.remoteState.checksumSha256,
      };
    }
    return {
      action: "write_standard_plain",
      expectedRemoteModifiedTime: input.remoteState.metadata.modifiedTime,
      parentFileId: input.remoteState.metadata.id,
      parentChecksumSha256: input.remoteState.checksumSha256,
    };
  }

  // Gercekten bos (files: [], eksik liste yok) yeni hedef -> kok dosya POST izni
  if (localProtected && !hasValidPass) {
    return {
      action: "block",
      reason: "e2ee_passphrase_required",
      message: "Gelişmiş Gizlilik (şifreli) koruma aktif. Devam etmek için kasa parolanızı girin.",
      markE2eePaused: true,
    };
  }
  if (hasValidPass) {
    return {
      action: "write_encrypted_v1",
      passphrase: trimmedPass,
      expectedRemoteModifiedTime: null,
      parentFileId: null,
      parentChecksumSha256: null,
    };
  }
  return {
    action: "write_standard_plain",
    expectedRemoteModifiedTime: null,
    parentFileId: null,
    parentChecksumSha256: null,
  };
}
