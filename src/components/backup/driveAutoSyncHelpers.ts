import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { writeLastDriveBackupAt } from "./backupUiHelpers";
import {
  parseValidIsoMs,
  readDriveSyncMeta,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";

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
    isDemoData: state.isDemoData === true,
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
  isHistoricalRollback?: boolean;
  keepConflictFlag?: boolean;
  preserveEncryptedMode?: boolean;
}): string {
  const current = readDriveSyncMeta();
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
    dirtyAt: input.isHistoricalRollback || input.keepConflictFlag ? new Date().toISOString() : null,
    localUpdatedAt: input.isHistoricalRollback ? new Date().toISOString() : syncedAt,
    pendingChangeSeq: input.isHistoricalRollback ? (current.pendingChangeSeq ?? 0) + 1 : current.pendingChangeSeq,
    lastAutoSyncAt: syncedAt,
    ...(input.remoteFileId ? { lastKnownRemoteFileId: input.remoteFileId } : {}),
    lastKnownRemoteModifiedAt: syncedAt,
    lastSyncErrorAt: null,
    accountSwitchInProgress: false,
    ...(input.checksumSha256 ? { lastSyncedRemoteChecksum: input.checksumSha256 } : {}),
    ...(input.preserveEncryptedMode ? { e2eeEnabled: true } : {}),
    hasRemoteConflict: input.keepConflictFlag === true,
    sessionNeedsRefresh: false,
  });
  return syncedAt;
}
