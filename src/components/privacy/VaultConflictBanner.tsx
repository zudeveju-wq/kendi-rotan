"use client";

import React from "react";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";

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
 * Kasa eşitleme farkı olduğunda teknik terimler yerine
 * kullanıcıya adım adım çözüm seçenekleri sunan bilgilendirme kartı.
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
    ? "Yeni Kasa Anahtarı Hazır"
    : isRemoteNewer
      ? "Diğer Cihazınızda Daha Güncel Veri Var"
      : "Cihazlar Arasında Eşitleme Farkı Bulundu";

  const body = isFreshRemoteVault
    ? "Bu kasa anahtarı için bulutta henüz kayıt yok. Mevcut portföyünüzü güvenle buluta kaydedebilirsiniz."
    : "Aynı kasa birden fazla cihazda veya sekmede güncellenmiş. Veri kaybı olmaması için aşağıdaki adımlardan birini seçin:";

  const refreshLabel = isRemoteNewer
    ? "Buluttaki Güncel Veriyi Al"
    : "Buluttan Yenile";

  const mergeLabel = merging
    ? "Birleştiriliyor..."
    : "İkisini Birleştir (Önerilen)";

  return (
    <div
      role="alert"
      data-testid="vault-conflict-banner"
      className="rounded-lg border kr-tone-gold p-3 space-y-2.5"
    >
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-slate-800">{body}</p>

      {isFreshRemoteVault && onStartFreshVault ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onStartFreshVault}
            disabled={busy}
            data-testid="vault-conflict-start-fresh-btn"
            className="kr-btn-primary kr-touch-btn text-xs"
          >
            {busy ? "Başlatılıyor..." : "Yeni Kasayı v1 Olarak Başlat"}
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <ol className="space-y-1 text-xs text-slate-700 list-decimal pl-4">
            <li>
              <strong>İkisini Birleştir:</strong> Her iki cihazdaki işlemleri kayıp olmadan tek kasada birleştirir.
            </li>
            <li>
              <strong>Buluttaki Veriyi Al:</strong> Diğer cihazdaki son durumu indirir; bu cihazdaki eşitlenmemiş değişikliklerin yerine geçer.
            </li>
            {onForcePushLocal ? (
              <li>
                <strong>Bu Cihazdakini Koru:</strong> Yalnızca bu cihazdaki veriyi esas alır ve buluttakinin üzerine yazar.
              </li>
            ) : null}
          </ol>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={onMergeAndSync}
              disabled={busy}
              data-testid="vault-conflict-merge-btn"
              className="kr-btn-primary kr-touch-btn text-xs"
            >
              {mergeLabel}
            </button>
            <button
              type="button"
              onClick={onRefreshFromServer}
              disabled={busy}
              data-testid="vault-conflict-refresh-btn"
              className="kr-btn-secondary kr-touch-btn text-xs"
            >
              {refreshLabel}
            </button>
            {onForcePushLocal ? (
              <InlineConfirmButton
                label="Bu Cihazdakini Koru"
                confirmLabel="Emin misin? Bulutun Üzerine Yaz"
                cancelLabel="Vazgeç"
                disabled={busy}
                onConfirm={onForcePushLocal}
                testId="vault-conflict-force-push-btn"
                confirmTestId="vault-conflict-force-push-confirm-btn"
                cancelTestId="vault-conflict-force-push-cancel-btn"
                className="kr-btn-secondary kr-touch-btn text-xs"
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
