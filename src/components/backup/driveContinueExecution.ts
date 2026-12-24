import type { MutableRefObject } from "react";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { isPersistedStorageUnreadable } from "@/components/dashboard/portfolioStoreStorage";
import type { RemoteDriveInspection } from "@/lib/backup/driveBackupModePolicy";
import { clearPendingLogicalSubmission } from "@/lib/backup/driveUploadRecovery";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  downloadBackupFromDrive,
  inspectRemoteDriveBackupState,
  trySilentAccessToken,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import {
  STORAGE_QUOTA_RESTORE_WARNING,
  formatBackupErrorMessage,
  writeLastDriveBackupAt,
} from "./backupUiHelpers";
import { buildStateChangeSignature } from "./driveAutoSyncHelpers";
import {
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveSyncMetaVerified,
} from "./driveAutoSyncState";
import { saveDriveConflictCopy } from "./driveConflictCopy";
import {
  type AutoLoadedUndoRecord,
  type DriveContinuePrompt,
  type DriveRestoreOptions,
} from "./driveContinueAutoLoad";
import {
  buildAncestorsAfterUpload,
  computeDriveSyncContentFingerprint,
  isDriveSessionStampValid,
  readRawPersistedAppState,
  validatePromptLocalContent,
} from "./driveContinueHelpers";
import { getUnlockedDriveSessionPassphrase } from "./driveSessionMemory";
import { prepareVersionedDriveUpload } from "./driveVersionedWriteHelper";

export type { AutoLoadedUndoRecord, DriveContinuePrompt, DriveRestoreOptions };

export type ConflictChoiceResult =
  | { status: "done"; message: string; previousVersions?: DriveVersionSummary[] }
  | { status: "stale_refresh"; message: string }
  | { status: "conflict_branches"; branches: DriveVersionSummary[]; message: string }
  | { status: "error"; message: string };

type SingleHeadRemote = Extract<RemoteDriveInspection, { kind: "standard_plain" | "encrypted_v1" }>;

function extractSingleHead(
  remote: RemoteDriveInspection,
): { remote: SingleHeadRemote; id: string; checksum: string } | null {
  if (remote.kind !== "standard_plain" && remote.kind !== "encrypted_v1") {
    return null;
  }
  const checksum = remote.kind === "encrypted_v1" ? remote.integritySha256 : remote.checksumSha256;
  return { remote, id: remote.metadata.id, checksum };
}

function isHeadMatchingPrompt(
  remote: RemoteDriveInspection,
  prompt: DriveContinuePrompt,
): SingleHeadRemote | null {
  const head = extractSingleHead(remote);
  if (!head) return null;
  if (head.id !== prompt.remoteFileId || head.checksum !== prompt.remoteChecksum) return null;
  return head.remote;
}

/**
 * Madde 3 (D): token sonrasi, yuklemeden hemen once ve meta yazmadan once
 * oturum, surum, depolama kilidi ve sekme benimseme denetimi.
 */
function checkUploadMidFlightGuard(
  capturedEpoch: number,
  capturedAdoptionSeq: number,
  isStorageProtectionLocked?: () => boolean,
  capturedChangeSeq?: number,
): ConflictChoiceResult | null {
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

async function inspectAndVerifyPromptHead(
  token: string,
  prompt: DriveContinuePrompt,
  staleMessage: string,
): Promise<{ ok: true; remote: SingleHeadRemote } | { ok: false; result: ConflictChoiceResult }> {
  const remote = await inspectRemoteDriveBackupState(token);
  if (remote.kind === "conflict_branches") {
    if (isDriveSessionStampValid(prompt.capturedEpoch)) {
      updateDriveSyncMeta({ hasRemoteConflict: true });
    }
    return {
      ok: false,
      result: {
        status: "conflict_branches",
        branches: remote.heads,
        message: "Google Drive'da çakışan sürümler oluştu; lütfen sürümlerden seçin.",
      },
    };
  }
  const matched = isHeadMatchingPrompt(remote, prompt);
  if (!matched) {
    return { ok: false, result: { status: "stale_refresh", message: staleMessage } };
  }
  return { ok: true, remote: matched };
}

function checkConflictLoadCommitSafe(
  prompt: DriveContinuePrompt,
  isStorageProtectionLocked?: () => boolean,
): ConflictChoiceResult | null {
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

/**
 * C + C2: "Drive'dakini yükle" — secim aninda ve kopyalamadan sonra yerel icerik,
 * syncSessionEpoch ve uzak bas yeniden dogrulanir; kopya saklanamazsa yukleme yapilmaz.
 */
export async function executeConflictLoadRemote(params: {
  prompt: DriveContinuePrompt;
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<
    (nextState: Partial<StoredAppState>, options?: DriveRestoreOptions) => boolean | void
  >;
  lastSignatureRef: MutableRefObject<string | null>;
  isStorageProtectionLocked?: () => boolean;
}): Promise<ConflictChoiceResult> {
  const { prompt, stateRef, onRestoreRef, lastSignatureRef, isStorageProtectionLocked } = params;
  const entryErr = checkConflictLoadCommitSafe(prompt, isStorageProtectionLocked);
  if (entryErr) return entryErr;
  if (!(await validatePromptLocalContent(prompt)).valid) {
    return { status: "stale_refresh", message: "Cihaz verisi veya oturum değişti; seçenekler güncelleniyor." };
  }
  try {
    const token = await trySilentAccessToken();
    if (!token) {
      if (isDriveSessionStampValid(prompt.capturedEpoch)) {
        updateDriveSyncMeta({ sessionNeedsRefresh: true });
      }
      return { status: "error", message: "Google Drive oturumu yenilenemedi." };
    }
    const beforeCheck = await inspectAndVerifyPromptHead(
      token, prompt, "Veri veya Drive yedeği değişti; soru yeni bilgilerle yenileniyor.",
    );
    if (!beforeCheck.ok) return beforeCheck.result;
    if (!(await validatePromptLocalContent(prompt)).valid) {
      return { status: "stale_refresh", message: "Veri veya oturum değişti; soru yenileniyor." };
    }
    const copyRes = saveDriveConflictCopy(stateRef.current);
    if (!copyRes.saved) {
      return {
        status: "error",
        message: "Cihazdaki verilerin kopyası depolamaya kaydedilemediği için Drive yedeği yüklenmedi. Mevcut verileriniz korundu.",
      };
    }
    const afterCheck = await inspectAndVerifyPromptHead(
      token, prompt, "Kopyalama sırasında Drive yedeği değişti; soru yenileniyor.",
    );
    if (!afterCheck.ok) return afterCheck.result;
    const envelope = await downloadBackupFromDrive(token, {
      passphrase: getUnlockedDriveSessionPassphrase() ?? undefined, preinspected: afterCheck.remote,
    });
    // Madde 3: uzak parmak izi son denetimden once hesaplanir; yazma oncesi eszamanli blokta son kilit/oturum denetimi yapilir.
    const remoteFp = await computeDriveSyncContentFingerprint(envelope.payload);
    const finalLocal = await validatePromptLocalContent(prompt);
    if (!finalLocal.valid) {
      return { status: "stale_refresh", message: "İndirme sırasında cihaz verisi değişti; yükleme iptal edildi." };
    }
    const commitGuard = checkConflictLoadCommitSafe(prompt, isStorageProtectionLocked);
    if (commitGuard) return commitGuard;
    const nextSignature = buildStateChangeSignature({ ...stateRef.current, ...envelope.payload });
    const restored = onRestoreRef.current(envelope.payload, {
      expectedRaw: finalLocal.expectedRawForCommit, skipEmergencySnapshot: true,
    });
    if (restored === false) {
      const concurrent = readRawPersistedAppState() !== finalLocal.expectedRawForCommit;
      return concurrent
        ? { status: "stale_refresh", message: "Yazma anında başka sekme veriyi değiştirdi; soru yenileniyor." }
        : { status: "error", message: STORAGE_QUOTA_RESTORE_WARNING };
    }
    lastSignatureRef.current = nextSignature;
    writeLastDriveBackupAt(prompt.remoteModifiedTime);
    writeDriveSyncMetaVerified({
      dirtyAt: null, localUpdatedAt: prompt.remoteModifiedTime, lastAutoSyncAt: prompt.remoteModifiedTime,
      lastKnownRemoteFileId: prompt.remoteFileId, lastKnownRemoteModifiedAt: prompt.remoteModifiedTime,
      lastSyncedRemoteChecksum: prompt.remoteChecksum, lastSyncedContentFingerprint: remoteFp,
      lastKnownAncestors: prompt.remoteAncestors, clearedLocalDataAt: null, lastSyncErrorAt: null,
      hasRemoteConflict: false, sessionNeedsRefresh: false,
      ...(prompt.remoteHasEncryptedHistory ? { e2eeEnabled: true, e2eeSyncPaused: false } : {}),
    });
    return {
      status: "done",
      message: "Drive yedeği yüklendi. Cihazdaki önceki verilerin kopyası Ayarlar → Yedekleme'de saklandı.",
      previousVersions: afterCheck.remote.previousVersions,
    };
  } catch (error) {
    return {
      status: "error",
      message: formatBackupErrorMessage(error, "Google Drive yedeği yüklenemedi. Mevcut verileriniz korundu."),
    };
  }
}

function finalizeDeviceUploadMeta(params: {
  prompt: DriveContinuePrompt;
  uploadedId: string;
  savedAt: string;
  syncedChecksum: string;
  uploadedFp: string | null;
  mode: "standard_plain" | "encrypted_v1";
  postInspect: RemoteDriveInspection;
}): ConflictChoiceResult {
  const { prompt, uploadedId, savedAt, syncedChecksum, uploadedFp, mode, postInspect } = params;
  if (postInspect.kind === "conflict_branches") {
    updateDriveSyncMeta({ hasRemoteConflict: true, lastSyncErrorAt: null });
    return {
      status: "conflict_branches",
      branches: postInspect.heads,
      message: "Aynı anda başka bir cihazdan da yedek yazıldı; iki sürüm de Drive'da korundu.",
    };
  }
  const nextAncestors = buildAncestorsAfterUpload(
    prompt.remoteFileId,
    prompt.remoteChecksum,
    prompt.remoteAncestors,
  );
  const latestMeta = readDriveSyncMeta();
  const hasNewerMutation = (latestMeta.pendingChangeSeq ?? 0) > prompt.capturedChangeSeq;
  writeLastDriveBackupAt(savedAt);
  writeDriveSyncMetaVerified({
    dirtyAt: hasNewerMutation ? (latestMeta.dirtyAt ?? new Date().toISOString()) : null,
    lastAutoSyncAt: savedAt,
    lastKnownRemoteFileId: uploadedId,
    lastKnownRemoteModifiedAt: savedAt,
    lastSyncedRemoteChecksum: syncedChecksum,
    lastSyncedContentFingerprint: uploadedFp,
    lastKnownAncestors: nextAncestors,
    clearedLocalDataAt: null,
    lastSyncErrorAt: null,
    hasRemoteConflict: false,
    sessionNeedsRefresh: false,
    e2eeEnabled: mode === "encrypted_v1",
    e2eeSyncPaused: false,
    ...(mode === "encrypted_v1" ? { pendingEncryptionRequest: false } : {}),
  });
  return {
    status: "done",
    message: "Bu cihazdaki veriler yeni sürüm olarak Google Drive'a yedeklendi.",
    previousVersions: extractSingleHead(postInspect)?.remote.previousVersions,
  };
}

/**
 * D: "Bu cihazdakini kullan" — runDriveAutoPush duzeyinde oturum/surum/depolama/benimseme
 * denetimleriyle cihaz verisini uzak basin cocugu olarak yazar; gonderim sonrasi dal denetler.
 */
export async function executeConflictUseDevice(params: {
  prompt: DriveContinuePrompt;
  stateRef: MutableRefObject<StoredAppState>;
  isStorageProtectionLocked?: () => boolean;
}): Promise<ConflictChoiceResult> {
  const { prompt, stateRef, isStorageProtectionLocked } = params;
  const guard = (checkChangeSeq = false) =>
    checkUploadMidFlightGuard(
      prompt.capturedEpoch,
      prompt.capturedAdoptionSeq,
      isStorageProtectionLocked,
      checkChangeSeq ? prompt.capturedChangeSeq : undefined,
    );
  const entryGuard = guard(true);
  if (entryGuard) return entryGuard;
  if (!(await validatePromptLocalContent(prompt)).valid) {
    return { status: "stale_refresh", message: "Cihaz verisi veya oturum değişti; seçenekler güncelleniyor." };
  }
  beginVersionBusy();
  try {
    const token = await trySilentAccessToken();
    const postTokenGuard = guard();
    if (postTokenGuard) return postTokenGuard;
    if (!token) {
      updateDriveSyncMeta({ sessionNeedsRefresh: true });
      return { status: "error", message: "Google Drive oturumu yenilenemedi." };
    }
    const beforeCheck = await inspectAndVerifyPromptHead(
      token,
      prompt,
      "Drive yedeği bu sırada değişti; soru yeni bilgilerle yenileniyor.",
    );
    if (!beforeCheck.ok) return beforeCheck.result;
    const uploadState = JSON.parse(JSON.stringify(stateRef.current)) as StoredAppState;
    const uploadedFp = await computeDriveSyncContentFingerprint(uploadState);
    const latestMetaForWrite = readDriveSyncMeta();
    const prepared = await prepareVersionedDriveUpload({
      accessToken: token,
      state: uploadState,
      passphrase: getUnlockedDriveSessionPassphrase() ?? undefined,
      localMeta: {
        ...latestMetaForWrite,
        lastKnownRemoteFileId: prompt.remoteFileId,
        lastKnownRemoteModifiedAt: prompt.remoteModifiedTime,
        lastSyncedRemoteChecksum: prompt.remoteChecksum,
      },
      hasLocalData: true,
      explicitManual: latestMetaForWrite.pendingEncryptionRequest === true,
    });
    const prePostGuard = guard(true);
    if (prePostGuard) return prePostGuard;
    if (!(await validatePromptLocalContent(prompt)).valid) {
      return { status: "stale_refresh", message: "Hazırlık sırasında cihaz verisi değişti; soru yenileniyor." };
    }
    if (!prepared.ok) return { status: "error", message: prepared.decision.message };
    const uploadedMeta = await uploadBackupToDrive(token, prepared.pkg, {
      writeGate: { startedEpoch: prompt.capturedEpoch, intent: "conflict_device" },
      expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime,
      pregeneratedFileId: prepared.pregeneratedFileId,
      parentFileId: prepared.parentFileId,
      parentChecksumSha256: prepared.parentChecksumSha256,
      fileName: prepared.fileName,
      beforePostCheck: () => {
        const g = guard(true);
        if (g) throw new Error(g.message);
      },
    });
    clearPendingLogicalSubmission(prepared.pregeneratedFileId);
    const postUploadGuard = guard();
    if (postUploadGuard) return postUploadGuard;
    const postInspect = await inspectRemoteDriveBackupState(token);
    const preMetaGuard = guard();
    if (preMetaGuard) return preMetaGuard;
    const syncedChecksum =
      "checksumSha256" in prepared.pkg && typeof prepared.pkg.checksumSha256 === "string"
        ? prepared.pkg.checksumSha256
        : (prepared.pkg.integritySha256 ?? "");
    return finalizeDeviceUploadMeta({
      prompt,
      uploadedId: uploadedMeta.id,
      savedAt: uploadedMeta.modifiedTime || prepared.pkg.exportedAt,
      syncedChecksum,
      uploadedFp,
      mode: prepared.mode,
      postInspect,
    });
  } catch (error) {
    const aborted = guard(true);
    if (aborted) return aborted;
    return {
      status: "error",
      message: formatBackupErrorMessage(
        error,
        "Bu cihazdaki veriler Google Drive'a gönderilemedi. Mevcut verileriniz korundu.",
      ),
    };
  } finally {
    endVersionBusy();
  }
}
