"use client";

import React from "react";
import type { DuplicateTradeMatch } from "@/components/dashboard/recordTrade";

export interface DuplicateTradeWarningBannerProps {
  match: DuplicateTradeMatch;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Manuel işlem girişinde aynı sembol, yön, adet, fiyat ve tarihte kayıt varsa
 * sakin Türkçe uyarı gösterir ve açık onay ister.
 */
export function DuplicateTradeWarningBanner({
  match,
  onCancel,
  onConfirm,
}: DuplicateTradeWarningBannerProps) {
  const sideLabel = match.side === "buy" ? "Alım" : "Satım";
  return (
    <div
      role="alert"
      data-testid="trade-duplicate-warning"
      className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2"
    >
      <p className="font-semibold">Benzer işlem kaydı zaten mevcut</p>
      <p>
        {match.portfolioName ? (
          <>
            <strong>{match.portfolioName}</strong> portföyünde{" "}
          </>
        ) : null}
        {match.symbol} için {match.tradeDate} tarihinde aynı yön ({sideLabel}), adet ({match.quantity}) ve
        birim fiyat ({match.unitPrice}) ile kayıtlı bir işlem bulunuyor. Yine de kaydetmek istiyor musunuz?
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          data-testid="trade-duplicate-cancel-btn"
          onClick={onCancel}
          className="kr-btn-secondary kr-touch-btn text-xs"
        >
          Vazgeç
        </button>
        <button
          type="button"
          data-testid="trade-duplicate-confirm-btn"
          onClick={onConfirm}
          className="kr-btn-primary kr-touch-btn text-xs"
        >
          Yine de Kaydet
        </button>
      </div>
    </div>
  );
}
