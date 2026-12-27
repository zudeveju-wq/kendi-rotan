import { BackupError } from "./backupErrors";
import {
  DRIVE_FILE_ID_PATTERN,
  DRIVE_SHA256_PATTERN,
  type DriveBackupChainMeta,
} from "./driveVersionChain";

export const MAX_CLOSED_BRANCH_REFS = 49;

export interface DriveClosedBranchRef {
  fileId: string;
  checksumSha256: string;
}

export function compareDriveFileIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function sortDriveClosedBranches(
  branches: readonly DriveClosedBranchRef[],
): DriveClosedBranchRef[] {
  return [...branches]
    .map((entry) => ({
      fileId: entry.fileId,
      checksumSha256: entry.checksumSha256,
    }))
    .sort((a, b) => compareDriveFileIds(a.fileId, b.fileId));
}

export function validateDriveClosedBranches(
  raw: unknown,
  driveChain: DriveBackupChainMeta | undefined,
): DriveClosedBranchRef[] {
  if (!driveChain) {
    throw new BackupError(
      "INVALID_STRUCTURE",
      "Kapatılan sürüm kaydı üst sürüm bağı olmadan kullanılamaz.",
    );
  }
  if (!Array.isArray(raw)) {
    throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm listesi geçersiz.");
  }
  if (raw.length === 0 || raw.length > MAX_CLOSED_BRANCH_REFS) {
    throw new BackupError(
      "INVALID_STRUCTURE",
      `Kapatılan sürüm listesi 1 ile ${MAX_CLOSED_BRANCH_REFS} arasında olmalıdır.`,
    );
  }
  const seen = new Set<string>();
  const validated: DriveClosedBranchRef[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm kaydı geçersiz.");
    }
    const rec = item as Record<string, unknown>;
    if (!Object.hasOwn(rec, "fileId") || !Object.hasOwn(rec, "checksumSha256")) {
      throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm kaydı alanları eksik.");
    }
    const { fileId, checksumSha256 } = rec;
    if (typeof fileId !== "string" || !DRIVE_FILE_ID_PATTERN.test(fileId)) {
      throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm dosya kimliği geçersiz.");
    }
    if (typeof checksumSha256 !== "string" || !DRIVE_SHA256_PATTERN.test(checksumSha256)) {
      throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm bütünlük özeti geçersiz.");
    }
    if (fileId === driveChain.fileId || fileId === driveChain.parentFileId) {
      throw new BackupError(
        "INVALID_STRUCTURE",
        "Kapatılan sürüm kendisini veya üst sürümünü gösteremez.",
      );
    }
    if (seen.has(fileId)) {
      throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm listesinde yinelenen kimlik var.");
    }
    if (i > 0 && compareDriveFileIds(validated[i - 1].fileId, fileId) >= 0) {
      throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm listesi kimliğe göre sıralı olmalıdır.");
    }
    seen.add(fileId);
    validated.push({ fileId, checksumSha256 });
  }
  return validated;
}

export function isSameDriveClosedBranches(
  a: readonly DriveClosedBranchRef[] | undefined,
  b: readonly DriveClosedBranchRef[] | undefined,
): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i += 1) {
    if (
      listA[i].fileId !== listB[i].fileId ||
      listA[i].checksumSha256 !== listB[i].checksumSha256
    ) {
      return false;
    }
  }
  return true;
}

export async function computeDriveClosedBranchesIntegrity(
  chainIntegritySha256: string,
  closedBranches: readonly DriveClosedBranchRef[],
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new BackupError(
      "CRYPTO_UNAVAILABLE",
      "Bu ortamda güvenli şifreleme (Web Crypto) desteklenmiyor; kapatılan sürüm bağı doğrulanamadı.",
    );
  }
  const canonical = JSON.stringify({
    chainIntegritySha256,
    closedBranches: closedBranches.map((entry) => ({
      checksumSha256: entry.checksumSha256,
      fileId: entry.fileId,
    })),
  });
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyOptionalDriveClosedBranches(
  parsed: Record<string, unknown>,
  verifiedChain: { driveChain: DriveBackupChainMeta; chainIntegritySha256: string } | null,
): Promise<{
  driveClosedBranches: DriveClosedBranchRef[];
  closedBranchesIntegritySha256: string;
} | null> {
  const hasList = parsed.driveClosedBranches !== undefined;
  const hasHash = parsed.closedBranchesIntegritySha256 !== undefined;
  if (!hasList && !hasHash) return null;
  if (!hasList || !hasHash || !verifiedChain) {
    throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm kaydı eksik veya yarım.");
  }
  const driveClosedBranches = validateDriveClosedBranches(
    parsed.driveClosedBranches,
    verifiedChain.driveChain,
  );
  if (
    typeof parsed.closedBranchesIntegritySha256 !== "string" ||
    !DRIVE_SHA256_PATTERN.test(parsed.closedBranchesIntegritySha256)
  ) {
    throw new BackupError("INVALID_STRUCTURE", "Kapatılan sürüm bütünlük özeti geçersiz.");
  }
  const expected = await computeDriveClosedBranchesIntegrity(
    verifiedChain.chainIntegritySha256,
    driveClosedBranches,
  );
  if (expected !== parsed.closedBranchesIntegritySha256) {
    throw new BackupError(
      "CHECKSUM_MISMATCH",
      "Kapatılan sürüm bütünlük doğrulaması başarısız.",
    );
  }
  return {
    driveClosedBranches,
    closedBranchesIntegritySha256: parsed.closedBranchesIntegritySha256,
  };
}
