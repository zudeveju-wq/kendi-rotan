"use client";

import React from "react";
import type { VaultRecoveryCardData } from "./vaultRecoveryCard";

export interface VaultRecoveryCardPreviewProps {
  card: VaultRecoveryCardData;
  onDownload: () => void;
  onPrint: () => void;
  onClose: () => void;
}

/**
 * Tek tikla acilan cevrimdisi Kasa Kurtarma Karti onizleme ve indirme/yazdirma paneli.
 */
export function VaultRecoveryCardPreview({
  card,
  onDownload,
  onPrint,
  onClose,
}: VaultRecoveryCardPreviewProps) {
  return (
    <div
      data-testid="vault-recovery-card-preview"
      className="rounded-lg border border-emerald-300 bg-emerald-50/70 p-3.5 space-y-3 text-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Zero-Knowledge Kasa Kurtarma Kartı
          </h3>
          <p className="text-xs text-slate-600">
            Yalnızca cihazınızda üretildi; sunucuya gönderilmez. Ek kasa parolanız güvenlik gereği
            karta yazılmaz.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-testid="vault-recovery-card-close-btn"
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          Kapat
        </button>
      </div>

      <div className="rounded-md border border-dashed border-slate-400 bg-white px-3 py-2.5 text-center">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Kasa Anahtarı
        </p>
        <p
          data-testid="vault-recovery-card-code"
          className="mt-1 font-mono text-base font-bold tracking-widest text-slate-900 sm:text-lg"
        >
          {card.recoveryCode}
        </p>
      </div>

      <div className="grid gap-2 text-xs sm:grid-cols-2">
        <div className="rounded-md border border-slate-200 bg-white p-2">
          <p className="text-[11px] text-slate-500">Anonim Kasa Kimliği</p>
          <p className="font-mono text-[11px] text-slate-800 break-all">{card.vaultDeviceId}</p>
        </div>
        <div className="rounded-md border border-slate-200 bg-white p-2">
          <p className="text-[11px] text-slate-500">Sürüm · Tarih · Ek Parola</p>
          <p className="text-slate-800">
            v{card.vaultVersion} · {card.createdAtLabel} ·{" "}
            {card.hasPassphrase ? "Ek parola var (karta yazılmaz)" : "Ek parola yok"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onDownload}
          data-testid="vault-recovery-card-download-btn"
          className="kr-btn-primary text-xs"
        >
          Kurtarma Kartını İndir (.html)
        </button>
        <button
          type="button"
          onClick={onPrint}
          data-testid="vault-recovery-card-print-btn"
          className="kr-touch-btn rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          Yazdır / PDF Kaydet
        </button>
      </div>
    </div>
  );
}
