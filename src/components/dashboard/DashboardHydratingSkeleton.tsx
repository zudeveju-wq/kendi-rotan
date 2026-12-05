"use client";

import React from "react";

/**
 * Hidrasyon tamamlanana kadar demo rakam flasini engelleyen Calm Fintech iskeleti.
 */
export function DashboardHydratingSkeleton() {
  return (
    <section
      role="status"
      aria-busy="true"
      aria-live="polite"
      data-testid="dashboard-hydrating-skeleton"
      className="space-y-4"
    >
      <span className="sr-only">Portföy verileri yükleniyor...</span>

      <div className="kr-card animate-pulse space-y-3 p-5">
        <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-700" />
        <div className="h-8 w-52 rounded bg-slate-200 dark:bg-slate-700" />
        <div className="grid gap-3 pt-2 sm:grid-cols-3">
          <div className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800/80" />
          <div className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800/80" />
          <div className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800/80" />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="kr-card animate-pulse space-y-3 p-5">
          <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800/80" />
        </div>
        <div className="kr-card animate-pulse space-y-3 p-5">
          <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800/80" />
        </div>
      </div>
    </section>
  );
}
