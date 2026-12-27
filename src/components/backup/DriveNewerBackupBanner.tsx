"use client";

import React from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { formatBackupDateTimeTr } from "./backupUiHelpers";
import { DriveContinuePromptCard } from "./DriveContinuePromptCard";
import { RestorePreviewConfirmCard } from "./RestorePreviewConfirmCard";
import type { DriveAutoSyncController } from "./useDriveAutoSync";

export interface DriveNewerBackupBannerProps {
  currentState?: StoredAppState;
  driveAutoSync: Pick<
    DriveAutoSyncController,
    | "newerRemoteBackup"
    | "pendingContinuePrompt"
    | "autoLoadedUndo"
    | "pendingRemotePreview"
    | "remoteActionBusy"
    | "remoteActionError"
    | "loadNewerRemoteBackup"
    | "dismissNewerRemoteBackup"
    | "confirmRemotePreview"
    | "cancelRemotePreview"
    | "acceptConflictRemote"
    | "acceptConflictDevice"
    | "dismissContinuePrompt"
    | "undoAutoLoadedBackup"
    | "dismissAutoLoadedUndo"
  >;
}

/**
 * Senaryo A: Diğer cihazda daha yeni bir Google Drive yedeği tespit edildiğinde
 * sakin bir bildirim / tek tıkla geri yükleme kartı sunar.
 */
export function DriveNewerBackupBanner({
  currentState,
  driveAutoSync,
}: DriveNewerBackupBannerProps) {
  const {
    newerRemoteBackup,
    pendingContinuePrompt = null,
    autoLoadedUndo = null,
    pendingRemotePreview,
    remoteActionBusy,
    remoteActionError,
    loadNewerRemoteBackup,
    dismissNewerRemoteBackup,
    confirmRemotePreview,
    cancelRemotePreview,
    acceptConflictRemote,
    acceptConflictDevice,
    dismissContinuePrompt,
    undoAutoLoadedBackup,
    dismissAutoLoadedUndo,
  } = driveAutoSync;

  if (
    !newerRemoteBackup &&
    !pendingContinuePrompt &&
    !autoLoadedUndo &&
    !pendingRemotePreview &&
    !remoteActionError
  ) {
    return null;
  }

  return (
    <div className="space-y-2">
      <DriveContinuePromptCard
        prompt={pendingContinuePrompt}
        currentState={currentState}
        autoLoadedUndo={autoLoadedUndo}
        busy={remoteActionBusy}
        onAcceptRemote={() => void acceptConflictRemote?.()}
        onAcceptDevice={() => void acceptConflictDevice?.()}
        onDismissPrompt={() => dismissContinuePrompt?.()}
        onUndoAutoLoad={() => undoAutoLoadedBackup?.()}
        onDismissUndo={() => dismissAutoLoadedUndo?.()}
      />
      {newerRemoteBackup && !pendingRemotePreview && !pendingContinuePrompt ? (
        <section
          role="status"
          aria-label="Yeni Google Drive yedeği bildirimi"
          data-testid="drive-newer-backup-banner"
          className="rounded-lg border border-sky-300 bg-sky-50 p-3.5 space-y-2.5"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Diğer cihazdan daha yeni bir yedek bulundu (
              <span className="kr-tabular">
                {formatBackupDateTimeTr(newerRemoteBackup.modifiedTime)}
              </span>
              ) — Yükle
            </p>
            <p className="text-xs text-slate-600">
              {newerRemoteBackup.isDeviceDemoOrEmpty
                ? "Bu cihaz şu an boş veya örnek veri modunda. Tek tıkla kendi güncel portföyünüzü yükleyebilirsiniz."
                : newerRemoteBackup.hasPendingLocalChanges
                  ? "Bu cihazda da gönderilmemiş değişiklikler var. Güncel yedeği önizleyip karşılaştırabilirsiniz."
                  : "Bu cihazda gönderilmemiş yeni değişiklik bulunmuyor. Güncel yedeği güvenle önizleyip yükleyebilirsiniz."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={remoteActionBusy}
              onClick={() => void loadNewerRemoteBackup()}
              data-testid="drive-newer-backup-load-btn"
              className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
            >
              {remoteActionBusy
                ? "Yedek Yükleniyor..."
                : newerRemoteBackup.isDeviceDemoOrEmpty
                  ? "Tek Tıkla Yükle"
                  : "Yükle"}
            </button>
            <button
              type="button"
              disabled={remoteActionBusy}
              onClick={dismissNewerRemoteBackup}
              data-testid="drive-newer-backup-dismiss-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-2 text-xs font-medium"
            >
              Sonra
            </button>
          </div>
        </section>
      ) : null}

      {pendingRemotePreview ? (
        <RestorePreviewConfirmCard
          preview={pendingRemotePreview}
          currentState={currentState}
          busy={remoteActionBusy}
          onConfirm={confirmRemotePreview}
          onCancel={cancelRemotePreview}
        />
      ) : null}

      {remoteActionError ? (
        <p role="alert" data-testid="drive-newer-backup-error" className="kr-alert-error text-xs">
          {remoteActionError}
        </p>
      ) : null}
    </div>
  );
}
