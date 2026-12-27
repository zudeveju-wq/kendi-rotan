import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import {
  buildDurableRestoredState,
  isPersistedStorageUnreadable,
  parseStoredAppState,
} from "@/components/dashboard/portfolioStoreStorage";
import type { DriveClosedBranchRef } from "@/lib/backup/driveBranchClosure";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { readDriveAutoSyncEnabled, readDriveSyncMeta, type DriveSyncMeta } from "./driveAutoSyncState";
import type {
  DriveBaselineRef,
  DriveVersionRef,
} from "./driveContinueDecision";
import { buildRestoreSemanticSignature } from "./driveRestoreGuards";
import { computeSemanticStateFingerprint } from "./redirectRestoreFingerprint";

const MAX_STORED_ANCESTORS = 50;

/**
 * Drive esitleme icin anlamsal icerik parmak izi uretir.
 * `buildSemanticRestoreSignature` ciktisi degistirilmeden yalnizca `displayCurrency`
 * ayiklanir; canli fiyat ve kur farklari zaten imzadan dislanir.
 * Parmak izi uretilemezse null doner (fail-closed: bekleyen kayit var sayilir).
 */
export async function computeDriveSyncContentFingerprint(
  state: StoredAppState,
): Promise<string | null> {
  try {
    const canonical = buildDurableRestoredState(createDefaultState(), {
      ...state,
      usdTryRate: "36.00",
    });
    const normalized: StoredAppState = {
      ...canonical,
      displayCurrency: "TRY",
    };
    const hash = await computeSemanticStateFingerprint(normalized);
    return hash.length > 0 ? hash : null;
  } catch {
    return null;
  }
}

export function extractBaselineFromMeta(
  meta: DriveSyncMeta,
): DriveBaselineRef | null {
  if (
    !meta.lastKnownRemoteFileId ||
    !meta.lastKnownRemoteModifiedAt ||
    !meta.lastSyncedRemoteChecksum
  ) {
    return null;
  }
  return {
    fileId: meta.lastKnownRemoteFileId,
    modifiedTime: meta.lastKnownRemoteModifiedAt,
    checksum: meta.lastSyncedRemoteChecksum,
  };
}

export function toAllVersionRefs(
  versions: readonly DriveVersionSummary[] | undefined,
): DriveVersionRef[] {
  if (!versions || versions.length === 0) {
    return [];
  }
  return versions.map((entry) => ({ id: entry.id, checksum: entry.checksum }));
}

export function toVersionRefs(
  versions: readonly DriveVersionSummary[] | undefined,
): DriveVersionRef[] {
  return toAllVersionRefs(versions).slice(0, MAX_STORED_ANCESTORS);
}

export function buildAncestorsAfterUpload(
  parentFileId: string | null,
  parentChecksum: string | null,
  existingAncestors: readonly DriveVersionRef[] | undefined,
  closedBranches?: readonly DriveClosedBranchRef[],
): DriveVersionRef[] {
  const result: DriveVersionRef[] = [];
  const seen = new Set<string>();
  const pushUnique = (entry: DriveVersionRef) => {
    const key = `${entry.id}:${entry.checksum}`;
    if (seen.has(key) || result.length >= MAX_STORED_ANCESTORS) {
      return;
    }
    seen.add(key);
    result.push(entry);
  };
  if (parentFileId && parentChecksum) {
    pushUnique({ id: parentFileId, checksum: parentChecksum });
  }
  for (const closed of closedBranches ?? []) {
    pushUnique({ id: closed.fileId, checksum: closed.checksumSha256 });
  }
  for (const prev of existingAncestors ?? []) {
    pushUnique(prev);
  }
  return result;
}

export function readRawPersistedAppState(): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return null;
    }
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function isDriveSessionStampValid(startedEpoch: number): boolean {
  const meta = readDriveSyncMeta();
  return (meta.syncSessionEpoch ?? 0) === startedEpoch && meta.accountSwitchInProgress !== true;
}

export function isDriveLocalMutationStampValid(params: {
  startedEpoch: number;
  startedChangeSeq: number;
  startedAdoptionSeq: number;
  startedBaselineFileId?: string | null;
  startedBaselineChecksum?: string | null;
}): boolean {
  const meta = readDriveSyncMeta();
  if ((meta.syncSessionEpoch ?? 0) !== params.startedEpoch) return false;
  if (meta.accountSwitchInProgress === true) return false;
  if ((meta.pendingChangeSeq ?? 0) !== params.startedChangeSeq) return false;
  if (getExternalAdoptionSeq() !== params.startedAdoptionSeq) return false;
  if (
    params.startedBaselineFileId !== undefined &&
    meta.lastKnownRemoteFileId !== params.startedBaselineFileId
  ) {
    return false;
  }
  if (
    params.startedBaselineChecksum !== undefined &&
    meta.lastSyncedRemoteChecksum !== params.startedBaselineChecksum
  ) {
    return false;
  }
  return true;
}

export function isPersistedRawSemanticallyUnchanged(
  expectedRaw: string | null,
  expectedSemanticSignature: string,
): boolean {
  const rawNow = readRawPersistedAppState();
  if (rawNow === expectedRaw) return true;
  if (!rawNow) return false;
  const parsed = parseStoredAppState(rawNow, createDefaultState());
  if (!parsed) return false;
  return buildRestoreSemanticSignature(parsed) === expectedSemanticSignature;
}

export async function validatePromptLocalContent(prompt: {
  capturedEpoch: number;
  capturedChangeSeq: number;
  capturedAdoptionSeq: number;
  capturedExpectedRaw: string | null;
  capturedContentFingerprint?: string | null;
}): Promise<{ valid: true; expectedRawForCommit: string | null } | { valid: false }> {
  const meta = readDriveSyncMeta();
  if ((meta.syncSessionEpoch ?? 0) !== prompt.capturedEpoch) return { valid: false };
  if (meta.accountSwitchInProgress === true) return { valid: false };
  if ((meta.pendingChangeSeq ?? 0) !== prompt.capturedChangeSeq) return { valid: false };
  if (getExternalAdoptionSeq() !== prompt.capturedAdoptionSeq) return { valid: false };

  const currentRaw = readRawPersistedAppState();
  if (currentRaw === prompt.capturedExpectedRaw) {
    return { valid: true, expectedRawForCommit: currentRaw };
  }
  if (!currentRaw || !prompt.capturedContentFingerprint) {
    return { valid: false };
  }
  const parsed = parseStoredAppState(currentRaw, createDefaultState());
  if (!parsed) {
    return { valid: false };
  }
  const currentFp = await computeDriveSyncContentFingerprint(parsed);
  if (currentFp !== prompt.capturedContentFingerprint) {
    return { valid: false };
  }
  return { valid: true, expectedRawForCommit: currentRaw };
}

export type ConflictGuardError = { status: "error" | "stale_refresh"; message: string };

/**
 * Madde 3 (D): token sonrasi, yuklemeden hemen once ve meta yazmadan once
 * oturum, surum, depolama kilidi ve sekme benimseme denetimi.
 */
export function checkUploadMidFlightGuard(
  capturedEpoch: number,
  capturedAdoptionSeq: number,
  isStorageProtectionLocked?: () => boolean,
  capturedChangeSeq?: number,
): ConflictGuardError | null {
  if (isVersionWriteBlocked()) {
    return { status: "error", message: "Uygulama sürümü güncel değil; gönderim durduruldu." };
  }
  if (isStorageProtectionLocked?.() || isPersistedStorageUnreadable()) {
    return { status: "error", message: "Depolama koruma kilidi aktif; gönderim durduruldu." };
  }
  const meta = readDriveSyncMeta();
  if (!readDriveAutoSyncEnabled() || (meta.syncSessionEpoch ?? 0) !== capturedEpoch || meta.accountSwitchInProgress) {
    return { status: "stale_refresh", message: "Google Drive oturumu değişti; işlem iptal edildi." };
  }
  if (getExternalAdoptionSeq() !== capturedAdoptionSeq) {
    return { status: "stale_refresh", message: "Başka sekmeden veri benimsendi; soru yenileniyor." };
  }
  if (capturedChangeSeq !== undefined && (meta.pendingChangeSeq ?? 0) !== capturedChangeSeq) {
    return { status: "stale_refresh", message: "Gönderim öncesinde cihaz verisi değişti; soru yenileniyor." };
  }
  return null;
}

export function checkConflictLoadCommitSafe(
  prompt: { capturedEpoch: number; capturedChangeSeq: number; capturedAdoptionSeq: number },
  isStorageProtectionLocked?: () => boolean,
): ConflictGuardError | null {
  if (isVersionWriteBlocked()) {
    return { status: "error", message: "Uygulama sürümü güncel değil; yükleme durduruldu." };
  }
  if (isStorageProtectionLocked?.() || isPersistedStorageUnreadable()) {
    return { status: "error", message: "Depolama koruma kilidi aktif; yükleme durduruldu." };
  }
  const meta = readDriveSyncMeta();
  if (!readDriveAutoSyncEnabled() || (meta.syncSessionEpoch ?? 0) !== prompt.capturedEpoch || meta.accountSwitchInProgress) {
    return { status: "stale_refresh", message: "Google Drive oturumu değişti; yükleme iptal edildi." };
  }
  if ((meta.pendingChangeSeq ?? 0) !== prompt.capturedChangeSeq || getExternalAdoptionSeq() !== prompt.capturedAdoptionSeq) {
    return { status: "stale_refresh", message: "Cihaz verisi değişti; yükleme iptal edildi." };
  }
  return null;
}
