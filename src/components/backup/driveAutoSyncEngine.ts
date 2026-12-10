import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  getDriveBackupMetadata,
  GoogleDriveError,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  trySilentAccessToken,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import { readLastDriveBackupAt, writeLastDriveBackupAt } from "./backupUiHelpers";
import {
  evaluateDriveSyncFreshness,
  isDriveWriteBrakeActive,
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

export async function runDriveAutoPush(
  state: StoredAppState,
  accessTokenOverride?: string,
): Promise<{ pushed: boolean; savedAt: string | null }> {
  if (!readDriveAutoSyncEnabled() || !isGoogleDriveConfigured() || isEmbeddedWebView()) {
    return { pushed: false, savedAt: null };
  }
  if (isDriveWriteBrakeActive()) {
    return { pushed: false, savedAt: null };
  }
  if (!canAutoPushState(state)) {
    return { pushed: false, savedAt: null };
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
    const envelope = await createBackupEnvelope(state);
    if (!readDriveAutoSyncEnabled() || isDriveWriteBrakeActive()) {
      return { pushed: false, savedAt: null };
    }
    const meta = await uploadBackupToDrive(token, envelope);
    if (!readDriveAutoSyncEnabled()) {
      return { pushed: false, savedAt: null };
    }
    const savedAt = meta.modifiedTime || envelope.exportedAt;
    writeLastDriveBackupAt(savedAt);
    updateDriveSyncMeta({
      dirtyAt: null,
      lastAutoSyncAt: savedAt,
      lastKnownRemoteModifiedAt: savedAt,
      sessionNeedsRefresh: false,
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
    updateDriveSyncMeta({
      dirtyAt: current.dirtyAt ?? new Date().toISOString(),
      ...(isAuthErr ? { sessionNeedsRefresh: true } : {}),
    });
    return { pushed: false, savedAt: null };
  }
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
      updateDriveSyncMeta({ sessionNeedsRefresh: true });
      return { status: "session_refresh_required" };
    }
    return { status: "skipped" };
  }
}
