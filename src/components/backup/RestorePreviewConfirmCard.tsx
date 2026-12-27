"use client";

import React, { useMemo } from "react";
import {
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";
import { computeBackupStateDiff } from "./backupDiffEngine";
import {
  formatBackupDateTimeTr,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import { RestoreDiffList } from "./RestoreDiffList";

export interface RestorePreviewConfirmCardProps {
  preview: PendingRestorePreview;
  currentState?: StoredAppState;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Geri yükleme öncesi Poka-Yoke önizleme ve açık onay kutusu.
 * Kullanıcı onaylamadan cihazdaki mevcut veriye dokunulmaz.
 */
export function RestorePreviewConfirmCard({
  preview,
  currentState,
  busy = false,
  onConfirm,
  onCancel,
}: RestorePreviewConfirmCardProps) {
  useRegisterOpenUi(true);
  const sourceLabel =
    preview.source === "drive"
      ? "Google Drive yedeği"
      : preview.fileName
        ? `Yedek dosyası (${preview.fileName})`
        : "Yedek dosyası (.json)";

  const { summary } = preview;
  const diffResult = useMemo(() => {
    try {
      const diff = computeBackupStateDiff(
        currentState ?? createDefaultState(),
        preview.envelope.payload,
      );
      return { ok: true as const, diff };
    } catch {
      return { ok: false as const, diff: null };
    }
  }, [currentState, preview.envelope.payload]);

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Geri yükleme önizleme ve onay"
      data-testid="backup-restore-preview"
      className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3 min-w-0"
    >
      <div className="space-y-1">
        <p className="text-sm font-semibold text-slate-900">
          Geri Yükleme Önizlemesi — {sourceLabel}
        </p>
        <p className="text-xs text-slate-600">
          Onayladığınızda bu cihazdaki mevcut kayıtlar aşağıdaki yedek içeriğiyle değiştirilir.
          Vazgeçerseniz mevcut verilerinize dokunulmaz.
        </p>
      </div>

      {preview.localNewerWarning ? (
        <div
          role="alert"
          data-testid="restore-local-newer-warning"
          className="rounded-md border border-rose-400 bg-rose-50 px-3 py-2.5 text-xs text-rose-900 space-y-1"
        >
          <p className="font-semibold">
            Dikkat: Bu cihazda Drive yedeğinden daha yeni değişiklikler var. Devam ederseniz bu
            cihazdaki son işlemler silinir.
          </p>
          {preview.localUpdatedAt ? (
            <p className="text-[11px] text-rose-800 kr-tabular">
              Bu cihazdaki son değişiklik: {formatBackupDateTimeTr(preview.localUpdatedAt)}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs">
        <span className="text-slate-500">Yedek Tarihi: </span>
        <span data-testid="restore-preview-date" className="font-semibold text-slate-900 kr-tabular">
          {formatBackupDateTimeTr(summary.exportedAt)}
        </span>
      </div>

      {diffResult.ok && diffResult.diff ? (
        <RestoreDiffList diff={diffResult.diff} mode="preview" />
      ) : (
        <p
          data-testid="restore-diff-unreadable"
          className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
        >
          Yedek içeriği doğrulanamadığı için kayıt farkı gösterilemiyor.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          data-testid="backup-restore-confirm-btn"
          className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
        >
          Onayla ve Geri Yükle
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          data-testid="backup-restore-cancel-btn"
          className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-medium"
        >
          Vazgeç
        </button>
      </div>
    </div>
  );
}
