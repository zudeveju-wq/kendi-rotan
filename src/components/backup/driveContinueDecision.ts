export interface DriveVersionRef {
  id: string;
  checksum: string;
}

export interface DriveHeadRef extends DriveVersionRef {
  modifiedTime: string;
}

export interface DriveBaselineRef {
  fileId: string;
  modifiedTime: string;
  checksum: string;
}

export type DriveContinueRemoteKind =
  | "empty"
  | "standard_plain"
  | "encrypted_v1"
  | "conflict_branches"
  | "ambiguous_remote"
  | "corrupted_or_unknown"
  | "unsupported_v2";

export interface DriveContinueDecisionInput {
  autoSyncEnabled: boolean;
  online: boolean;
  sessionNeedsRefresh: boolean;
  storageProtectionLocked: boolean;
  versionWriteBlocked: boolean;
  accountSwitchInProgress: boolean;
  hasOpenUi: boolean;
  remoteKind: DriveContinueRemoteKind;
  remoteHead: DriveHeadRef | null;
  remotePreviousVersions: readonly DriveVersionRef[];
  hasUnlockedPassphrase: boolean;
  baseline: DriveBaselineRef | null;
  baselineAncestors: readonly DriveVersionRef[];
  dirtyAt: string | null;
  localContentFingerprint: string | null;
  lastSyncedContentFingerprint: string | null;
  remoteContentFingerprint: string | null;
  isDeviceEmpty: boolean;
  hasClearedFlag: boolean;
}

export type DriveContinueAction =
  | "in_sync"
  | "auto_load"
  | "ask"
  | "notify"
  | "defer"
  | "skip";

export type DriveContinueReason =
  | "sync_disabled"
  | "locked"
  | "offline_or_no_session"
  | "remote_conflict_or_invalid"
  | "remote_empty"
  | "passphrase_required"
  | "same_head"
  | "content_equal_repair_meta"
  | "new_device_empty"
  | "empty_with_baseline_or_cleared"
  | "stale_remote_list"
  | "unrelated_remote"
  | "ancestor_dirty"
  | "open_ui_deferred"
  | "ancestor_clean";

export interface DriveContinueDecision {
  action: DriveContinueAction;
  reason: DriveContinueReason;
}

function isSameHeadAsBaseline(
  baseline: DriveBaselineRef | null,
  remoteHead: DriveHeadRef,
): boolean {
  if (!baseline) {
    return false;
  }
  return (
    baseline.fileId === remoteHead.id &&
    baseline.checksum === remoteHead.checksum &&
    baseline.modifiedTime === remoteHead.modifiedTime
  );
}

export function isBaselineAncestorOfRemote(
  baseline: DriveBaselineRef | null,
  remotePreviousVersions: readonly DriveVersionRef[],
): boolean {
  if (!baseline) {
    return false;
  }
  return remotePreviousVersions.some(
    (entry) =>
      entry.id === baseline.fileId && entry.checksum === baseline.checksum,
  );
}

export function isRemoteHeadAncestorOfBaseline(
  remoteHead: DriveHeadRef,
  baselineAncestors: readonly DriveVersionRef[],
): boolean {
  return baselineAncestors.some(
    (entry) =>
      entry.id === remoteHead.id && entry.checksum === remoteHead.checksum,
  );
}

export function hasPendingLocalChanges(
  dirtyAt: string | null,
  localContentFingerprint: string | null,
  lastSyncedContentFingerprint: string | null,
): boolean {
  if (dirtyAt !== null) {
    return true;
  }
  if (!localContentFingerprint || !lastSyncedContentFingerprint) {
    return true;
  }
  return localContentFingerprint !== lastSyncedContentFingerprint;
}

function evaluatePreconditions(
  input: DriveContinueDecisionInput,
): DriveContinueDecision | null {
  if (!input.autoSyncEnabled) {
    return { action: "skip", reason: "sync_disabled" };
  }
  if (
    input.storageProtectionLocked ||
    input.versionWriteBlocked ||
    input.accountSwitchInProgress
  ) {
    return { action: "skip", reason: "locked" };
  }
  if (!input.online || input.sessionNeedsRefresh) {
    return { action: "skip", reason: "offline_or_no_session" };
  }
  return null;
}

function evaluateRemoteState(
  input: DriveContinueDecisionInput,
): DriveContinueDecision | null {
  if (
    input.remoteKind === "conflict_branches" ||
    input.remoteKind === "ambiguous_remote" ||
    input.remoteKind === "corrupted_or_unknown" ||
    input.remoteKind === "unsupported_v2"
  ) {
    return { action: "skip", reason: "remote_conflict_or_invalid" };
  }
  if (input.remoteKind === "empty") {
    return { action: "in_sync", reason: "remote_empty" };
  }
  if (input.remoteKind === "encrypted_v1" && !input.hasUnlockedPassphrase) {
    return { action: "skip", reason: "passphrase_required" };
  }
  if (!input.remoteHead) {
    return { action: "skip", reason: "remote_conflict_or_invalid" };
  }
  return null;
}

/**
 * Drive'daki güncel yedekten devam karar motoru (KR-DRIVE-DEVAM-01).
 * Sıra: kilitler/kapalı (Q, S, N) → uzak durum (P, O) → baş = taban →
 * eski liste / ata elemesi (E) → içerik eşitliği (U) → boş cihaz (H, I) →
 * ata denetimi → bekleyen kayıt (A, B) → açık form (J).
 */
export function decideDriveContinue(
  input: DriveContinueDecisionInput,
): DriveContinueDecision {
  const pre = evaluatePreconditions(input);
  if (pre) {
    return pre;
  }
  const remoteCheck = evaluateRemoteState(input);
  if (remoteCheck) {
    return remoteCheck;
  }
  const remoteHead = input.remoteHead!;
  if (isSameHeadAsBaseline(input.baseline, remoteHead)) {
    if (
      !input.lastSyncedContentFingerprint &&
      input.localContentFingerprint !== null &&
      input.remoteContentFingerprint !== null &&
      input.localContentFingerprint === input.remoteContentFingerprint
    ) {
      return { action: "in_sync", reason: "content_equal_repair_meta" };
    }
    return { action: "in_sync", reason: "same_head" };
  }
  if (isRemoteHeadAncestorOfBaseline(remoteHead, input.baselineAncestors)) {
    return { action: "skip", reason: "stale_remote_list" };
  }
  if (
    input.localContentFingerprint !== null &&
    input.remoteContentFingerprint !== null &&
    input.localContentFingerprint === input.remoteContentFingerprint
  ) {
    return { action: "in_sync", reason: "content_equal_repair_meta" };
  }
  if (input.isDeviceEmpty) {
    if (!input.baseline && !input.hasClearedFlag) {
      return input.hasOpenUi
        ? { action: "defer", reason: "open_ui_deferred" }
        : { action: "auto_load", reason: "new_device_empty" };
    }
    return { action: "notify", reason: "empty_with_baseline_or_cleared" };
  }
  if (!isBaselineAncestorOfRemote(input.baseline, input.remotePreviousVersions)) {
    return { action: "notify", reason: "unrelated_remote" };
  }
  if (
    hasPendingLocalChanges(
      input.dirtyAt,
      input.localContentFingerprint,
      input.lastSyncedContentFingerprint,
    )
  ) {
    return { action: "ask", reason: "ancestor_dirty" };
  }
  if (input.hasOpenUi) {
    return { action: "defer", reason: "open_ui_deferred" };
  }
  return { action: "auto_load", reason: "ancestor_clean" };
}
