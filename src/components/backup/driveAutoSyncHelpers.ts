import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { DriveConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import { writeLastDriveBackupAt } from "./backupUiHelpers";
import {
  DRIVE_AUTO_SYNC_ENABLED_KEY,
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  DRIVE_DISCONNECTED_FLAG_KEY,
  DRIVE_SYNC_META_EVENT,
  DRIVE_SYNC_META_STORAGE_KEY,
  parseValidIsoMs,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  type DriveSyncAncestorRef,
} from "./driveAutoSyncState";

export function subscribeDriveMetaAndCrossTabStorage(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    const k = event.key;
    if (
      k === null ||
      k === DRIVE_SYNC_META_STORAGE_KEY ||
      k === DRIVE_AUTO_SYNC_ENABLED_KEY ||
      k === DRIVE_DISCONNECTED_FLAG_KEY ||
      k === DRIVE_CONFLICT_COPY_STORAGE_KEY
    ) {
      onChange();
    }
  };
  window.addEventListener(DRIVE_SYNC_META_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(DRIVE_SYNC_META_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function isBrowserOnline(): boolean {
  const nav =
    typeof window !== "undefined" && window.navigator
      ? window.navigator
      : typeof navigator !== "undefined"
        ? navigator
        : undefined;
  return nav ? nav.onLine !== false : true;
}

export function buildStateChangeSignature(state: StoredAppState): string {
  return JSON.stringify({
    portfolios: state.portfolios ?? [],
    holdings: state.holdings.map((h) => ({
      id: h.id,
      symbol: h.symbol,
      qty: h.quantity,
      cost: h.costTry,
      portfolioId: h.portfolioId,
      updatedAt: h.updatedAt,
      trades: h.trades?.length ?? 0,
    })),
    cashflows: state.cashflows,
    customCashflowCategories: (state.customCashflowCategories ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      flow: c.flow,
      color: c.color,
    })),
    recurringTemplates: state.recurringTemplates ?? [],
    dividends: state.dividends ?? [],
    besContracts: state.besContracts ?? [],
    besSettings: state.besSettings,
    netWorthSnapshots: state.netWorthSnapshots,
    quickEntries: state.quickEntries ?? [],
    deletedRecords: state.deletedRecords ?? {},
    fireSettings: state.fireSettings,
  });
}

/**
 * Drive'dan geri yükleme başarıyla tamamlandığında uzak sürüm takip alanlarını
 * indirilen dosyanın kimliği, modifiedTime ve checksum değeriyle senkronize eder.
 */
export function recordDriveRestoreSynced(input: {
  exportedAt: string;
  remoteFileId?: string | null;
  remoteModifiedTime?: string | null;
  checksumSha256?: string | null;
  syncedContentFingerprint?: string | null;
  knownAncestors?: DriveSyncAncestorRef[];
  isHistoricalRollback?: boolean;
  keepConflictFlag?: boolean;
  preserveEncryptedMode?: boolean;
  pendingConflictResolution?: DriveConflictResolutionChoice | null;
}): string {
  const current = readDriveSyncMeta();
  const hasResolution = Boolean(input.pendingConflictResolution);
  const remoteMs = parseValidIsoMs(input.remoteModifiedTime);
  const exportedMs = parseValidIsoMs(input.exportedAt);
  const syncedAt =
    input.isHistoricalRollback && input.remoteModifiedTime
      ? input.remoteModifiedTime.trim()
      : remoteMs !== null && (exportedMs === null || remoteMs >= exportedMs)
        ? input.remoteModifiedTime!.trim()
        : input.exportedAt;
  writeLastDriveBackupAt(syncedAt);
  updateDriveSyncMeta({
    dirtyAt: input.isHistoricalRollback || input.keepConflictFlag || hasResolution ? new Date().toISOString() : null,
    localUpdatedAt: input.isHistoricalRollback ? new Date().toISOString() : syncedAt,
    pendingChangeSeq: input.isHistoricalRollback ? (current.pendingChangeSeq ?? 0) + 1 : current.pendingChangeSeq,
    lastAutoSyncAt: syncedAt,
    ...(input.remoteFileId ? { lastKnownRemoteFileId: input.remoteFileId } : {}),
    lastKnownRemoteModifiedAt: syncedAt,
    lastSyncErrorAt: null,
    accountSwitchInProgress: false,
    clearedLocalDataAt: null,
    ...(input.checksumSha256 ? { lastSyncedRemoteChecksum: input.checksumSha256 } : {}),
    ...(input.syncedContentFingerprint !== undefined
      ? { lastSyncedContentFingerprint: input.syncedContentFingerprint }
      : {}),
    ...(input.knownAncestors !== undefined
      ? { lastKnownAncestors: input.knownAncestors }
      : {}),
    ...(input.preserveEncryptedMode ? { e2eeEnabled: true } : {}),
    hasRemoteConflict: hasResolution ? false : input.keepConflictFlag === true,
    pendingConflictResolution: input.pendingConflictResolution ?? null,
    sessionNeedsRefresh: false,
  });
  return syncedAt;
}
