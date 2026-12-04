"use client";

import React, { useState } from "react";
import { validateDonationUrl } from "./donationUrl";

export interface SupportFooterProps {
  donationUrl?: string;
}

/**
 * Deneyimi bozmayan, reklamsiz ve ucretsiz gonullu destek alani.
 * Yalnizca "Projeyi Yasat / Destekle" baglantisi ve seffaf bilgi sunar.
 */
export function SupportFooter({ donationUrl }: SupportFooterProps) {
  const [expanded, setExpanded] = useState(false);
  const safeDonationUrl = validateDonationUrl(
    donationUrl !== undefined ? donationUrl : process.env.NEXT_PUBLIC_DONATION_URL,
  );

  return (
    <footer
      aria-label="Proje bilgisi ve gönüllü destek"
      data-testid="support-project-card"
      className="kr-card mt-6 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Kendi Rotan — %100 Ücretsiz, Reklamsız ve Sıfır İzleyici
          </p>
          <p className="text-xs text-slate-600">
            Ücret duvarı veya abonelik yoktur. Verileriniz tarayıcınızda ve şifreli kasada kalır.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          data-testid="support-project-button"
          className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          Projeyi Yaşat / Destekle
        </button>
      </div>

      {expanded ? (
        <div
          data-testid="support-project-details"
          className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"
        >
          <p>
            Kendi Rotan açık kaynak ve $0/ay maliyetli topluluk ilkeleriyle geliştirilir.
            Gönüllü destekler yalnızca alan adı ve açık veri altyapısının sürekliliği için
            kullanılır.
          </p>

          {safeDonationUrl ? (
            <div className="pt-1">
              <a
                href={safeDonationUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="support-donation-link"
                className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
              >
                Gönüllü Destek Sayfasını Aç
              </a>
            </div>
          ) : (
            <p data-testid="support-donation-unavailable" className="font-medium text-slate-600">
              Gönüllü destek bağlantısı yakında aktif olacak
            </p>
          )}
        </div>
      ) : null}
    </footer>
  );
}
