"use client";

import React from "react";
import type { DriveSyncMeta } from "@/components/backup/driveAutoSyncState";
import { isDriveAutoPushHeldAfterClear } from "@/components/backup/driveClearHold";
import type { AppTab } from "./dashboardTab";

export function openBackupSettingsSection(setActiveTab: (tab: AppTab) => void): void {
  setActiveTab("araclar");
  if (typeof window === "undefined") return;
  window.setTimeout(() => {
    const details = document.querySelector<HTMLDetailsElement>('[data-testid="tools-group-backup"]');
    if (details && !details.open) {
      details.open = true;
    }
    document
      .querySelector<HTMLElement>('[data-testid="drive-file-backup-card"]')
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 80);
}

export interface DriveSyncAttentionBarProps {
  autoSyncEnabled: boolean;
  isAutoSyncing: boolean;
  syncMeta: DriveSyncMeta;
  hasManualBackupRecords?: boolean;
  hasOpenContinuePrompt?: boolean;
  onOpenBackupSettings: () => void;
}

export type DriveSyncAttentionKind =
  | "locked"
  | "conflict"
  | "refresh"
  | "failed"
  | "cleared"
  | "prompt";

/**
 * DriveSyncAttentionBar ile LocalBackupReminderBar'in ayni gorunurluk kosulunu
 * paylasmasi icin tek karar islevi.
 */
export function getDriveSyncAttentionKind(input: {
  autoSyncEnabled: boolean;
  isAutoSyncing: boolean;
  syncMeta: DriveSyncMeta;
  hasOpenContinuePrompt?: boolean;
}): DriveSyncAttentionKind | null {
  const { autoSyncEnabled, isAutoSyncing, syncMeta, hasOpenContinuePrompt = false } = input;
  if (
    (!autoSyncEnabled && !syncMeta.accountSwitchInProgress && !syncMeta.pendingEncryptionRequest) ||
    isAutoSyncing
  ) {
    return null;
  }

  const hasPendingResolution =
    Boolean(syncMeta.pendingConflictResolution) &&
    syncMeta.pendingConflictResolution?.sessionEpoch === (syncMeta.syncSessionEpoch ?? 0);

  if (syncMeta.e2eeSyncPaused || syncMeta.pendingEncryptionRequest) return "locked";
  if (syncMeta.hasRemoteConflict && !hasPendingResolution) return "conflict";
  if (syncMeta.sessionNeedsRefresh || syncMeta.accountSwitchInProgress) return "refresh";
  if (hasOpenContinuePrompt && syncMeta.lastSyncErrorAt) return "prompt";
  if (syncMeta.lastSyncErrorAt) return "failed";
  if (syncMeta.dirtyAt && isDriveAutoPushHeldAfterClear(syncMeta)) return "cleared";
  return null;
}

/**
 * Kapali Ayarlar akordeonu disinda da kilitli, oturum bekleyen veya basarisiz
 * yedekleme durumunu yalniz renge guvenmeden acik metin ve sonraki eylemle bildirir.
 */
export function DriveSyncAttentionBar({
  autoSyncEnabled,
  isAutoSyncing,
  syncMeta,
  hasManualBackupRecords = true,
  hasOpenContinuePrompt = false,
  onOpenBackupSettings,
}: DriveSyncAttentionBarProps) {
  const stateKind = getDriveSyncAttentionKind({
    autoSyncEnabled,
    isAutoSyncing,
    syncMeta,
    hasOpenContinuePrompt,
  });

  if (!stateKind) return null;

  let title = "";
  let detail = "";
  let actionLabel = "Yedeklemeyi Aç";

  if (stateKind === "locked") {
    title = "Şifreli yedekleme parola bekliyor";
    detail = "Mevcut şifreli yedeğiniz korundu. Devam etmek için yedek parolanızı girin.";
    actionLabel = "Parola Gir";
  } else if (stateKind === "conflict") {
    title = "Google Drive'da çakışan yedek sürümleri var";
    detail = "İki sürüm de korundu. Yedekleme ekranından inceleyip seçebilirsiniz.";
    actionLabel = "Sürümleri Gör";
  } else if (stateKind === "refresh") {
    title = "Google Drive oturumu yenileme bekliyor";
    detail = "Değişiklikleriniz cihazda saklandı. Yedeklemeye devam etmek için oturumu yenileyin.";
    actionLabel = "Oturumu Yenile";
  } else if (stateKind === "prompt") {
    title = "Google Drive ve cihaz sürümleri seçim bekliyor";
    detail = "Önce aşağıdaki seçim kartından hangi sürümle devam edeceğinizi belirleyin.";
    actionLabel = "Seçim Kartına Git";
  } else if (stateKind === "failed") {
    title = "Son Google Drive yedeklemesi tamamlanamadı";
    detail = "Cihazdaki verileriniz ve önceki yedeğiniz korundu. Yedekleme ekranından tekrar deneyin.";
    actionLabel = "Kontrol Et";
  } else if (stateKind === "cleared") {
    title = "Temizlemeden sonra otomatik yedek bekliyor";
    detail = hasManualBackupRecords
      ? "Google Drive'daki eski yedeğiniz korundu. Bu cihazdaki yeni kayıtları yedeklemek için Google Drive'a Yedekle'ye basın."
      : "Google Drive'daki eski yedeğiniz korundu. Yedeklemek için önce bir kayıt ekleyin, ardından Google Drive'a Yedekle'ye basın.";
  }

  const handleAction = () => {
    if (stateKind === "prompt" && typeof document !== "undefined") {
      document
        .querySelector<HTMLElement>('[data-testid="drive-continue-conflict-prompt"]')
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    onOpenBackupSettings();
  };

  return (
    <div
      role="status"
      data-testid="drive-sync-attention-bar"
      data-attention-state={stateKind}
      className="kr-card flex flex-wrap items-center justify-between gap-3 border-amber-300 p-3"
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-semibold text-slate-900">{title}</p>
        <p className="text-[11px] text-slate-600">{detail}</p>
      </div>
      <button
        type="button"
        onClick={handleAction}
        data-testid="drive-sync-attention-action-btn"
        className="kr-btn-secondary kr-touch-btn min-h-[48px] shrink-0 px-3 py-2 text-xs font-semibold"
      >
        {actionLabel}
      </button>
    </div>
  );
}
