import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH,
  createEncryptedDriveBackup,
} from "@/lib/backup/encryptedDriveBackup";
import {
  getDriveBackupMetadata,
  GoogleDriveError,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  isRemoteDriveBackupEncrypted,
  trySilentAccessToken,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import { readLastDriveBackupAt, writeLastDriveBackupAt } from "./backupUiHelpers";
import {
  evaluateDriveSyncFreshness,
  isDriveWriteBrakeActive,
  parseValidIsoMs,
  readDriveAutoSyncEnabled,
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

export function canAutoPushState(state: StoredAppState): boolean {
  if (isDemoDataActive(state)) return false;
  if (hasPersonalVaultData(state)) return true;
  if (state.holdings.length > 0 || state.cashflows.length > 0) return true;
  return Object.keys(state.deletedRecords ?? {}).length > 0;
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

export interface DriveAutoPushResult {
  pushed: boolean;
  savedAt: string | null;
  pausedReason?: "e2ee_passphrase_required";
}

function pauseForMissingE2eePassphrase(): DriveAutoPushResult {
  const current = readDriveSyncMeta();
  updateDriveSyncMeta({
    dirtyAt: current.dirtyAt ?? new Date().toISOString(),
    e2eeEnabled: true,
    e2eeSyncPaused: true,
  });
  return { pushed: false, savedAt: null, pausedReason: "e2ee_passphrase_required" };
}

export async function runDriveAutoPush(
  state: StoredAppState,
  accessTokenOverride?: string,
  options: { passphrase?: string } = {},
): Promise<DriveAutoPushResult> {
  if (!readDriveAutoSyncEnabled() || !isGoogleDriveConfigured() || isEmbeddedWebView()) {
    return { pushed: false, savedAt: null };
  }
  if (isDriveWriteBrakeActive()) {
    return { pushed: false, savedAt: null };
  }
  if (!canAutoPushState(state)) {
    return { pushed: false, savedAt: null };
  }
  const trimmedPassphrase = options.passphrase?.trim() ?? "";
  const hasValidPassphrase = trimmedPassphrase.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;
  const metaBeforePush = readDriveSyncMeta();
  if (metaBeforePush.e2eeEnabled && !hasValidPassphrase) {
    return pauseForMissingE2eePassphrase();
  }
  if (!isBrowserOnline()) {
    const current = readDriveSyncMeta();
    if (!current.dirtyAt) updateDriveSyncMeta({ dirtyAt: new Date().toISOString() });
    return { pushed: false, savedAt: null };
  }
  try {
    const token = accessTokenOverride ?? (await trySilentAccessToken());
    if (!readDriveAutoSyncEnabled() || isDriveWriteBrakeActive()) {
      return { pushed: false, savedAt: null };
    }
    if (!token) {
      const current = readDriveSyncMeta();
      updateDriveSyncMeta({
        dirtyAt: current.dirtyAt ?? new Date().toISOString(),
        sessionNeedsRefresh: true,
      });
      return { pushed: false, savedAt: null };
    }

    const remoteIsEncrypted = metaBeforePush.e2eeEnabled
      ? true
      : await isRemoteDriveBackupEncrypted(token);
    if (!readDriveAutoSyncEnabled() || isDriveWriteBrakeActive()) {
      return { pushed: false, savedAt: null };
    }
    const mustEncrypt = metaBeforePush.e2eeEnabled === true || remoteIsEncrypted || trimmedPassphrase.length > 0;
    if (mustEncrypt && !hasValidPassphrase) {
      return pauseForMissingE2eePassphrase();
    }

    const pkg = mustEncrypt
      ? await createEncryptedDriveBackup(state, trimmedPassphrase)
      : await createBackupEnvelope(state);
    if (!readDriveAutoSyncEnabled() || isDriveWriteBrakeActive()) {
      return { pushed: false, savedAt: null };
    }
    const meta = await uploadBackupToDrive(token, pkg);
    if (!readDriveAutoSyncEnabled()) {
      return { pushed: false, savedAt: null };
    }
    const savedAt = meta.modifiedTime || pkg.exportedAt;
    const syncedChecksum = "checksumSha256" in pkg && typeof pkg.checksumSha256 === "string"
      ? pkg.checksumSha256
      : null;
    writeLastDriveBackupAt(savedAt);
    updateDriveSyncMeta({
      dirtyAt: null,
      lastAutoSyncAt: savedAt,
      lastKnownRemoteModifiedAt: savedAt,
      lastSyncedRemoteChecksum: syncedChecksum,
      sessionNeedsRefresh: false,
      ...(mustEncrypt ? { e2eeEnabled: true } : {}),
      e2eeSyncPaused: false,
    });
    return { pushed: true, savedAt };
  } catch (error) {
    if (!readDriveAutoSyncEnabled()) {
      return { pushed: false, savedAt: null };
    }
    const current = readDriveSyncMeta();
    const isAuthErr =
      error instanceof GoogleDriveError &&
      (error.code === "UNAUTHORIZED" || error.code === "AUTH_FAILED");
    recordBlackBoxEvent({
      code: isAuthErr ? "KR-DRV-01" : "KR-DRV-02",
      module: "drive",
      severity: isAuthErr ? "warn" : "error",
    });
    updateDriveSyncMeta({
      dirtyAt: current.dirtyAt ?? new Date().toISOString(),
      ...(isAuthErr ? { sessionNeedsRefresh: true } : {}),
    });
    return { pushed: false, savedAt: null };
  }
}

/**
 * Drive'dan geri yükleme başarıyla tamamlandığında uzak sürüm takip alanlarını
 * indirilen dosyanın modifiedTime (ve varsa checksum) değeriyle senkronize eder.
 */
export function recordDriveRestoreSynced(input: {
  exportedAt: string;
  remoteModifiedTime?: string | null;
  checksumSha256?: string | null;
}): string {
  const remoteMs = parseValidIsoMs(input.remoteModifiedTime);
  const exportedMs = parseValidIsoMs(input.exportedAt);
  const syncedAt =
    remoteMs !== null && (exportedMs === null || remoteMs >= exportedMs)
      ? input.remoteModifiedTime!.trim()
      : input.exportedAt;
  writeLastDriveBackupAt(syncedAt);
  updateDriveSyncMeta({
    dirtyAt: null,
    localUpdatedAt: syncedAt,
    lastAutoSyncAt: syncedAt,
    lastKnownRemoteModifiedAt: syncedAt,
    ...(input.checksumSha256 ? { lastSyncedRemoteChecksum: input.checksumSha256 } : {}),
    sessionNeedsRefresh: false,
  });
  return syncedAt;
}

export type DriveSmartPullOutcome =
  | { status: "skipped" }
  | { status: "session_refresh_required" }
  | { status: "remote_newer"; modifiedTime: string; isDeviceDemoOrEmpty: boolean }
  | { status: "should_push_local"; accessToken: string }
  | { status: "in_sync" };

export async function runDriveSmartPullCheck(
  currentState: StoredAppState,
): Promise<DriveSmartPullOutcome> {
  if (!readDriveAutoSyncEnabled() || !isGoogleDriveConfigured() || isEmbeddedWebView() || !isBrowserOnline()) {
    return { status: "skipped" };
  }
  try {
    const token = await trySilentAccessToken();
    if (!readDriveAutoSyncEnabled()) {
      return { status: "skipped" };
    }
    if (!token) {
      updateDriveSyncMeta({ sessionNeedsRefresh: true });
      return { status: "session_refresh_required" };
    }
    const meta = await getDriveBackupMetadata(token);
    if (!readDriveAutoSyncEnabled()) {
      return { status: "skipped" };
    }
    updateDriveSyncMeta({ sessionNeedsRefresh: false });
    const currentMeta = readDriveSyncMeta();
    if (!meta) {
      return currentMeta.dirtyAt && canAutoPushState(currentState) && !isDriveWriteBrakeActive()
        ? { status: "should_push_local", accessToken: token }
        : { status: "in_sync" };
    }
    const isDemoOrEmpty = isDemoDataActive(currentState) || !hasPersonalVaultData(currentState);
    const freshness = evaluateDriveSyncFreshness({
      remoteModifiedAt: meta.modifiedTime,
      localUpdatedAt: currentMeta.localUpdatedAt,
      lastDriveBackupAt: readLastDriveBackupAt(),
      lastKnownRemoteModifiedAt: currentMeta.lastKnownRemoteModifiedAt,
      lastSyncedRemoteChecksum: currentMeta.lastSyncedRemoteChecksum,
      dirtyAt: currentMeta.dirtyAt,
      isDemoData: isDemoDataActive(currentState),
      hasPersonalData: hasPersonalVaultData(currentState),
    });
    if (freshness === "remote_newer") {
      return {
        status: "remote_newer",
        modifiedTime: meta.modifiedTime,
        isDeviceDemoOrEmpty: isDemoOrEmpty,
      };
    }
    if (
      freshness === "local_newer" &&
      currentMeta.dirtyAt &&
      canAutoPushState(currentState) &&
      !isDriveWriteBrakeActive()
    ) {
      return { status: "should_push_local", accessToken: token };
    }
    return { status: "in_sync" };
  } catch (error) {
    if (!readDriveAutoSyncEnabled()) {
      return { status: "skipped" };
    }
    if (error instanceof GoogleDriveError && error.code === "UNAUTHORIZED") {
      recordBlackBoxEvent({ code: "KR-DRV-01", module: "drive", severity: "warn" });
      updateDriveSyncMeta({ sessionNeedsRefresh: true });
      return { status: "session_refresh_required" };
    }
    recordBlackBoxEvent({ code: "KR-DRV-02", module: "drive", severity: "warn" });
    return { status: "skipped" };
  }
}
