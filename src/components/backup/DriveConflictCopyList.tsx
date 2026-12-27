"use client";

import React from "react";
import { formatBackupDateTimeTr } from "./backupUiHelpers";
import type { DriveConflictCopyRecord } from "./driveConflictCopy";

export interface DriveConflictCopyListProps {
  conflictCopies: DriveConflictCopyRecord[];
  disabled: boolean;
  onPreview: (copyId: string) => void;
}

export function DriveConflictCopyList({
  conflictCopies,
  disabled,
  onPreview,
}: DriveConflictCopyListProps) {
  if (conflictCopies.length === 0) {
    return null;
  }
  return (
    <div data-testid="drive-conflict-copy-list" className="space-y-2">
      {conflictCopies.map((copy, idx) => (
        <div
          key={copy.id}
          data-testid={idx === 0 ? "drive-conflict-copy-row" : `drive-conflict-copy-row-${idx}`}
          data-copy-id={copy.id}
          className="rounded-md border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-medium text-slate-800 kr-tabular">
              {conflictCopies.length > 1
                ? `Yükleme öncesi cihaz kopyası ${idx + 1} (${formatBackupDateTimeTr(copy.savedAt)})`
                : `Yükleme öncesi cihaz kopyası (${formatBackupDateTimeTr(copy.savedAt)})`}
            </p>
            <p className="text-[11px] text-slate-600">
              Drive&apos;daki sürüm yüklenmeden önce
            </p>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPreview(copy.id)}
            data-testid={
              idx === 0
                ? "drive-conflict-copy-preview-btn"
                : `drive-conflict-copy-preview-btn-${idx}`
            }
            className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-1.5 text-xs font-semibold"
          >
            Önizle ve Geri Yükle
          </button>
        </div>
      ))}
      <p data-testid="drive-conflict-copy-retention-note" className="text-[11px] text-slate-600">
        Son 3 kopya yalnız bu cihazda saklanır; yer dolarsa eskiler önce silinir.
      </p>
    </div>
  );
}
