"use client";

import React from "react";

export interface VaultConflictInfo {
  currentVersion: number;
  expectedVersion: number;
  message: string;
}

export interface VaultConflictBannerProps {
  conflict: VaultConflictInfo;
  busy: boolean;
  merging: boolean;
  onRefreshFromServer: () => void;
  onMergeAndSync: () => void;
  onStartFreshVault?: () => void;
}

export function VaultConflictBanner({
  conflict,
  busy,
  merging,
  onRefreshFromServer,
  onMergeAndSync,
  onStartFreshVault,
}: VaultConflictBannerProps) {
  const isFreshRemoteVault = conflict.currentVersion === 0;

  return (
    <div
      role="alert"
      data-testid="vault-conflict-banner"
      className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-slate-900"
    >
      <p className="text-sm font-semibold">
        {isFreshRemoteVault
          ? `Yeni Kasa Anahtarı Geçişi Tespit Edildi (Yerel v${conflict.expectedVersion} · Sunucu v0)`
          : `Sürüm Çakışması Tespit Edildi (Yerel v${conflict.expectedVersion} · Sunucu v${conflict.currentVersion})`}
      </p>
      <p className="text-xs text-slate-700">
        {isFreshRemoteVault
          ? "Bu kasa anahtarı için sunucuda henüz bir kayıt yok. Mevcut yerel portföyünüzü yeni kasada v1 olarak güvenle başlatabilirsiniz."
          : conflict.message}
      </p>
      <div className="flex flex-wrap gap-2">
        {isFreshRemoteVault && onStartFreshVault ? (
          <button
            type="button"
            onClick={onStartFreshVault}
            disabled={busy}
            data-testid="vault-conflict-start-fresh-btn"
            className="kr-btn-primary text-xs"
          >
            {busy ? "Başlatılıyor..." : "Yeni Kasayı v1 Olarak Başlat"}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onRefreshFromServer}
              disabled={busy}
              data-testid="vault-conflict-refresh-btn"
              className="kr-touch-btn rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100"
            >
              Sunucudan Yenile
            </button>
            <button
              type="button"
              onClick={onMergeAndSync}
              disabled={busy}
              data-testid="vault-conflict-merge-btn"
              className="kr-btn-primary text-xs"
            >
              {merging ? "Birleştiriliyor..." : "Birleştir & Senkronize Et"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
