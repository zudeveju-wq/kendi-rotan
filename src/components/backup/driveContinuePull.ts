import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasAnyVaultRecords, hasPersonalVaultData } from "@/components/dashboard/vaultDataCheck";
import { parseAndValidateBackupEnvelope, type BackupEnvelope } from "@/lib/backup/backupEnvelope";
import type { RemoteDriveInspection } from "@/lib/backup/driveBackupModePolicy";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { decryptEncryptedDriveBackup, MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";
import {
  GoogleDriveError,
  inspectRemoteDriveBackupState,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveBackup";
import { writeLastDriveBackupAt } from "./backupUiHelpers";
import { isBrowserOnline } from "./driveAutoSyncHelpers";
import {
  isDriveWriteBrakeActive, readDriveAutoSyncEnabled, readDriveSyncMeta,
  updateDriveSyncMeta, writeDriveSyncMetaVerified, type DriveSyncAncestorRef,
} from "./driveAutoSyncState";
import {
  decideDriveContinue, hasPendingLocalChanges, isRemoteHeadAncestorOfBaseline, type DriveContinueDecision,
} from "./driveContinueDecision";
import {
  computeDriveSyncContentFingerprint, extractBaselineFromMeta, isDriveLocalMutationStampValid,
  isDriveSessionStampValid, isPersistedRawSemanticallyUnchanged, readRawPersistedAppState, toVersionRefs,
} from "./driveContinueHelpers";
import { buildRestoreSemanticSignature } from "./driveRestoreGuards";
import { getUnlockedDriveSessionPassphrase } from "./driveSessionMemory";
import { isLiveStateConsistentWithPersistedRaw } from "./driveStateConsistency";

export type DriveSmartPullOutcome =
  | { status: "skipped" }
  | { status: "recheck" }
  | { status: "deferred" }
  | { status: "passphrase_required" }
  | { status: "session_refresh_required" }
  | { status: "conflict_branches"; branches: DriveVersionSummary[]; hasEncryptedHistory: boolean }
  | {
      status: "auto_load";
      envelope: BackupEnvelope;
      remoteFileId: string;
      remoteModifiedTime: string;
      remoteChecksum: string;
      remoteContentFingerprint: string | null;
      remoteAncestors: DriveSyncAncestorRef[];
      remoteMode: "standard_plain" | "encrypted_v1";
      hasEncryptedHistory: boolean;
      previousVersions: DriveVersionSummary[];
      isNewDeviceEmpty: boolean;
      startedEpoch: number;
      startedChangeSeq: number;
      startedAdoptionSeq: number;
      startedBaselineFileId?: string | null;
      startedBaselineChecksum?: string | null;
      expectedRaw: string | null;
    }
  | {
      status: "ask_conflict";
      remoteFileId: string;
      remoteModifiedTime: string;
      remoteChecksum: string;
      remoteExportedAt: string;
      remoteMode: "standard_plain" | "encrypted_v1";
      remoteHasEncryptedHistory: boolean;
      remoteAncestors: DriveSyncAncestorRef[];
      previousVersions: DriveVersionSummary[];
      localUpdatedAt: string | null;
      localContentFingerprint: string | null;
      startedEpoch: number;
      startedChangeSeq: number;
      startedAdoptionSeq: number;
      startedBaselineFileId?: string | null;
      startedBaselineChecksum?: string | null;
      expectedRaw: string | null;
    }
  | {
      status: "remote_newer";
      modifiedTime: string;
      fileId: string;
      isDeviceDemoOrEmpty: boolean;
      hasPendingLocalChanges: boolean;
      previousVersions: DriveVersionSummary[];
    }
  | { status: "should_push_local"; accessToken: string }
  | { status: "in_sync"; previousVersions?: DriveVersionSummary[] };

type SingleHeadRemote = Extract<RemoteDriveInspection, { kind: "standard_plain" | "encrypted_v1" }>;

interface PullStartCapture {
  startedEpoch: number;
  startedChangeSeq: number;
  startedAdoptionSeq: number;
  startedBaselineFileId: string | null;
  startedBaselineChecksum: string | null;
  expectedRaw: string | null;
  expectedSemanticSignature: string;
}

interface EvaluatedPullContext {
  decision: DriveContinueDecision;
  remote: RemoteDriveInspection;
  envelope: BackupEnvelope | null;
  localFp: string | null;
  remoteFp: string | null;
}

function isSingleHeadRemote(remote: RemoteDriveInspection): remote is SingleHeadRemote {
  return remote.kind === "standard_plain" || remote.kind === "encrypted_v1";
}

function getRemoteChecksum(remote: SingleHeadRemote): string {
  return remote.kind === "encrypted_v1" ? remote.integritySha256 : remote.checksumSha256;
}

function isSessionStillActive(startedEpoch: number): boolean {
  return readDriveAutoSyncEnabled() && isDriveSessionStampValid(startedEpoch);
}

async function decodeRemoteHeadEnvelope(
  remote: SingleHeadRemote,
  passphrase: string,
): Promise<BackupEnvelope | null> {
  if (!remote.rawJson) return null;
  try {
    if (remote.kind === "encrypted_v1") {
      if (passphrase.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) return null;
      return await decryptEncryptedDriveBackup(remote.rawJson, passphrase);
    }
    return await parseAndValidateBackupEnvelope(remote.rawJson);
  } catch {
    return null;
  }
}

async function evaluatePullSnapshot(params: {
  remote: RemoteDriveInspection;
  currentState: StoredAppState;
  storageProtectionLocked: boolean;
  hasOpenUi: boolean;
  passphrase: string;
}): Promise<EvaluatedPullContext> {
  const { remote, currentState, storageProtectionLocked, hasOpenUi, passphrase } = params;
  const meta = readDriveSyncMeta();
  const hasUnlockedPassphrase = passphrase.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;
  const single = isSingleHeadRemote(remote) ? remote : null;
  const remoteHead = single
    ? { id: single.metadata.id, modifiedTime: single.metadata.modifiedTime, checksum: getRemoteChecksum(single) }
    : null;
  const envelope =
    single && (single.kind === "standard_plain" || hasUnlockedPassphrase)
      ? await decodeRemoteHeadEnvelope(single, passphrase)
      : null;
  const localFp = await computeDriveSyncContentFingerprint(currentState);
  const remoteFp = envelope ? await computeDriveSyncContentFingerprint(envelope.payload) : null;
  const decision = decideDriveContinue({
    autoSyncEnabled: readDriveAutoSyncEnabled(),
    online: isBrowserOnline(),
    sessionNeedsRefresh: false,
    storageProtectionLocked,
    versionWriteBlocked: isVersionWriteBlocked(),
    accountSwitchInProgress: meta.accountSwitchInProgress === true,
    hasOpenUi,
    remoteKind: remote.kind,
    remoteHead,
    remotePreviousVersions: single ? toVersionRefs(single.previousVersions) : [],
    hasUnlockedPassphrase,
    baseline: extractBaselineFromMeta(meta),
    baselineAncestors: meta.lastKnownAncestors ?? [],
    dirtyAt: meta.dirtyAt,
    localContentFingerprint: localFp,
    lastSyncedContentFingerprint: meta.lastSyncedContentFingerprint ?? null,
    remoteContentFingerprint: remoteFp,
    isDeviceEmpty: !hasAnyVaultRecords(currentState),
    hasClearedFlag: Boolean(meta.clearedLocalDataAt),
  });
  return { decision, remote, envelope, localFp, remoteFp };
}

function repairMetaFromEqualContent(
  remote: SingleHeadRemote,
  fingerprint: string | null,
  capture: PullStartCapture,
): boolean {
  if (
    !readDriveAutoSyncEnabled() ||
    !isDriveLocalMutationStampValid(capture) ||
    !isPersistedRawSemanticallyUnchanged(capture.expectedRaw, capture.expectedSemanticSignature)
  ) {
    return false;
  }
  const checksum = getRemoteChecksum(remote);
  const currentMeta = readDriveSyncMeta();
  const remoteHead = { id: remote.metadata.id, modifiedTime: remote.metadata.modifiedTime, checksum };
  if (isRemoteHeadAncestorOfBaseline(remoteHead, currentMeta.lastKnownAncestors ?? [])) return true;
  writeLastDriveBackupAt(remote.metadata.modifiedTime);
  writeDriveSyncMetaVerified({
    dirtyAt: null, lastAutoSyncAt: remote.metadata.modifiedTime,
    lastKnownRemoteFileId: remote.metadata.id, lastKnownRemoteModifiedAt: remote.metadata.modifiedTime,
    lastSyncedRemoteChecksum: checksum, lastSyncedContentFingerprint: fingerprint,
    lastKnownAncestors: toVersionRefs(remote.previousVersions),
    hasRemoteConflict: false, sessionNeedsRefresh: false,
    ...(remote.kind === "encrypted_v1" || remote.hasEncryptedHistory
      ? { e2eeEnabled: true, e2eeSyncPaused: false }
      : {}),
  });
  return true;
}

function resolveInSyncOutcome(
  ctx: EvaluatedPullContext,
  token: string,
  canPushNow: boolean,
  capture: PullStartCapture,
): DriveSmartPullOutcome {
  if (ctx.decision.reason === "content_equal_repair_meta" && isSingleHeadRemote(ctx.remote)) {
    const repaired = repairMetaFromEqualContent(ctx.remote, ctx.remoteFp ?? ctx.localFp, capture);
    if (!repaired) {
      return isSessionStillActive(capture.startedEpoch) ? { status: "recheck" } : { status: "skipped" };
    }
    const prevs = ctx.remote.previousVersions;
    return prevs && prevs.length > 0 ? { status: "in_sync", previousVersions: prevs } : { status: "in_sync" };
  }
  const latestMeta = readDriveSyncMeta();
  if (latestMeta.dirtyAt && canPushNow && !isDriveWriteBrakeActive()) {
    return { status: "should_push_local", accessToken: token };
  }
  const prevs = isSingleHeadRemote(ctx.remote) ? ctx.remote.previousVersions : undefined;
  return prevs && prevs.length > 0 ? { status: "in_sync", previousVersions: prevs } : { status: "in_sync" };
}

function buildHeadActionOutcome(
  ctx: EvaluatedPullContext,
  remote: SingleHeadRemote,
  currentState: StoredAppState,
  capture: PullStartCapture,
): DriveSmartPullOutcome {
  const remoteChecksum = getRemoteChecksum(remote);
  const remoteAncestors = toVersionRefs(remote.previousVersions);
  const hasEncryptedHistory = remote.kind === "encrypted_v1" || remote.hasEncryptedHistory === true;
  if (ctx.decision.action === "auto_load" && ctx.envelope) {
    return {
      status: "auto_load",
      envelope: ctx.envelope,
      remoteFileId: remote.metadata.id,
      remoteModifiedTime: remote.metadata.modifiedTime,
      remoteChecksum,
      remoteContentFingerprint: ctx.remoteFp,
      remoteAncestors,
      remoteMode: remote.kind,
      hasEncryptedHistory,
      previousVersions: remote.previousVersions ?? [],
      isNewDeviceEmpty: ctx.decision.reason === "new_device_empty",
      ...capture,
    };
  }
  const latestMeta = readDriveSyncMeta();
  if (ctx.decision.action === "ask") {
    return {
      status: "ask_conflict",
      remoteFileId: remote.metadata.id,
      remoteModifiedTime: remote.metadata.modifiedTime,
      remoteChecksum,
      remoteExportedAt: remote.exportedAt,
      remoteMode: remote.kind,
      remoteHasEncryptedHistory: hasEncryptedHistory,
      remoteAncestors,
      previousVersions: remote.previousVersions ?? [],
      localUpdatedAt: latestMeta.localUpdatedAt ?? latestMeta.dirtyAt,
      localContentFingerprint: ctx.localFp,
      ...capture,
    };
  }
  const pendingLocal = hasPendingLocalChanges(
    latestMeta.dirtyAt,
    ctx.localFp,
    latestMeta.lastSyncedContentFingerprint ?? null,
  );
  return {
    status: "remote_newer",
    modifiedTime: remote.metadata.modifiedTime,
    fileId: remote.metadata.id,
    isDeviceDemoOrEmpty: !hasPersonalVaultData(currentState),
    hasPendingLocalChanges: pendingLocal,
    previousVersions: remote.previousVersions ?? [],
  };
}

function mapEvaluatedToOutcome(
  ctx: EvaluatedPullContext,
  token: string,
  currentState: StoredAppState,
  canPushNow: boolean,
  capture: PullStartCapture,
): DriveSmartPullOutcome {
  if (!isSessionStillActive(capture.startedEpoch)) return { status: "skipped" };
  if (ctx.decision.action === "skip") {
    if (ctx.decision.reason === "passphrase_required") {
      updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: true });
      return { status: "passphrase_required" };
    }
    return { status: "skipped" };
  }
  if (ctx.decision.action === "defer") return { status: "deferred" };
  if (ctx.decision.action === "in_sync") return resolveInSyncOutcome(ctx, token, canPushNow, capture);
  if (!isSingleHeadRemote(ctx.remote)) return { status: "skipped" };
  return buildHeadActionOutcome(ctx, ctx.remote, currentState, capture);
}

function handlePullError(error: unknown, startedEpoch: number): DriveSmartPullOutcome {
  if (!isSessionStillActive(startedEpoch)) return { status: "skipped" };
  if (error instanceof GoogleDriveError && error.code === "UNAUTHORIZED") {
    recordBlackBoxEvent({ code: "KR-DRV-01", module: "drive", severity: "warn" });
    updateDriveSyncMeta({ sessionNeedsRefresh: true });
    return { status: "session_refresh_required" };
  }
  recordBlackBoxEvent({ code: "KR-DRV-02", module: "drive", severity: "warn" });
  return { status: "skipped" };
}

function isRetryableDecision(reason: DriveContinueDecision["reason"]): boolean {
  return reason === "stale_remote_list" || reason === "unrelated_remote";
}

function canRunPullPreconditions(): boolean {
  return (
    readDriveAutoSyncEnabled() &&
    isGoogleDriveConfigured() &&
    !isEmbeddedWebView() &&
    isBrowserOnline()
  );
}

export async function executeDriveSmartPullCheck(
  currentState: StoredAppState,
  canPushNow: boolean,
  options?: { storageProtectionLocked?: boolean; hasOpenUi?: boolean; passphrase?: string },
): Promise<DriveSmartPullOutcome> {
  if (!canRunPullPreconditions()) return { status: "skipped" };
  const metaAtStart = readDriveSyncMeta();
  const capture: PullStartCapture = {
    startedEpoch: metaAtStart.syncSessionEpoch ?? 0,
    startedChangeSeq: metaAtStart.pendingChangeSeq ?? 0,
    startedAdoptionSeq: getExternalAdoptionSeq(),
    startedBaselineFileId: metaAtStart.lastKnownRemoteFileId ?? null,
    startedBaselineChecksum: metaAtStart.lastSyncedRemoteChecksum ?? null,
    expectedRaw: readRawPersistedAppState(),
    expectedSemanticSignature: buildRestoreSemanticSignature(currentState),
  };
  if (!isLiveStateConsistentWithPersistedRaw(currentState, capture.expectedRaw)) {
    return { status: "recheck" };
  }
  const evalOpts = {
    currentState,
    storageProtectionLocked: options?.storageProtectionLocked === true,
    hasOpenUi: options?.hasOpenUi === true,
    passphrase: (options?.passphrase ?? getUnlockedDriveSessionPassphrase() ?? "").trim(),
  };
  try {
    const token = await trySilentAccessToken();
    if (!isSessionStillActive(capture.startedEpoch)) return { status: "skipped" };
    if (!token) {
      updateDriveSyncMeta({ sessionNeedsRefresh: true });
      return { status: "session_refresh_required" };
    }
    let remote = await inspectRemoteDriveBackupState(token);
    if (!isSessionStillActive(capture.startedEpoch)) return { status: "skipped" };
    updateDriveSyncMeta({
      sessionNeedsRefresh: false,
      accountSwitchInProgress: false,
      lastSyncErrorAt: null,
      hasRemoteConflict: remote.kind === "conflict_branches",
    });
    if (remote.kind === "conflict_branches") {
      return { status: "conflict_branches", branches: remote.heads, hasEncryptedHistory: remote.hasEncryptedHistory };
    }
    let evalCtx = await evaluatePullSnapshot({ remote, ...evalOpts });
    if (isRetryableDecision(evalCtx.decision.reason)) {
      remote = await inspectRemoteDriveBackupState(token);
      if (!isSessionStillActive(capture.startedEpoch)) return { status: "skipped" };
      if (remote.kind === "conflict_branches") {
        updateDriveSyncMeta({ hasRemoteConflict: true });
        return { status: "conflict_branches", branches: remote.heads, hasEncryptedHistory: remote.hasEncryptedHistory };
      }
      evalCtx = await evaluatePullSnapshot({ remote, ...evalOpts });
    }
    return mapEvaluatedToOutcome(evalCtx, token, currentState, canPushNow, capture);
  } catch (error) {
    return handlePullError(error, capture.startedEpoch);
  }
}
