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
  onForcePushLocal?: () => void;
  onStartFreshVault?: () => void;
}

/**
 * Tekil HTTP 409 kasa surum cakismasi bildirimi.
 * Yeni kasa (v0), sunucu daha guncel (remote > local) ve genel cakisma
 * durumlarini tek kaynaktan semantik tema tokenlariyla gosterir.
 */
export function VaultConflictBanner({
  conflict,
  busy,
  merging,
  onRefreshFromServer,
  onMergeAndSync,
  onForcePushLocal,
  onStartFreshVault,
}: VaultConflictBannerProps) {
  const isFreshRemoteVault = conflict.currentVersion === 0;
  const isRemoteNewer = conflict.currentVersion > conflict.expectedVersion;

  const title = isFreshRemoteVault
    ? `Yeni Kasa Anahtarı Geçişi Tespit Edildi (Yerel v${conflict.expectedVersion} · Sunucu v0)`
    : isRemoteNewer
      ? `Sunucuda daha güncel kasa bulundu (Yerel v${conflict.expectedVersion} · Sunucu v${conflict.currentVersion})`
      : `Sürüm Çakışması Tespit Edildi (Yerel v${conflict.expectedVersion} · Sunucu v${conflict.currentVersion})`;

  const body = isFreshRemoteVault
    ? "Bu kasa anahtarı için sunucuda henüz bir kayıt yok. Mevcut yerel portföyünüzü yeni kasada v1 olarak güvenle başlatabilirsiniz."
    : conflict.message;

  const refreshLabel = isRemoteNewer
    ? `Sunucudakini Al (v${conflict.currentVersion})`
    : "Sunucudan Yenile";

  const mergeLabel = merging
    ? "Birleştiriliyor..."
    : isRemoteNewer
      ? "Birleştir & Gönder"
      : "Birleştir & Senkronize Et";

  return (
    <div
      role="alert"
      data-testid="vault-conflict-banner"
      className="rounded-lg border kr-tone-gold p-3 space-y-2"
    >
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-slate-800">{body}</p>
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
              className="kr-touch-btn rounded-md border px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {refreshLabel}
            </button>
            <button
              type="button"
              onClick={onMergeAndSync}
              disabled={busy}
              data-testid="vault-conflict-merge-btn"
              className="kr-btn-primary text-xs"
            >
              {mergeLabel}
            </button>
            {onForcePushLocal ? (
              <button
                type="button"
                onClick={onForcePushLocal}
                disabled={busy}
                data-testid="vault-conflict-force-push-btn"
                className="kr-touch-btn rounded-md border px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                Bendekini Gönder
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
