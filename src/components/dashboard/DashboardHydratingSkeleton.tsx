"use client";

import React from "react";

/**
 * Hidrasyon tamamlanana kadar demo rakam flaşını ve düzen kaymasını (CLS) engelleyen
 * KR03-A uyumlu yükleme iskeleti. Hero + pusula + kart yerleşimiyle hizalıdır.
 */
export function DashboardHydratingSkeleton() {
  return (
    <section
      role="status"
      aria-busy="true"
      aria-live="polite"
      data-testid="dashboard-hydrating-skeleton"
      className="kr-overview-surface min-w-0"
    >
      <span className="sr-only">Portföy verileri yükleniyor...</span>

      <div className="space-y-2 animate-pulse">
        <div className="h-3 w-36 rounded bg-slate-200" />
        <div className="h-9 w-56 rounded bg-slate-200" />
        <div className="h-4 w-72 max-w-full rounded bg-slate-100" />
      </div>

      <div className="kr-hero-grid">
        <div className="kr-hero-card animate-pulse p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="h-3 w-32 rounded bg-white/15" />
            <div className="h-6 w-32 rounded-full bg-white/15" />
          </div>
          <div className="h-12 w-60 max-w-full rounded bg-white/20" />
          <div className="h-3 w-48 rounded bg-white/15" />
          <div className="grid grid-cols-3 gap-3 border-t border-white/15 pt-4">
            <div className="h-10 rounded bg-white/10" />
            <div className="h-10 rounded bg-white/10" />
            <div className="h-10 rounded bg-white/10" />
          </div>
          <div className="flex gap-2 pt-2">
            <div className="h-12 w-32 rounded-full bg-white/20" />
            <div className="h-12 w-36 rounded-full bg-white/10" />
          </div>
        </div>

        <div className="kr-paper-card kr-compass-card animate-pulse">
          <div className="space-y-2">
            <div className="h-3 w-28 rounded bg-slate-200" />
            <div className="h-6 w-40 rounded bg-slate-200" />
          </div>
          <div className="mx-auto my-2 h-40 w-40 rounded-full border-8 border-slate-200" />
          <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
            <div className="h-10 rounded bg-slate-100" />
            <div className="h-10 rounded bg-slate-100" />
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="kr-paper-card animate-pulse space-y-3 p-5">
          <div className="h-4 w-36 rounded bg-slate-200" />
          <div className="h-40 rounded-xl bg-slate-100" />
        </div>
        <div className="kr-paper-card animate-pulse space-y-3 p-5">
          <div className="h-4 w-32 rounded bg-slate-200" />
          <div className="h-40 rounded-xl bg-slate-100" />
        </div>
      </div>
    </section>
  );
}
