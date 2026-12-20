"use client";

import React, { useEffect, useState } from "react";
import { hasOpenDraftUiInDom } from "./openUiDetector";

export interface VersionUpdateBannerProps {
  hasOpenDraft: boolean;
  onReload?: () => void;
}

/**
 * Yeni sürüm hazır olduğunda eski sekmede kapatılamaz, sakin bir bilgi şeridi gösterir.
 * Açık form/çekmece/önizleme varsa iki adımlı bant onayı ister (tarayıcı yerel diyaloğu kullanmaz).
 */
export function VersionUpdateBanner({
  hasOpenDraft,
  onReload,
}: VersionUpdateBannerProps) {
  const [confirmingDraftLoss, setConfirmingDraftLoss] = useState(false);

  useEffect(() => {
    if (!hasOpenDraft && !hasOpenDraftUiInDom() && confirmingDraftLoss) {
      setConfirmingDraftLoss(false);
    }
  }, [confirmingDraftLoss, hasOpenDraft]);

  const performReload = () => {
    if (onReload) {
      onReload();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  const handlePrimaryClick = () => {
    if (hasOpenDraft || hasOpenDraftUiInDom()) {
      setConfirmingDraftLoss(true);
      return;
    }
    performReload();
  };

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="Yeni sürüm bildirimi"
      data-testid="version-update-banner"
      className="kr-card flex flex-col gap-2.5 border p-3 sm:flex-row sm:items-center sm:justify-between"
      style={{
        backgroundColor: "var(--bg-elevated)",
        borderColor: "var(--accent)",
      }}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="break-words text-sm font-semibold text-slate-900">
          Uygulamanın yeni sürümü hazır. Verilerinizin güvenliği için bu sekmede değişiklikler kaydedilmiyor.
        </p>
        {confirmingDraftLoss ? (
          <p
            data-testid="version-update-draft-warning"
            className="break-words text-xs font-medium text-slate-700"
          >
            Açık formdaki yazdıklarınız kaybolacak.
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {confirmingDraftLoss ? (
          <button
            type="button"
            data-testid="version-update-confirm-reload-btn"
            onClick={performReload}
            className="kr-btn-primary kr-touch-btn min-h-[48px] min-w-[48px] shrink-0 whitespace-nowrap px-4 text-xs font-semibold sm:text-sm"
          >
            Yine de yenile
          </button>
        ) : (
          <button
            type="button"
            data-testid="version-update-reload-btn"
            onClick={handlePrimaryClick}
            className="kr-btn-primary kr-touch-btn min-h-[48px] min-w-[48px] shrink-0 whitespace-nowrap px-4 text-xs font-semibold sm:text-sm"
          >
            Yenile
          </button>
        )}
      </div>
    </section>
  );
}
