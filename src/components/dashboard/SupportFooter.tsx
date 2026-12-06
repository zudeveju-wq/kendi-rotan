"use client";

import React, { useState } from "react";
import { tr } from "@/content/tr";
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

      {expanded ? (
        <div
          data-testid="support-project-details"
          className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"
        >
          <p>{tr.settings.supportDescription}</p>

          {safeDonationUrl ? (
            <div className="pt-1">
              <a
                href={safeDonationUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="support-donation-link"
                className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
              >
                {tr.settings.supportOpenLink}
              </a>
            </div>
          ) : (
            <p data-testid="support-donation-unavailable" className="font-medium text-slate-600">
              {tr.settings.supportUnavailable}
            </p>
          )}
        </div>
      ) : null}
    </footer>
  );
}
