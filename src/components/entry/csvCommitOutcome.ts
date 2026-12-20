"use client";

import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import type { VaultImportPlan } from "@/core/finance";
import { sealVaultImportPlan } from "./localImportVault";

export type BulkCommitStatus = "written" | "pending_confirmation" | "rejected";

export interface BulkCommitOptions {
  onCommitted?: () => void;
  onCancelled?: () => void;
  silentSuccess?: boolean;
}

/**
 * Toplu/tekli/yapıştırma varlık girişinin gerçek yazma, onay bekleme ve ret/vazgeç
 * sonuçlarını tek yerde uygular (F11 / İ1).
 */
export function executeBulkEntryCommit(
  commit: (options: BulkCommitOptions) => BulkCommitStatus | unknown,
  handlers: {
    onSuccess: () => void;
    setStatus: (status: string | null) => void;
    onResetGuard?: () => void;
  },
): void {
  let finalized = false;
  const finalizeOnce = () => {
    if (finalized) return;
    finalized = true;
    handlers.onSuccess();
  };
  const onCancelled = () => {
    if (finalized) return;
    handlers.onResetGuard?.();
    handlers.setStatus(null);
  };
  const res = commit({ onCommitted: finalizeOnce, onCancelled });
  if (res === "rejected" || evaluateVersionWriteGate().blocked) {
    onCancelled();
    return;
  }
  if (res === "pending_confirmation") {
    handlers.setStatus("Örnek veri onayı bekleniyor.");
    return;
  }
  finalizeOnce();
}

export interface CsvCommitFinalizerParams {
  enrichedPlan: VaultImportPlan;
  deviceId: string;
  acceptedCount: number;
  skippedCount: number;
  uniqueAssetCount: number;
  failedFxDateCount: number;
  nextFingerprints: readonly string[];
  fileFingerprint?: string | null;
  showToast: (message: string, tone?: ActionToastTone) => void;
  setCommittedFingerprints: (updater: (prev: string[]) => string[]) => void;
  setCommittedFiles: (updater: (prev: string[]) => string[]) => void;
  setVaultStatus: (status: string | null) => void;
}

/**
 * CSV aktarımının başarı bildirimi, parmak izi kaydı ve yerel kasa mührünü
 * yalnız gerçek yazma gerçekleştiğinde ve en fazla bir kez yürütür (F09 / İ1).
 */
export function createCsvCommitFinalizer(params: CsvCommitFinalizerParams): () => void {
  let finalized = false;
  return () => {
    if (finalized) return;
    finalized = true;
    const {
      enrichedPlan,
      deviceId,
      acceptedCount,
      skippedCount,
      uniqueAssetCount,
      failedFxDateCount,
      nextFingerprints,
      fileFingerprint,
      showToast,
      setCommittedFingerprints,
      setCommittedFiles,
      setVaultStatus,
    } = params;

    showToast(
      failedFxDateCount > 0
        ? `${acceptedCount} işlem → ${uniqueAssetCount} varlık CSV'den aktarıldı (${failedFxDateCount} tarihte mevcut kur kullanıldı).`
        : `${acceptedCount} işlem → ${uniqueAssetCount} varlık CSV'den aktarıldı.`,
      "success",
    );

    setCommittedFingerprints((prev) => Array.from(new Set([...prev, ...nextFingerprints])));
    if (fileFingerprint) {
      setCommittedFiles((prev) => Array.from(new Set([...prev, fileFingerprint])));
    }

    void sealVaultImportPlan(enrichedPlan, deviceId)
      .then(() =>
        setVaultStatus(
          `${acceptedCount} geçerli işlem (${uniqueAssetCount} varlık) aktarıldı ve şifreli kasaya alındı. ${skippedCount} satır atlandı.`,
        ),
      )
      .catch((err: unknown) => {
        const gate = evaluateVersionWriteGate();
        setVaultStatus(
          gate.blocked
            ? (err instanceof Error ? err.message : VERSION_STALE_BLOCK_MESSAGE)
            : `${acceptedCount} geçerli işlem portföye eklendi; yerel kasa zarfı yazılamadı.`,
        );
      });
  };
}

export function applyCsvCommitOutcome(
  status: unknown,
  handlers: {
    finalizeOnce: () => void;
    setVaultStatus: (status: string | null) => void;
  },
): void {
  if (status === "rejected") {
    handlers.setVaultStatus(VERSION_STALE_BLOCK_MESSAGE);
    return;
  }
  if (status === "pending_confirmation") {
    handlers.setVaultStatus("Örnek veri onayı bekleniyor; onaylandığında aktarım tamamlanacak.");
    return;
  }
  handlers.finalizeOnce();
}
