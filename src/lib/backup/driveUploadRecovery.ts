import { MAX_BACKUP_BYTES } from "./backupEnvelope";
import type { DriveClosedBranchRef } from "./driveBranchClosure";
import { GoogleDriveError } from "./googleDriveAuth";

export interface PendingLogicalDriveSubmission {
  fileId: string;
  fileName: string;
  mode: "standard_plain" | "encrypted_v1";
  parentFileId: string | null;
  parentChecksumSha256: string | null;
  closedBranches?: DriveClosedBranchRef[];
  payloadSha256: string;
  syncSessionEpoch: number;
  serializedJson: string;
  exportedAt: string;
  remoteChecksum: string;
}

const pendingByKey = new Map<string, PendingLogicalDriveSubmission>();

function buildClosedBranchesKey(closedBranches?: readonly DriveClosedBranchRef[]): string {
  if (!closedBranches || closedBranches.length === 0) return "";
  return closedBranches.map((entry) => `${entry.fileId}:${entry.checksumSha256}`).join(",");
}

function buildKey(match: {
  syncSessionEpoch: number;
  parentFileId: string | null;
  closedBranches?: readonly DriveClosedBranchRef[];
  mode: "standard_plain" | "encrypted_v1";
  payloadSha256: string;
}): string {
  const closedKey = buildClosedBranchesKey(match.closedBranches);
  return `${match.syncSessionEpoch}|${match.parentFileId ?? "ROOT"}|${closedKey}|${match.mode}|${match.payloadSha256}`;
}

export function findPendingLogicalSubmission(match: {
  syncSessionEpoch: number;
  parentFileId: string | null;
  closedBranches?: readonly DriveClosedBranchRef[];
  mode: "standard_plain" | "encrypted_v1";
  payloadSha256: string;
}): PendingLogicalDriveSubmission | null {
  return pendingByKey.get(buildKey(match)) ?? null;
}

export function rememberPendingLogicalSubmission(entry: PendingLogicalDriveSubmission): void {
  if (pendingByKey.size >= 8) {
    const oldest = pendingByKey.keys().next().value;
    if (oldest !== undefined) pendingByKey.delete(oldest);
  }
  pendingByKey.set(buildKey(entry), entry);
}

export function clearPendingLogicalSubmission(fileId: string): void {
  for (const [key, entry] of pendingByKey.entries()) {
    if (entry.fileId === fileId) {
      pendingByKey.delete(key);
    }
  }
}

export function clearAllPendingLogicalSubmissions(): void {
  pendingByKey.clear();
}

export async function matchesUploadedBytes(response: Response, json: string): Promise<boolean> {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const expected = new TextEncoder().encode(json);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return offset === expected.length;
      if (
        value.length > expected.length - offset ||
        value.some((byte, i) => byte !== expected[offset + i])
      ) {
        await reader.cancel();
        return false;
      }
      offset += value.length;
    }
  } catch {
    throw new GoogleDriveError("NETWORK", "Drive yedeği doğrulanırken bağlantı kesildi.");
  } finally {
    reader.releaseLock();
  }
}

export async function readBoundedDriveText(response: Response): Promise<string> {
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
