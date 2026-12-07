"use client";

import React from "react";

export interface VaultAutoSyncNoticeBannerProps {
  message: string;
  onOpenVault: () => void;
  onDismiss: () => void;
}

/**
 * Otomatik E2EE senkron sirasinda 401 (UNAUTHORIZED_VAULT_ACCESS) veya parola yenileme
 * gerektiginde kullaniciyi sakin bir dille TR & Gizlilik paneline yonlendiren bildirim seridi.
 */
export function VaultAutoSyncNoticeBanner({
  message,
  onOpenVault,
  onDismiss,
}: VaultAutoSyncNoticeBannerProps) {
  return (
    <div
      role="status"
      data-testid="vault-autosync-notice"
      className="kr-tone-gold flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-xs"
    >
      <p className="font-medium">{message}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenVault}
          data-testid="vault-autosync-open-btn"
          className="kr-touch-btn rounded-md border border-current px-3 py-1 text-xs font-semibold"
        >
          TR &amp; Gizlilik’e Git
        </button>
        <button
          type="button"
          onClick={onDismiss}
          data-testid="vault-autosync-dismiss-btn"
          className="kr-touch-btn rounded-md px-2.5 py-1 text-xs font-medium opacity-80 hover:opacity-100"
        >
          Kapat
        </button>
      </div>
    </div>
  );
}
