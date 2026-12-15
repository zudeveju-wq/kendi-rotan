"use client";

import React from "react";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { formatBackupDateTimeTr } from "./backupUiHelpers";

export interface DriveVersionHistoryPanelProps {
  conflictBranches: DriveVersionSummary[];
  previousVersions: DriveVersionSummary[];
  disabled: boolean;
  onPreviewBranch: (fileId: string) => void;
  onPreviewPrevious: (fileId: string) => void;
}

/**
 * Cakisan iki Drive dalini (tek kazanan secmeden) ve onceki dogrulanmis surumleri
 * yalnizca gerektiginde (Progressive Disclosure) kullanicinin onizleme + onayina sunar.
 */
export function DriveVersionHistoryPanel({
  conflictBranches,
  previousVersions,
  disabled,
  onPreviewBranch,
  onPreviewPrevious,
}: DriveVersionHistoryPanelProps) {
  if (conflictBranches.length === 0 && previousVersions.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      {conflictBranches.length > 0 ? (
        <section
          role="status"
          aria-label="Çakışan Google Drive yedek sürümleri"
          data-testid="drive-conflict-branches-panel"
          className="rounded-md border border-amber-300 bg-amber-50 p-3 space-y-2"
        >
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-amber-950">
              Çakışan Drive Yedek Sürümleri ({conflictBranches.length})
            </p>
            <p className="text-[11px] text-amber-900">
              İki ayrı kayıt tespit edildi. Otomatik birleştirme veya silme yapılmadı; her iki sürüm de
              korundu. Seçtiğiniz sürüm yalnızca bu cihaza yüklenir; uzaktaki çakışma sürerken yeni
              Drive yazımı bekletilir.
            </p>
          </div>
          <ul className="space-y-1.5">
            {conflictBranches.map((branch, idx) => (
              <li
                key={branch.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-200 bg-white px-2.5 py-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-medium text-slate-900 kr-tabular">
                    Sürüm {idx + 1} · {formatBackupDateTimeTr(branch.exportedAt)}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {branch.mode === "encrypted_v1" ? "Gelişmiş Gizlilik (Şifreli)" : "Standart"}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPreviewBranch(branch.id)}
                  data-testid={`drive-conflict-branch-btn-${idx}`}
                  className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-1.5 text-xs font-semibold"
                >
                  Önizle ve Seç
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {conflictBranches.length === 0 && previousVersions.length > 0 ? (
        <details
          data-testid="drive-previous-versions-panel"
          className="rounded-md border border-slate-200 bg-white p-2.5"
        >
          <summary className="flex min-h-[48px] cursor-pointer items-center justify-between text-xs font-semibold text-slate-800">
            <span>Önceki doğrulanmış sürümler ({previousVersions.length})</span>
          </summary>
          <ul className="mt-2 space-y-1.5">
            {previousVersions.map((ver, idx) => (
              <li
                key={ver.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-medium text-slate-900 kr-tabular">
                    {formatBackupDateTimeTr(ver.exportedAt)}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {ver.mode === "encrypted_v1" ? "Gelişmiş Gizlilik (Şifreli)" : "Standart"}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPreviewPrevious(ver.id)}
                  data-testid={`drive-previous-version-btn-${idx}`}
                  className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-1.5 text-xs font-semibold"
                >
                  Önizle ve Geri Al
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
