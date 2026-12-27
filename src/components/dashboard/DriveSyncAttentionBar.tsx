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
  if (
    (!autoSyncEnabled && !syncMeta.accountSwitchInProgress && !syncMeta.pendingEncryptionRequest) ||
    isAutoSyncing
  ) {
    return null;
  }

  let title: string | null = null;
  let detail: string | null = null;
  let actionLabel = "Yedeklemeyi Aç";
  let stateKind: "locked" | "conflict" | "refresh" | "failed" | "cleared" | "prompt" | null = null;

  const hasPendingResolution =
    Boolean(syncMeta.pendingConflictResolution) &&
    syncMeta.pendingConflictResolution?.sessionEpoch === (syncMeta.syncSessionEpoch ?? 0);

  if (syncMeta.e2eeSyncPaused || syncMeta.pendingEncryptionRequest) {
    stateKind = "locked";
    title = "Şifreli yedekleme parola bekliyor";
    detail = "Mevcut şifreli yedeğiniz korundu. Devam etmek için yedek parolanızı girin.";
    actionLabel = "Parola Gir";
  } else if (syncMeta.hasRemoteConflict && !hasPendingResolution) {
    stateKind = "conflict";
    title = "Google Drive'da çakışan yedek sürümleri var";
    detail = "İki sürüm de korundu. Yedekleme ekranından inceleyip seçebilirsiniz.";
    actionLabel = "Sürümleri Gör";
  } else if (syncMeta.sessionNeedsRefresh || syncMeta.accountSwitchInProgress) {
    stateKind = "refresh";
    title = "Google Drive oturumu yenileme bekliyor";
    detail = "Değişiklikleriniz cihazda saklandı. Yedeklemeye devam etmek için oturumu yenileyin.";
    actionLabel = "Oturumu Yenile";
  } else if (hasOpenContinuePrompt && syncMeta.lastSyncErrorAt) {
    stateKind = "prompt";
    title = "Google Drive ve cihaz sürümleri seçim bekliyor";
    detail = "Önce aşağıdaki seçim kartından hangi sürümle devam edeceğinizi belirleyin.";
    actionLabel = "Seçim Kartına Git";
  } else if (syncMeta.lastSyncErrorAt) {
    stateKind = "failed";
    title = "Son Google Drive yedeklemesi tamamlanamadı";
    detail = "Cihazdaki verileriniz ve önceki yedeğiniz korundu. Yedekleme ekranından tekrar deneyin.";
    actionLabel = "Kontrol Et";
  } else if (syncMeta.dirtyAt && isDriveAutoPushHeldAfterClear(syncMeta)) {
    stateKind = "cleared";
    title = "Temizlemeden sonra otomatik yedek bekliyor";
    detail = hasManualBackupRecords
      ? "Google Drive'daki eski yedeğiniz korundu. Bu cihazdaki yeni kayıtları yedeklemek için Google Drive'a Yedekle'ye basın."
      : "Google Drive'daki eski yedeğiniz korundu. Yedeklemek için önce bir kayıt ekleyin, ardından Google Drive'a Yedekle'ye basın.";
  }

  if (!stateKind || !title || !detail) return null;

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
