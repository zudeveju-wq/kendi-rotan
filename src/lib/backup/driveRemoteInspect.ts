import { isUnifiedVaultEnvelopeV2 } from "@/core/crypto";
import { parseAndValidateBackupEnvelope } from "./backupEnvelope";
import type { RemoteDriveInspection } from "./driveBackupModePolicy";
import { readBoundedDriveText } from "./driveUploadRecovery";
import {
  resolveDriveVersionGraph,
  type ParsedDriveVersionNode,
} from "./driveVersionChain";
import {
  isEncryptedDriveBackup,
  validateEncryptedDriveBackupPackage,
} from "./encryptedDriveBackup";
import type { DriveBackupMetadata } from "./googleDriveAuth";
import {
  DRIVE_FILES_URL,
  driveFetch,
  listDriveBackupCandidates,
} from "./googleDriveClient";

async function parseRemoteDriveNode(
  accessToken: string,
  metadata: DriveBackupMetadata,
): Promise<ParsedDriveVersionNode> {
  const response = await driveFetch(
    `${DRIVE_FILES_URL}/${encodeURIComponent(metadata.id)}?alt=media`,
    accessToken,
    { cache: "no-store" },
  );
  const text = await readBoundedDriveText(response);
  if (isUnifiedVaultEnvelopeV2(text)) {
    return { kind: "unsupported_v2", metadata };
  }
  if (isEncryptedDriveBackup(text)) {
    try {
      const pkg = await validateEncryptedDriveBackupPackage(text);
      return {
        kind: "encrypted_v1",
        metadata,
        exportedAt: pkg.exportedAt,
        integritySha256: pkg.integritySha256,
        ...(pkg.driveChain ? { driveChain: pkg.driveChain } : {}),
        ...(pkg.driveClosedBranches ? { closedBranches: pkg.driveClosedBranches } : {}),
        rawJson: text,
      };
    } catch {
      return { kind: "corrupted_or_unknown", metadata };
    }
  }
  try {
    const env = await parseAndValidateBackupEnvelope(text);
    return {
      kind: "standard_plain",
      metadata,
      deviceId: env.payload.deviceId,
      exportedAt: env.exportedAt,
      checksumSha256: env.checksumSha256,
      ...(env.driveChain ? { driveChain: env.driveChain } : {}),
      ...(env.driveClosedBranches ? { closedBranches: env.driveClosedBranches } : {}),
      rawJson: text,
    };
  } catch {
    return { kind: "corrupted_or_unknown", metadata };
  }
}

/**
 * appDataFolder icindeki tum yedekleri okuyup topolojik surum grafini fail-closed cozumler.
 * Ag/auth/sunucu hatalari ASLA "empty" sayilmaz; hata firlatir.
 */
export async function inspectRemoteDriveBackupState(
  accessToken: string,
): Promise<RemoteDriveInspection> {
  const listed = await listDriveBackupCandidates(accessToken);
  if (listed.hasMore || listed.incompleteSearch) {
    return {
      kind: "ambiguous_remote",
      count: listed.files.length,
      hasMore: true,
      reason: "incomplete_list",
    };
  }
  if ((listed.legacyCount ?? 0) > 1) {
    return {
      kind: "ambiguous_remote",
      count: listed.files.length,
      hasMore: false,
      reason: "ambiguous",
    };
  }
  if (listed.files.length === 0) {
    return { kind: "empty" };
  }
  const nodes: ParsedDriveVersionNode[] = new Array(listed.files.length);
  const concurrency = Math.min(6, listed.files.length);
  let nextIdx = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (nextIdx < listed.files.length) {
        const currentIdx = nextIdx++;
        nodes[currentIdx] = await parseRemoteDriveNode(accessToken, listed.files[currentIdx]);
      }
    }),
  );
  const graph = resolveDriveVersionGraph(nodes);
  if (graph.kind === "empty") return { kind: "empty" };
  if (graph.kind === "unsupported_v2") return { kind: "unsupported_v2", metadata: graph.metadata };
  if (graph.kind === "corrupted_or_unknown") {
    return { kind: "corrupted_or_unknown", metadata: graph.metadata, reason: graph.reason };
  }
  if (graph.kind === "conflict_branches") {
    return {
      kind: "conflict_branches",
      heads: graph.heads,
      versions: graph.versions,
      hasEncryptedHistory: graph.hasEncryptedHistory,
      headRawJsons: graph.headRawJsons,
    };
  }
  const { head, previousVersions, hasEncryptedHistory } = graph;
  if (head.kind === "encrypted_v1") {
    return {
      kind: "encrypted_v1",
      metadata: head.metadata,
      exportedAt: head.exportedAt,
      integritySha256: head.integritySha256,
      rawJson: head.rawJson,
      ...(head.driveChain ? { driveChain: head.driveChain } : {}),
      previousVersions,
      hasEncryptedHistory,
    };
  }
  return {
    kind: "standard_plain",
    metadata: head.metadata,
    deviceId: head.deviceId,
    exportedAt: head.exportedAt,
    checksumSha256: head.checksumSha256,
    rawJson: head.rawJson,
    ...(head.driveChain ? { driveChain: head.driveChain } : {}),
    previousVersions,
    hasEncryptedHistory,
  };
}
