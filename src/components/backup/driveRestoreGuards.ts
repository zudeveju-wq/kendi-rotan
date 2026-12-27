import {
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
  getExternalAdoptionSeq,
} from "@/components/dashboard/externalAdoptionSignal";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { summarizeBackupEnvelope, type BackupEnvelope } from "@/lib/backup/backupEnvelope";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import type { PendingRestorePreview } from "./backupUiHelpers";
import { buildStateChangeSignature } from "./driveAutoSyncHelpers";
import { isLocalDataNewerThanBackup, readDriveSyncMeta } from "./driveAutoSyncState";
import { readRawPersistedAppState, toVersionRefs } from "./driveContinueHelpers";
import { isLiveStateConsistentWithPersistedRaw } from "./driveStateConsistency";

export interface RestoreGuardSnapshot {
  startedEpoch: number;
  startedAdoptionSeq: number;
  startedChangeSeq: number;
  capturedExpectedRaw: string | null;
  capturedContentSignature: string;
}

export type ImmediateRestoreGateResult =
  | { status: "allow"; expectedRaw: string | null }
  | { status: "require_preview" }
  | { status: "blocked"; message: string; variant: "info" | "warning" };

export type PreviewConfirmGateResult =
  | { ok: true; expectedRaw: string | null }
  | { ok: false; message: string; variant: "info" | "warning" };

function stripHoldingLiveMarketFields(holding: StoredAppState["holdings"][number]) {
  const {
    marketValueTry: _marketValueTry,
    priceSource: _priceSource,
    priceAsOf: _priceAsOf,
    staleSince: _staleSince,
    lastError: _lastError,
    ...semanticHolding
  } = holding;
  void _marketValueTry;
  void _priceSource;
  void _priceAsOf;
  void _staleSince;
  void _lastError;
  return semanticHolding;
}

/**
 * Fiyat, kur, kaynak veya goruntu para birimi disindaki gercek kayit alanlarini kapsayan
 * senkron imza (onizleme onayinda ve cakisma kopyasi ayriminda kayit degisikligini tespit eder).
 */
export function buildRestoreSemanticSignature(state: StoredAppState): string {
  const normalized = parseStoredAppState(JSON.stringify(state), createDefaultState()) ?? state;
  return JSON.stringify({
    base: buildStateChangeSignature(normalized),
    holdingsFull: normalized.holdings.map(stripHoldingLiveMarketFields),
    besBasketTemplate: normalized.besBasketTemplate ?? null,
    includeDebtsInNetWorth: normalized.includeDebtsInNetWorth ?? true,
    debts: normalized.debts ?? [],
    termDeposits: normalized.termDeposits ?? [],
    besPendingContributions: normalized.besPendingContributions ?? [],
  });
}

export function captureRestoreGuardSnapshot(state: StoredAppState): RestoreGuardSnapshot {
  const meta = readDriveSyncMeta();
  return {
    startedEpoch: meta.syncSessionEpoch ?? 0,
    startedAdoptionSeq: getExternalAdoptionSeq(),
    startedChangeSeq: meta.pendingChangeSeq ?? 0,
    capturedExpectedRaw: readRawPersistedAppState(),
    capturedContentSignature: buildRestoreSemanticSignature(state),
  };
}

function hasPersistedPersonalData(raw: string | null): boolean {
  if (!raw) return false;
  const parsed = parseStoredAppState(raw, createDefaultState());
  return parsed ? hasPersonalVaultData(parsed) : true;
}

/**
 * Tum await'ler bittikten sonra, yazmayla ayni eszamanli blokta calisir.
 * Cihaz indirme/parmak izi sirasinda dolduysa dogrudan yazmak yerine onizlemeye yonlendirir.
 */
export function evaluateImmediateRestoreGate(params: {
  snapshot: RestoreGuardSnapshot;
  liveState: StoredAppState;
  requireExplicitPreview: boolean;
}): ImmediateRestoreGateResult {
  const { snapshot, liveState, requireExplicitPreview } = params;
  const versionGate = evaluateVersionWriteGate();
  if (versionGate.blocked) {
    return { status: "blocked", message: versionGate.message ?? VERSION_STALE_BLOCK_MESSAGE, variant: "info" };
  }
  if (getExternalAdoptionSeq() !== snapshot.startedAdoptionSeq) {
    return { status: "blocked", message: EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, variant: "info" };
  }
  const meta = readDriveSyncMeta();
  if ((meta.syncSessionEpoch ?? 0) !== snapshot.startedEpoch || meta.accountSwitchInProgress === true) {
    return {
      status: "blocked",
      message: "Google Drive oturumu değiştiği için geri yükleme iptal edildi.",
      variant: "warning",
    };
  }
  const currentRaw = readRawPersistedAppState();
  if (!isLiveStateConsistentWithPersistedRaw(liveState, currentRaw)) {
    return { status: "require_preview" };
  }
  if (requireExplicitPreview || hasPersonalVaultData(liveState)) {
    return { status: "require_preview" };
  }
  if ((meta.pendingChangeSeq ?? 0) !== snapshot.startedChangeSeq) {
    return { status: "require_preview" };
  }
  if (currentRaw !== snapshot.capturedExpectedRaw && hasPersistedPersonalData(currentRaw)) {
    return { status: "require_preview" };
  }
  return { status: "allow", expectedRaw: currentRaw };
}

function isPreviewContentStillValid(
  preview: PendingRestorePreview,
  currentRaw: string | null,
): boolean {
  if (preview.capturedExpectedRaw === undefined || currentRaw === preview.capturedExpectedRaw) {
    return true;
  }
  if (!currentRaw || !preview.capturedContentSignature) {
    return false;
  }
  const parsed = parseStoredAppState(currentRaw, createDefaultState());
  if (!parsed) {
    return false;
  }
  return buildRestoreSemanticSignature(parsed) === preview.capturedContentSignature;
}

/**
 * Onizleme onayinda yazmadan hemen once eszamanli denetim:
 * fiyat/kur/para birimi degisimi onaylamayi engellemez, gercek kayit/sekme/oturum degisimi engeller.
 */
export function evaluatePreviewConfirmGate(
  preview: PendingRestorePreview,
): PreviewConfirmGateResult {
  const versionGate = evaluateVersionWriteGate();
  if (versionGate.blocked) {
    return { ok: false, message: versionGate.message ?? VERSION_STALE_BLOCK_MESSAGE, variant: "info" };
  }
  if (preview.capturedAdoptionSeq !== undefined && getExternalAdoptionSeq() !== preview.capturedAdoptionSeq) {
    return { ok: false, message: EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, variant: "info" };
  }
  const meta = readDriveSyncMeta();
  if (
    preview.source === "drive" &&
    preview.startedEpoch !== undefined &&
    ((meta.syncSessionEpoch ?? 0) !== preview.startedEpoch || meta.accountSwitchInProgress === true)
  ) {
    return {
      ok: false,
      message: "Google Drive oturumu değiştiği için bu önizleme geçersiz kaldı. Lütfen yedekleri yeniden kontrol edin.",
      variant: "warning",
    };
  }
  if (preview.capturedChangeSeq !== undefined && (meta.pendingChangeSeq ?? 0) !== preview.capturedChangeSeq) {
    return {
      ok: false,
      message: "Önizleme açıldıktan sonra cihazda veri değiştiği için geri yükleme iptal edildi. Mevcut verileriniz korundu.",
      variant: "warning",
    };
  }
  const currentRaw = readRawPersistedAppState();
  if (!isPreviewContentStillValid(preview, currentRaw)) {
    return {
      ok: false,
      message: "Önizleme açıldıktan sonra cihaz verisi değiştiği için geri yükleme iptal edildi. Mevcut verileriniz korundu.",
      variant: "warning",
    };
  }
  return { ok: true, expectedRaw: currentRaw };
}

export function buildGuardedDrivePreview(params: {
  envelope: BackupEnvelope;
  liveState: StoredAppState;
  remoteFileId?: string | null;
  remoteModifiedTime?: string | null;
  remoteChecksum?: string | null;
  syncedContentFingerprint: string | null;
  previousVersions?: DriveVersionSummary[];
}): PendingRestorePreview {
  const snap = captureRestoreGuardSnapshot(params.liveState);
  const check = isLocalDataNewerThanBackup({
    backupExportedAt: params.envelope.exportedAt,
    state: params.liveState,
    meta: readDriveSyncMeta(),
  });
  return {
    source: "drive",
    envelope: params.envelope,
    summary: summarizeBackupEnvelope(params.envelope),
    remoteFileId: params.remoteFileId,
    remoteModifiedTime: params.remoteModifiedTime,
    remoteChecksum: params.remoteChecksum,
    syncedContentFingerprint: params.syncedContentFingerprint,
    knownAncestors: toVersionRefs(params.previousVersions),
    startedEpoch: snap.startedEpoch,
    localNewerWarning: check.isLocalNewer,
    localUpdatedAt: check.localTimestamp,
    capturedAdoptionSeq: snap.startedAdoptionSeq,
    capturedChangeSeq: snap.startedChangeSeq,
    capturedExpectedRaw: snap.capturedExpectedRaw,
    capturedContentSignature: snap.capturedContentSignature,
  };
}

export function resolveConfirmRestoreToast(params: {
  source: "drive" | "file";
  keepConflictFlag?: boolean;
  hasConflictResolution?: boolean;
  autoSyncEnabled?: boolean;
  isHistoricalRollback?: boolean;
  assetCount: number;
  tradeCount: number;
}): { message: string; variant: "success" | "info" | "warning" } {
  if (params.source === "drive" && params.hasConflictResolution) {
    return params.autoSyncEnabled
      ? {
          message: "Seçiminiz kaydedildi; Google Drive'a yedekleniyor.",
          variant: "success",
        }
      : {
          message: "Seçiminiz kaydedildi; tamamlamak için Şimdi Yedekle'ye basın.",
          variant: "info",
        };
  }
  if (params.source === "drive" && params.keepConflictFlag) {
    return {
      message: "Seçilen sürüm yalnızca bu cihaza geri yüklendi. Google Drive'daki çakışan sürümler korunduğu için yeni Drive yazımı bekliyor.",
      variant: "warning",
    };
  }
  if (params.source === "drive" && params.isHistoricalRollback) {
    return {
      message: "Önceki yedek cihaza geri yüklendi; Google Drive'a yeni sürüm olarak yedeklenmeyi bekliyor.",
      variant: "info",
    };
  }
  return {
    message:
      params.source === "drive"
        ? `Drive yedeği geri yüklendi (${params.assetCount} varlık, ${params.tradeCount} işlem).`
        : `Yedek dosyasındaki veriler geri yüklendi (${params.assetCount} varlık, ${params.tradeCount} işlem).`,
    variant: "success",
  };
}
