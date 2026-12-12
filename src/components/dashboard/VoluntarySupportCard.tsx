"use client";

import React, { useEffect, useState } from "react";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";
import { isKendiRotanAndroidUserAgent } from "./androidAppUa";
import { validateDonationUrl } from "./donationUrl";

export interface VoluntarySupportCardProps {
  isAndroidApp: boolean;
  donationUrl?: string;
}

function AndroidFreeProjectNote() {
  return (
    <section
      aria-label="Ücretsiz ve reklamsız bağımsız proje"
      data-testid="support-project-card"
      className="kr-card space-y-2 p-4"
    >
      <h2 className="text-sm font-semibold text-slate-900">Ücretsiz & Reklamsız Bağımsız Proje</h2>
      <p className="text-xs text-slate-600">
        Kendi Rotan %100 ücretsiz, reklamsız ve takipçisizdir. Rozet, özel tema veya kilitli özellik
        yoktur.
      </p>
    </section>
  );
}

export function VoluntarySupportCard({ isAndroidApp, donationUrl }: VoluntarySupportCardProps) {
  const [uaAndroid, setUaAndroid] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const android = isAndroidApp || uaAndroid;

  useEffect(() => {
    setUaAndroid(isKendiRotanAndroidUserAgent(navigator.userAgent));
  }, []);

  if (android) {
    return <AndroidFreeProjectNote />;
  }

  const safeDonationUrl = validateDonationUrl(
    donationUrl !== undefined ? donationUrl : process.env.NEXT_PUBLIC_DONATION_URL,
  );

  return (
    <section
      aria-label={tr.settings.supportAria}
      data-testid="support-project-card"
      className="kr-card space-y-3 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">{tr.settings.supportTitle}</h2>
          <p className="text-xs text-slate-600">{tr.settings.supportSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          data-testid="support-project-button"
          className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-800"
        >
          {tr.settings.supportButton}
        </button>
      </div>
      <p data-testid="support-voluntary-disclosure" className="text-xs text-slate-600">
        {trLegal.voluntaryDonationDisclosure} Uygulama %100 ücretsiz, reklamsız ve takipçisizdir;
        rozet, özel tema veya kilitli özellik yoktur.
      </p>
      {expanded ? (
        <div
          data-testid="support-project-details"
          className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-3 text-xs text-slate-700"
        >
          <p>{tr.settings.supportDescription}</p>
          {safeDonationUrl ? (
            <a
              href={safeDonationUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="support-donation-link"
              className="kr-touch-target inline-flex rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-900"
            >
              {tr.settings.supportOpenLink}
            </a>
          ) : (
            <p data-testid="support-donation-unavailable" className="font-medium text-slate-600">
              {tr.settings.supportUnavailable}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
