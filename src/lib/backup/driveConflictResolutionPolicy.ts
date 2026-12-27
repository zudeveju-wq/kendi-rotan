import {
  compareDriveFileIds,
  isSameDriveClosedBranches,
  MAX_CLOSED_BRANCH_REFS,
  sortDriveClosedBranches,
  type DriveClosedBranchRef,
} from "./driveBranchClosure";
import {
  DRIVE_FILE_ID_PATTERN,
  DRIVE_SHA256_PATTERN,
  type DriveVersionSummary,
} from "./driveVersionChain";
import type { DriveWriteDecision } from "./driveBackupModePolicy";

export interface DriveConflictBranchSnapshot {
  id: string;
  checksum: string;
  mode: "standard_plain" | "encrypted_v1";
}

export interface DriveConflictResolutionChoice {
  keepFileId: string;
  keepChecksum: string;
  closedBranches: DriveClosedBranchRef[];
  seenHeads: DriveConflictBranchSnapshot[];
  sessionEpoch: number;
  selectedAt: string;
}

export function normalizeConflictResolutionChoice(
  raw: unknown,
): DriveConflictResolutionChoice | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.keepFileId !== "string" ||
    !DRIVE_FILE_ID_PATTERN.test(rec.keepFileId) ||
    typeof rec.keepChecksum !== "string" ||
    !DRIVE_SHA256_PATTERN.test(rec.keepChecksum) ||
    typeof rec.sessionEpoch !== "number" ||
    !Number.isInteger(rec.sessionEpoch) ||
    rec.sessionEpoch < 0 ||
    typeof rec.selectedAt !== "string" ||
    Number.isNaN(Date.parse(rec.selectedAt)) ||
    !Array.isArray(rec.closedBranches) ||
    !Array.isArray(rec.seenHeads)
  ) {
    return null;
  }
  if (rec.closedBranches.length === 0 || rec.closedBranches.length > MAX_CLOSED_BRANCH_REFS) {
    return null;
  }
  const closedBranches: DriveClosedBranchRef[] = [];
  const seenClosed = new Set<string>();
  for (const item of rec.closedBranches) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
    const b = item as Record<string, unknown>;
    if (
      typeof b.fileId !== "string" ||
      !DRIVE_FILE_ID_PATTERN.test(b.fileId) ||
      typeof b.checksumSha256 !== "string" ||
      !DRIVE_SHA256_PATTERN.test(b.checksumSha256) ||
      b.fileId === rec.keepFileId ||
      seenClosed.has(b.fileId)
    ) {
      return null;
    }
    seenClosed.add(b.fileId);
    closedBranches.push({ fileId: b.fileId, checksumSha256: b.checksumSha256 });
  }
  const seenHeads: DriveConflictBranchSnapshot[] = [];
  const seenHeadIds = new Set<string>();
  for (const item of rec.seenHeads) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
    const h = item as Record<string, unknown>;
    if (
      typeof h.id !== "string" ||
      !DRIVE_FILE_ID_PATTERN.test(h.id) ||
      typeof h.checksum !== "string" ||
      !DRIVE_SHA256_PATTERN.test(h.checksum) ||
      (h.mode !== "standard_plain" && h.mode !== "encrypted_v1") ||
      seenHeadIds.has(h.id)
    ) {
      return null;
    }
    seenHeadIds.add(h.id);
    seenHeads.push({ id: h.id, checksum: h.checksum, mode: h.mode });
  }
  if (seenHeads.length !== closedBranches.length + 1) return null;
  return {
    keepFileId: rec.keepFileId,
    keepChecksum: rec.keepChecksum,
    closedBranches: sortDriveClosedBranches(closedBranches),
    seenHeads: [...seenHeads].sort((a, b) => compareDriveFileIds(a.id, b.id)),
    sessionEpoch: rec.sessionEpoch,
    selectedAt: rec.selectedAt,
  };
}

export function isSameConflictResolutionChoice(
  a: DriveConflictResolutionChoice | null | undefined,
  b: DriveConflictResolutionChoice | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (
    a.keepFileId !== b.keepFileId ||
    a.keepChecksum !== b.keepChecksum ||
    a.sessionEpoch !== b.sessionEpoch ||
    a.selectedAt !== b.selectedAt ||
    a.seenHeads.length !== b.seenHeads.length
  ) {
    return false;
  }
  if (!isSameDriveClosedBranches(a.closedBranches, b.closedBranches)) return false;
  for (let i = 0; i < a.seenHeads.length; i += 1) {
    if (
      a.seenHeads[i].id !== b.seenHeads[i].id ||
      a.seenHeads[i].checksum !== b.seenHeads[i].checksum ||
      a.seenHeads[i].mode !== b.seenHeads[i].mode
    ) {
      return false;
    }
  }
  return true;
}

export function buildConflictResolutionChoice(params: {
  keepFileId: string;
  heads: readonly DriveVersionSummary[];
  sessionEpoch: number;
  selectedAt?: string;
}): DriveConflictResolutionChoice | null {
  const keep = params.heads.find((h) => h.id === params.keepFileId);
  if (!keep) return null;
  const closedBranches = sortDriveClosedBranches(
    params.heads
      .filter((h) => h.id !== keep.id)
      .map((h) => ({ fileId: h.id, checksumSha256: h.checksum })),
  );
  if (closedBranches.length === 0 || closedBranches.length > MAX_CLOSED_BRANCH_REFS) {
    return null;
  }
  const seenHeads: DriveConflictBranchSnapshot[] = [...params.heads]
    .map((h) => ({ id: h.id, checksum: h.checksum, mode: h.mode }))
    .sort((a, b) => compareDriveFileIds(a.id, b.id));
  return normalizeConflictResolutionChoice({
    keepFileId: keep.id,
    keepChecksum: keep.checksum,
    closedBranches,
    seenHeads,
    sessionEpoch: params.sessionEpoch,
    selectedAt: params.selectedAt ?? new Date().toISOString(),
  });
}

export function selectDeviceConflictKeepHead(
  heads: readonly DriveVersionSummary[],
  baselineFileId?: string | null,
  baselineChecksum?: string | null,
): DriveVersionSummary | null {
  if (heads.length === 0) return null;
  if (baselineFileId) {
    const matched = heads.find(
      (h) => h.id === baselineFileId && (!baselineChecksum || h.checksum === baselineChecksum),
    );
    if (matched) return matched;
  }
  return [...heads].sort((a, b) => compareDriveFileIds(a.id, b.id))[0] ?? null;
}

export function doesConflictChoiceMatchHeads(
  choice: DriveConflictResolutionChoice | null | undefined,
  heads: readonly DriveVersionSummary[],
  currentSessionEpoch: number,
): { matched: true; keepHead: DriveVersionSummary; closedBranches: DriveClosedBranchRef[] } | { matched: false } {
  const valid = normalizeConflictResolutionChoice(choice);
  if (!valid || valid.sessionEpoch !== currentSessionEpoch) return { matched: false };
  if (heads.length !== valid.seenHeads.length) return { matched: false };
  const sortedRemote = [...heads].sort((a, b) => compareDriveFileIds(a.id, b.id));
  for (let i = 0; i < sortedRemote.length; i += 1) {
    if (
      sortedRemote[i].id !== valid.seenHeads[i].id ||
      sortedRemote[i].checksum !== valid.seenHeads[i].checksum
    ) {
      return { matched: false };
    }
  }
  const keepHead = sortedRemote.find(
    (h) => h.id === valid.keepFileId && h.checksum === valid.keepChecksum,
  );
  if (!keepHead) return { matched: false };
  const expectedClosed = sortDriveClosedBranches(
    sortedRemote
      .filter((h) => h.id !== keepHead.id)
      .map((h) => ({ fileId: h.id, checksumSha256: h.checksum })),
  );
  if (!isSameDriveClosedBranches(valid.closedBranches, expectedClosed)) {
    return { matched: false };
  }
  return { matched: true, keepHead, closedBranches: valid.closedBranches };
}

export function resolveConflictBranchesWriteDecision(params: {
  heads: readonly DriveVersionSummary[];
  hasEncryptedHistory: boolean;
  choice: DriveConflictResolutionChoice | null | undefined;
  sessionEpoch: number;
  localProtected: boolean;
  trimmedPass: string;
  hasValidPass: boolean;
  conflictPassphraseVerified: boolean;
  explicitManual: boolean;
  ignoreConflictResolution?: boolean;
}): DriveWriteDecision {
  if (params.ignoreConflictResolution || !params.choice) {
    return {
      action: "block",
      reason: "remote_conflict_branches",
      message:
        "Google Drive'da birbiriyle çakışan birden fazla yedek sürümü bulundu. Otomatik birleştirme yapılmadı; sürümleriniz korundu.",
    };
  }
  const match = doesConflictChoiceMatchHeads(params.choice, params.heads, params.sessionEpoch);
  if (!match.matched) {
    return {
      action: "block",
      reason: "remote_conflict_branches",
      invalidateConflictResolution: true,
      message:
        "Google Drive'daki çakışan sürüm listesi seçiminizden sonra değişti. Lütfen güncel sürümlerden yeniden seçin.",
    };
  }
  const hasEncryptedHead = params.heads.some((h) => h.mode === "encrypted_v1");
  const requiresEncryption = params.hasEncryptedHistory || hasEncryptedHead || params.localProtected;

  if (requiresEncryption) {
    if (!params.hasValidPass) {
      return {
        action: "block",
        reason: "e2ee_passphrase_required",
        message:
          "Google Drive'da Gelişmiş Gizlilik (şifreli) yedek bulunuyor. Şifresiz gönderim engellendi; parolanızı girin.",
        markE2eePaused: true,
      };
    }
    if ((hasEncryptedHead || params.hasEncryptedHistory) && !params.conflictPassphraseVerified) {
      return {
        action: "block",
        reason: "remote_passphrase_unverified",
        message:
          "Girilen parola seçilen veya kapatılan şifreli yedeği doğrulayamadı; mevcut yedekler korundu.",
        markE2eePaused: true,
      };
    }
    return {
      action: "write_encrypted_v1",
      passphrase: params.trimmedPass,
      expectedRemoteModifiedTime: match.keepHead.modifiedTime,
      parentFileId: match.keepHead.id,
      parentChecksumSha256: match.keepHead.checksum,
      closedBranches: match.closedBranches,
    };
  }

  if (params.hasValidPass && !params.explicitManual) {
    return {
      action: "block",
      reason: "mode_conflict",
      message: "Standart yedekten Gelişmiş Gizlilik moduna geçiş otomatik yapılmaz.",
    };
  }
  if (params.hasValidPass && params.explicitManual) {
    return {
      action: "write_encrypted_v1",
      passphrase: params.trimmedPass,
      expectedRemoteModifiedTime: match.keepHead.modifiedTime,
      parentFileId: match.keepHead.id,
      parentChecksumSha256: match.keepHead.checksum,
      closedBranches: match.closedBranches,
    };
  }
  return {
    action: "write_standard_plain",
    expectedRemoteModifiedTime: match.keepHead.modifiedTime,
    parentFileId: match.keepHead.id,
    parentChecksumSha256: match.keepHead.checksum,
    closedBranches: match.closedBranches,
  };
}
