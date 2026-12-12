import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";

export const metadata: Metadata = {
  title: trLegal.terms.pageTitle,
  description: trLegal.terms.pageDescription,
};

export default function KullanimKosullariPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          {tr.legal.backToAppLabel}
        </Link>
        <span className="text-xs text-slate-600">{trLegal.versionLabel}</span>
      </div>

      <header className="kr-card p-6 space-y-2">
        <h1 className="text-2xl font-bold text-slate-900">{trLegal.terms.title}</h1>
        <p className="text-sm text-slate-600">{trLegal.terms.subtitle}</p>
      </header>

      <section className="kr-card p-6 space-y-3" aria-labelledby="spk-disclaimer">
        <h2 id="spk-disclaimer" className="text-lg font-semibold text-slate-900">
          {trLegal.terms.spkHeading}
        </h2>
        <p className="text-sm text-slate-700">{trLegal.terms.spkBody1}</p>
        <p className="text-sm text-slate-700">{trLegal.terms.spkBody2}</p>
        <p className="text-sm text-slate-700">{trLegal.shortDisclaimer}</p>
      </section>

      <section className="kr-card p-6 space-y-3" aria-labelledby="calc-and-market-data">
        <h2 id="calc-and-market-data" className="text-lg font-semibold text-slate-900">
          {trLegal.terms.dataHeading}
        </h2>
        <p className="text-sm text-slate-700">{trLegal.terms.dataBody1}</p>
        <p className="text-sm text-slate-700">{trLegal.terms.dataBody2}</p>
      </section>

      <section className="kr-card p-6 space-y-3" aria-labelledby="user-responsibility">
        <h2 id="user-responsibility" className="text-lg font-semibold text-slate-900">
          {trLegal.terms.responsibilityHeading}
        </h2>
        <p className="text-sm text-slate-700">{trLegal.terms.responsibilityBody}</p>
      </section>

      <section className="kr-card p-6 space-y-3" aria-labelledby="free-and-voluntary">
        <h2 id="free-and-voluntary" className="text-lg font-semibold text-slate-900">
          {trLegal.terms.serviceHeading}
        </h2>
        <p className="text-sm text-slate-700">{trLegal.terms.serviceBody}</p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            href="/gizlilik"
            className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            {tr.legal.privacyLinkLabel}
          </Link>
          <Link
            href="/veri-silme"
            className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            {tr.legal.dataDeletionLinkLabel}
          </Link>
          <Link
            href="/"
            className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            {tr.legal.backToAppLabel}
          </Link>
        </div>
      </section>
    </main>
  );
}
