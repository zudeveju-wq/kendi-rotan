"use client";

import React from "react";
import { formatBackupDateTimeTr } from "./backupUiHelpers";
import type { AutoLoadedUndoRecord, DriveContinuePrompt } from "./driveContinueExecution";

export interface DriveContinuePromptCardProps {
  prompt: DriveContinuePrompt | null;
  autoLoadedUndo: AutoLoadedUndoRecord | null;
  busy: boolean;
  onAcceptRemote: () => void;
  onAcceptDevice: () => void;
  onDismissPrompt: () => void;
  onUndoAutoLoad: () => void;
  onDismissUndo: () => void;
}

export function DriveContinuePromptCard({
  prompt,
  autoLoadedUndo,
  busy,
  onAcceptRemote,
  onAcceptDevice,
  onDismissPrompt,
  onUndoAutoLoad,
  onDismissUndo,
}: DriveContinuePromptCardProps) {
  return (
    <>
      {autoLoadedUndo ? (
        <section
          role="status"
          aria-label="Diğer cihazdaki son kayıtlar yüklendi"
          data-testid="drive-auto-loaded-banner"
          className="rounded-lg border border-emerald-300 bg-emerald-50 p-3.5 flex flex-wrap items-center justify-between gap-2"
        >
          <p className="text-sm font-semibold text-slate-900">
            Diğer cihazdaki son kayıtlarınız yüklendi
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onUndoAutoLoad}
              data-testid="drive-auto-loaded-undo-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-2 text-xs font-semibold"
            >
              Geri al
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDismissUndo}
              data-testid="drive-auto-loaded-dismiss-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-2 text-xs font-medium"
            >
              Tamam
            </button>
          </div>
        </section>
      ) : null}

      {prompt ? (
        <section
          role="status"
          aria-label="Google Drive ve cihaz değişikliği seçimi"
          data-testid="drive-continue-conflict-prompt"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 space-y-2.5"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Hem Google Drive&apos;da hem bu cihazda yeni değişiklikler var
            </p>
            <p className="text-xs text-slate-700 kr-tabular">
              Google Drive yedeği: {formatBackupDateTimeTr(prompt.remoteModifiedTime)}
              {prompt.localUpdatedAt
                ? ` · Bu cihaz: ${formatBackupDateTimeTr(prompt.localUpdatedAt)}`
                : " · Bu cihazda bekleyen değişiklikler var"}
            </p>
            <p className="text-xs text-slate-600">
              Drive&apos;dakini seçerseniz bu cihazın kopyası Ayarlar → Yedekleme&apos;de saklanır;
              bu cihazdakini seçerseniz Drive sürümü geçmişte korunur.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onAcceptRemote}
              data-testid="drive-conflict-load-remote-btn"
              className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
            >
              {busy ? "İşleniyor..." : "Drive'dakini yükle"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onAcceptDevice}
              data-testid="drive-conflict-use-device-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
            >
              Bu cihazdakini kullan
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDismissPrompt}
              data-testid="drive-conflict-later-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-2 text-xs font-medium"
            >
              Sonra
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
}
