"use client";

import React, { useState } from "react";
import Link from "next/link";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";
import { validateDonationUrl } from "./donationUrl";

export interface SupportFooterProps {
  donationUrl?: string;
  hideSupport?: boolean;
}

function LegalLinks() {
  return (
    <>
      <Link
        href="/gizlilik"
        data-testid="support-privacy-link"
        className="kr-touch-target min-h-[44px] rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
      >
        {tr.legal.privacyLinkLabel}
      </Link>
      <Link
        href="/kullanim-kosullari"
        data-testid="support-terms-link"
        className="kr-touch-target min-h-[44px] rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
      >
        {trLegal.termsLinkLabel}
      </Link>
      <Link
        href="/veri-silme"
        data-testid="support-data-deletion-link"
        className="kr-touch-target min-h-[44px] rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
      >
        {tr.legal.dataDeletionLinkLabel}
      </Link>
    </>
  );
}

/**
 * Deneyimi bozmayan, reklamsiz ve ucretsiz gonullu destek alani.
 * Yalnizca "Projeyi Yasat / Destekle" baglantisi ve seffaf bilgi sunar.
 * Play Store ticari satis disi uygulama kurallari geregi Android uygulamasinda
 * (hideSupport=true) bagis/destek alani gizlenir, yalnizca yasal baglantilar kalir.
 */
export function SupportFooter({ donationUrl, hideSupport = false }: SupportFooterProps) {
  const [expanded, setExpanded] = useState(false);

  if (hideSupport) {
    return (
      <footer
        aria-label={tr.legal.privacyLinkLabel}
        data-testid="support-project-card"
        className="kr-card mt-6 p-4 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-end gap-2">
          <LegalLinks />
        </div>
        <p data-testid="legal-short-disclaimer" className="text-right text-[11px] text-slate-500">
          {trLegal.shortDisclaimer}
        </p>
      </footer>
    );
  }

  const safeDonationUrl = validateDonationUrl(
    donationUrl !== undefined ? donationUrl : process.env.NEXT_PUBLIC_DONATION_URL,
  );

  return (
    <footer
      aria-label={tr.settings.supportAria}
      data-testid="support-project-card"
      className="kr-card mt-6 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {tr.settings.supportTitle}
          </p>
          <p className="text-xs text-slate-600">
            {tr.settings.supportSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LegalLinks />
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            data-testid="support-project-button"
            className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            {tr.settings.supportButton}
          </button>
        </div>
      </div>

      {expanded ? (
        <div
          data-testid="support-project-details"
          className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"
        >
          <p>{tr.settings.supportDescription}</p>

          {safeDonationUrl ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={safeDonationUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="support-donation-link"
                className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
              >
                {tr.settings.supportOpenLink}
              </a>
              <span data-testid="support-voluntary-disclosure" className="text-[11px] text-slate-600">
                {trLegal.voluntaryDonationDisclosure}
              </span>
            </div>
          ) : (
            <p data-testid="support-donation-unavailable" className="font-medium text-slate-600">
              {tr.settings.supportUnavailable}
            </p>
          )}
        </div>
      ) : null}

      <p data-testid="legal-short-disclaimer" className="mt-3 text-[11px] text-slate-500">
        {trLegal.shortDisclaimer}
      </p>
    </footer>
  );
}
