"use client";

import React from "react";

/**
 * Hidrasyon tamamlanana kadar demo rakam flaşını ve düzen kaymasını (CLS) engelleyen
 * Calm Fintech iskeleti. FinancialXRayCard, sekme çubuğu ve kart aralıklarıyla hizalıdır.
 */
export function DashboardHydratingSkeleton() {
  return (
    <section
      role="status"
      aria-busy="true"
      aria-live="polite"
      data-testid="dashboard-hydrating-skeleton"
      className="min-w-0 space-y-4"
    >
      <span className="sr-only">Portföy verileri yükleniyor...</span>

      {/* Üst durum rozeti satırı ile hizalı yer tutucu */}
      <div className="flex justify-end">
        <div className="h-12 w-44 animate-pulse rounded-lg border border-slate-200 bg-slate-200" />
      </div>

      {/* FinancialXRayCard ile eşleşen ana özet iskeleti */}
      <div className="kr-card animate-pulse space-y-4 p-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="space-y-1.5">
            <div className="h-4 w-32 rounded bg-slate-200" />
            <div className="h-3 w-52 rounded bg-slate-100" />
          </div>
          <div className="h-6 w-28 rounded-full bg-slate-200" />
        </div>

        <div className="space-y-2">
          <div className="h-3 w-28 rounded bg-slate-100" />
          <div className="h-8 w-52 rounded bg-slate-200" />
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="h-24 rounded-lg border border-slate-200 bg-slate-100" />
          <div className="h-24 rounded-lg border border-slate-200 bg-slate-100" />
          <div className="h-24 rounded-lg border border-slate-200 bg-slate-100" />
        </div>
      </div>

      {/* Portföy Dağılımı & Grafik kartı ile eşleşen alt iskelet */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="kr-card animate-pulse space-y-3 p-4">
          <div className="h-4 w-36 rounded bg-slate-200" />
          <div className="h-40 rounded-lg bg-slate-100" />
        </div>
        <div className="kr-card animate-pulse space-y-3 p-4">
          <div className="h-4 w-32 rounded bg-slate-200" />
          <div className="h-40 rounded-lg bg-slate-100" />
        </div>
      </div>
    </section>
  );
}
