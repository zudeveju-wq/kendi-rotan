import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasAnyVaultRecords } from "@/components/dashboard/vaultDataCheck";
import type { DriveFreshnessStatus, DriveSyncMeta } from "./driveAutoSyncState";

export function parseValidIsoMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : ms;
}

export function findLatestStateRecordTimestamp(state: StoredAppState): string | null {
  let maxMs = -1;
  let maxIso: string | null = null;
  const consider = (raw?: string | null) => {
    const ms = parseValidIsoMs(raw);
    if (ms !== null && ms > maxMs) {
      maxMs = ms;
      maxIso = raw!.trim();
    }
  };

  for (const h of state.holdings) {
    consider(h.updatedAt);
    if (Array.isArray(h.trades)) {
      for (const t of h.trades) consider(t.updatedAt);
    }
  }
  for (const c of state.cashflows) consider(c.updatedAt);
  for (const p of state.portfolios ?? []) {
    consider(p.updatedAt);
    consider(p.createdAt);
  }
  for (const q of state.quickEntries ?? []) consider(q.updatedAt);
  if (state.deletedRecords) {
    for (const ts of Object.values(state.deletedRecords)) consider(ts);
  }
  return maxIso;
}

export function evaluateDriveSyncFreshness(input: {
  remoteModifiedAt?: string | null;
  remoteExportedAt?: string | null;
  localUpdatedAt?: string | null;
  lastDriveBackupAt?: string | null;
  lastKnownRemoteModifiedAt?: string | null;
  lastSyncedRemoteChecksum?: string | null;
  remoteChecksum?: string | null;
  dirtyAt?: string | null;
  hasPersonalData: boolean;
}): DriveFreshnessStatus {
  const remoteMs = Math.max(
    parseValidIsoMs(input.remoteModifiedAt) ?? -1,
    parseValidIsoMs(input.remoteExportedAt) ?? -1,
  );
  if (remoteMs < 0) return "in_sync";

  if (!input.hasPersonalData) {
    return "remote_newer";
  }

  const localUpdatedMs = parseValidIsoMs(input.localUpdatedAt);
  const lastBackupMs = parseValidIsoMs(input.lastDriveBackupAt);
  const lastKnownRemoteMs = parseValidIsoMs(input.lastKnownRemoteModifiedAt);

  if (input.dirtyAt) {
    return "local_newer";
  }

  if (
    input.remoteChecksum &&
    input.lastSyncedRemoteChecksum &&
    input.remoteChecksum === input.lastSyncedRemoteChecksum
  ) {
    return "in_sync";
  }

  const baselineMs = Math.max(lastBackupMs ?? -1, lastKnownRemoteMs ?? -1, localUpdatedMs ?? -1);
  if (baselineMs < 0) {
    return "remote_newer";
  }
  if (remoteMs > baselineMs + 2000) {
    return "remote_newer";
  }
  if (localUpdatedMs !== null && localUpdatedMs > remoteMs + 2000) {
    return "local_newer";
  }
  return "in_sync";
}

export function isLocalDataNewerThanBackup(input: {
  backupExportedAt: string;
  state: StoredAppState;
  meta: DriveSyncMeta;
}): { isLocalNewer: boolean; localTimestamp: string | null } {
  if (!hasAnyVaultRecords(input.state)) {
    return { isLocalNewer: false, localTimestamp: null };
  }
  const { meta } = input;
  const backupMs = parseValidIsoMs(input.backupExportedAt);
  const recordLatest = findLatestStateRecordTimestamp(input.state);

  let maxLocalMs = -1;
  let maxLocalIso: string | null = null;
  for (const candidate of [meta.localUpdatedAt, meta.dirtyAt, recordLatest]) {
    const ms = parseValidIsoMs(candidate);
    if (ms !== null && ms > maxLocalMs) {
      maxLocalMs = ms;
      maxLocalIso = candidate!;
    }
  }

  if (meta.dirtyAt) {
    return { isLocalNewer: true, localTimestamp: maxLocalIso ?? meta.dirtyAt };
  }
  if (backupMs !== null && maxLocalMs > backupMs + 1000) {
    return { isLocalNewer: true, localTimestamp: maxLocalIso };
  }
  return { isLocalNewer: false, localTimestamp: maxLocalIso };
}
