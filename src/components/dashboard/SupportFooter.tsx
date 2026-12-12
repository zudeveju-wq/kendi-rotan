"use client";

import React from "react";
import Link from "next/link";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";

export interface SupportFooterProps {
  donationUrl?: string;
  hideSupport?: boolean;
  embedded?: boolean;
}

function LegalLinks() {
  return (
    <>
      <Link
        href="/gizlilik"
        data-testid="support-privacy-link"
        className="kr-touch-target min-h-[44px] rounded-md border border-slate-300 kr-surface px-3 text-xs font-medium text-slate-700"
      >
        {tr.legal.privacyLinkLabel}
      </Link>
      <Link
        href="/kullanim-kosullari"
        data-testid="support-terms-link"
        className="kr-touch-target min-h-[44px] rounded-md border border-slate-300 kr-surface px-3 text-xs font-medium text-slate-700"
      >
        {trLegal.termsLinkLabel}
      </Link>
      <Link
        href="/veri-silme"
        data-testid="support-data-deletion-link"
        className="kr-touch-target min-h-[44px] rounded-md border border-slate-300 kr-surface px-3 text-xs font-medium text-slate-700"
      >
        {tr.legal.dataDeletionLinkLabel}
      </Link>
    </>
  );
}

export function SupportFooter({
  donationUrl,
  hideSupport = false,
  embedded = false,
}: SupportFooterProps) {
  return (
    <footer
      aria-label={tr.legal.privacyLinkLabel}
      data-testid="support-legal-footer"
      data-external-support={hideSupport || donationUrl ? "off" : "off"}
      className={embedded ? "space-y-3" : "kr-card mt-6 space-y-3 p-4"}
    >
      <div className="flex flex-wrap items-center gap-2">
        <LegalLinks />
      </div>
      <p data-testid="legal-short-disclaimer" className="text-[11px] text-slate-600">
        {trLegal.shortDisclaimer}
      </p>
    </footer>
  );
}
