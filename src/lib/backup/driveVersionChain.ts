import { BackupError } from "./backupErrors";
import type { DriveClosedBranchRef } from "./driveBranchClosure";
import { DRIVE_BACKUP_FILE_NAME, type DriveBackupMetadata } from "./googleDriveAuth";

export const DRIVE_VERSIONED_BACKUP_PREFIX = "kendi-rotan-yedek-v-" as const;
export const DRIVE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{5,200}$/;
export const DRIVE_SHA256_PATTERN = /^[0-9a-f]{64}$/;
const VERSIONED_BACKUP_NAME_PATTERN = /^kendi-rotan-yedek-v-[A-Za-z0-9_-]{5,200}\.json$/;

export interface DriveBackupChainMeta {
  /** Drive generateIds ile onceden uretilen dosya kimligi. */
  fileId: string;
  /** Onceki dogrulanmis surumun dosya kimligi (ilk kok dosya icin null). */
  parentFileId: string | null;
  /** Onceki dogrulanmis surumun butunluk ozeti (ilk kok dosya icin null). */
  parentChecksumSha256: string | null;
}

export interface DriveVersionSummary {
  id: string;
  modifiedTime: string;
  exportedAt: string;
  mode: "standard_plain" | "encrypted_v1";
  checksum: string;
  parentFileId: string | null;
}

export type ParsedDriveVersionNode =
  | {
      kind: "standard_plain";
      metadata: DriveBackupMetadata;
      deviceId: string;
      exportedAt: string;
      checksumSha256: string;
      driveChain?: DriveBackupChainMeta;
      closedBranches?: DriveClosedBranchRef[];
      rawJson: string;
    }
  | {
      kind: "encrypted_v1";
      metadata: DriveBackupMetadata;
      exportedAt: string;
      integritySha256: string;
      driveChain?: DriveBackupChainMeta;
      closedBranches?: DriveClosedBranchRef[];
      rawJson: string;
    }
  | { kind: "unsupported_v2"; metadata: DriveBackupMetadata }
  | { kind: "corrupted_or_unknown"; metadata: DriveBackupMetadata };

export type ValidDriveVersionNode = Extract<
  ParsedDriveVersionNode,
  { kind: "standard_plain" | "encrypted_v1" }
>;

export type DriveVersionGraphResolution =
  | { kind: "empty" }
  | { kind: "unsupported_v2"; metadata: DriveBackupMetadata }
  | {
      kind: "corrupted_or_unknown";
      metadata: DriveBackupMetadata;
      reason: "corrupted" | "broken_chain" | "cycle_detected" | "mode_downgrade";
    }
  | {
      kind: "single_head";
      head: ValidDriveVersionNode;
      previousVersions: DriveVersionSummary[];
      hasEncryptedHistory: boolean;
    }
  | {
      kind: "conflict_branches";
      heads: DriveVersionSummary[];
      versions: DriveVersionSummary[];
      hasEncryptedHistory: boolean;
      headRawJsons?: Record<string, string>;
    };

export function buildVersionedBackupFileName(fileId: string): string {
  if (!DRIVE_FILE_ID_PATTERN.test(fileId)) {
    throw new BackupError("INVALID_STRUCTURE", "Geçersiz Drive dosya kimliği.");
  }
  return `${DRIVE_VERSIONED_BACKUP_PREFIX}${fileId}.json`;
}

export function isDriveBackupFileName(name: unknown): boolean {
  if (name === undefined) return true;
  if (typeof name !== "string") return false;
  return name === DRIVE_BACKUP_FILE_NAME || VERSIONED_BACKUP_NAME_PATTERN.test(name);
}

export function validateDriveBackupChainMeta(raw: unknown): DriveBackupChainMeta {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek sürüm bağı geçersiz.");
  }
  const rec = raw as Record<string, unknown>;
  if (
    !Object.hasOwn(rec, "fileId") ||
    !Object.hasOwn(rec, "parentFileId") ||
    !Object.hasOwn(rec, "parentChecksumSha256")
  ) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek sürüm bağı alanları eksik.");
  }
  const { fileId, parentFileId, parentChecksumSha256 } = rec;
  if (typeof fileId !== "string" || !DRIVE_FILE_ID_PATTERN.test(fileId)) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek sürüm bağı dosya kimliği geçersiz.");
  }
  if (parentFileId === null && parentChecksumSha256 === null) {
    return { fileId, parentFileId: null, parentChecksumSha256: null };
  }
  if (
    typeof parentFileId !== "string" ||
    !DRIVE_FILE_ID_PATTERN.test(parentFileId) ||
    parentFileId === fileId ||
    typeof parentChecksumSha256 !== "string" ||
    !DRIVE_SHA256_PATTERN.test(parentChecksumSha256)
  ) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek üst sürüm bağı geçersiz.");
  }
  return { fileId, parentFileId, parentChecksumSha256 };
}

export function isSameDriveChainMeta(
  a: DriveBackupChainMeta | undefined,
  b: DriveBackupChainMeta | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.fileId === b.fileId &&
    a.parentFileId === b.parentFileId &&
    a.parentChecksumSha256 === b.parentChecksumSha256
  );
}

export async function computeDriveChainIntegrity(
  baseChecksumSha256: string,
  driveChain: DriveBackupChainMeta,
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new BackupError(
      "CRYPTO_UNAVAILABLE",
      "Bu ortamda güvenli şifreleme (Web Crypto) desteklenmiyor; sürüm bağı doğrulanamadı.",
    );
  }
  const canonical = JSON.stringify({
    baseChecksumSha256,
    fileId: driveChain.fileId,
    parentChecksumSha256: driveChain.parentChecksumSha256,
    parentFileId: driveChain.parentFileId,
  });
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyOptionalDriveChain(
  parsed: Record<string, unknown>,
  baseChecksumSha256: string,
): Promise<{ driveChain: DriveBackupChainMeta; chainIntegritySha256: string } | null> {
  if (parsed.driveChain === undefined && parsed.chainIntegritySha256 === undefined) {
    return null;
  }
  const driveChain = validateDriveBackupChainMeta(parsed.driveChain);
  if (
    typeof parsed.chainIntegritySha256 !== "string" ||
    !DRIVE_SHA256_PATTERN.test(parsed.chainIntegritySha256)
  ) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek sürüm bağı bütünlük özeti geçersiz.");
  }
  const expected = await computeDriveChainIntegrity(baseChecksumSha256, driveChain);
  if (expected !== parsed.chainIntegritySha256) {
    throw new BackupError("CHECKSUM_MISMATCH", "Yedek sürüm bağı bütünlük doğrulaması başarısız.");
  }
  return { driveChain, chainIntegritySha256: parsed.chainIntegritySha256 };
}

export function getNodeChecksum(node: ValidDriveVersionNode): string {
  return node.kind === "encrypted_v1" ? node.integritySha256 : node.checksumSha256;
}

export function toDriveVersionSummary(node: ValidDriveVersionNode): DriveVersionSummary {
  return {
    id: node.metadata.id,
    modifiedTime: node.metadata.modifiedTime,
    exportedAt: node.exportedAt,
    mode: node.kind,
    checksum: getNodeChecksum(node),
    parentFileId: node.driveChain?.parentFileId ?? null,
  };
}

function getAllParentEdges(node: ValidDriveVersionNode): DriveClosedBranchRef[] {
  const edges: DriveClosedBranchRef[] = [];
  if (node.driveChain?.parentFileId && node.driveChain.parentChecksumSha256) {
    edges.push({
      fileId: node.driveChain.parentFileId,
      checksumSha256: node.driveChain.parentChecksumSha256,
    });
  }
  if (node.closedBranches) {
    for (const closed of node.closedBranches) {
      edges.push(closed);
    }
  }
  return edges;
}

function collectAncestorVersions(
  head: ValidDriveVersionNode,
  byId: Map<string, ValidDriveVersionNode>,
): DriveVersionSummary[] {
  const previousVersions: DriveVersionSummary[] = [];
  const visited = new Set<string>([head.metadata.id]);
  const queue: string[] = [];
  for (const edge of getAllParentEdges(head)) {
    if (!visited.has(edge.fileId)) {
      visited.add(edge.fileId);
      queue.push(edge.fileId);
    }
  }
  let idx = 0;
  while (idx < queue.length) {
    const currentId = queue[idx++];
    const currentNode = byId.get(currentId);
    if (!currentNode) continue;
    previousVersions.push(toDriveVersionSummary(currentNode));
    for (const edge of getAllParentEdges(currentNode)) {
      if (!visited.has(edge.fileId)) {
        visited.add(edge.fileId);
        queue.push(edge.fileId);
      }
    }
  }
  return previousVersions;
}

/**
 * Drive'daki tum dogrulanmis yedek dosyalarini salt topolojik ust-alt baglariyla cozumler.
 * Saat, dosya adi veya liste sirasiyla kazanan secilmez.
 * Eksik, kopuk, dongulu, bozuk veya sifreliden duz metne dusurulmus gecmiste fail-closed durur.
 */
export function resolveDriveVersionGraph(
  nodes: ParsedDriveVersionNode[],
): DriveVersionGraphResolution {
  if (nodes.length === 0) return { kind: "empty" };

  for (const node of nodes) {
    if (node.kind === "unsupported_v2") {
      return { kind: "unsupported_v2", metadata: node.metadata };
    }
    if (node.kind === "corrupted_or_unknown") {
      return { kind: "corrupted_or_unknown", metadata: node.metadata, reason: "corrupted" };
    }
  }

  const validNodes = nodes as ValidDriveVersionNode[];
  const byId = new Map<string, ValidDriveVersionNode>();
  for (const node of validNodes) {
    if (byId.has(node.metadata.id)) {
      return { kind: "corrupted_or_unknown", metadata: node.metadata, reason: "corrupted" };
    }
    if (node.driveChain && node.driveChain.fileId !== node.metadata.id) {
      return { kind: "corrupted_or_unknown", metadata: node.metadata, reason: "corrupted" };
    }
    byId.set(node.metadata.id, node);
  }

  // Ust bag, kapatilan dal varligi ve butunluk kontrolu
  for (const node of validNodes) {
    for (const edge of getAllParentEdges(node)) {
      const parent = byId.get(edge.fileId);
      if (!parent || getNodeChecksum(parent) !== edge.checksumSha256) {
        return { kind: "corrupted_or_unknown", metadata: node.metadata, reason: "broken_chain" };
      }
      if (node.kind === "standard_plain" && parent.kind === "encrypted_v1") {
        return { kind: "corrupted_or_unknown", metadata: node.metadata, reason: "mode_downgrade" };
      }
    }
  }

  // Tum ust baglarda (parent + kapatilan dallar) 3 renkli DFS ile dongu kontrolu
  const visitState = new Map<string, 1 | 2>();
  const detectCycle = (node: ValidDriveVersionNode): DriveBackupMetadata | null => {
    const id = node.metadata.id;
    const state = visitState.get(id);
    if (state === 1) return node.metadata;
    if (state === 2) return null;
    visitState.set(id, 1);
    for (const edge of getAllParentEdges(node)) {
      const parent = byId.get(edge.fileId);
      if (parent) {
        const hit = detectCycle(parent);
        if (hit) return hit;
      }
    }
    visitState.set(id, 2);
    return null;
  };
  for (const node of validNodes) {
    const cycleHit = detectCycle(node);
    if (cycleHit) {
      return { kind: "corrupted_or_unknown", metadata: cycleHit, reason: "cycle_detected" };
    }
  }

  const hasEncryptedHistory = validNodes.some((n) => n.kind === "encrypted_v1");
  const hasChild = new Set<string>();
  for (const node of validNodes) {
    for (const edge of getAllParentEdges(node)) {
      hasChild.add(edge.fileId);
    }
  }

  const heads = validNodes.filter((n) => !hasChild.has(n.metadata.id));
  if (heads.length === 0) {
    return { kind: "corrupted_or_unknown", metadata: validNodes[0].metadata, reason: "cycle_detected" };
  }

  if (heads.length > 1) {
    const sortedHeads = [...heads].sort((a, b) => a.metadata.id.localeCompare(b.metadata.id));
    const sortedAll = [...validNodes].sort((a, b) => a.metadata.id.localeCompare(b.metadata.id));
    const headRawJsons: Record<string, string> = {};
    for (const h of sortedHeads) {
      headRawJsons[h.metadata.id] = h.rawJson;
    }
    return {
      kind: "conflict_branches",
      heads: sortedHeads.map(toDriveVersionSummary),
      versions: sortedAll.map(toDriveVersionSummary),
      hasEncryptedHistory,
      headRawJsons,
    };
  }

  const head = heads[0];
  return {
    kind: "single_head",
    head,
    previousVersions: collectAncestorVersions(head, byId),
    hasEncryptedHistory,
  };
}
