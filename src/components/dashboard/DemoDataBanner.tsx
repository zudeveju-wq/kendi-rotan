"use client";

import React from "react";
import { tr } from "@/content/tr";

export interface DemoDataBannerProps {
  onClearDemoAndStart: () => void;
}

/**
 * Uygulama ilk açılışta veya örnek veri modundayken üstte gösterilen sakin bilgilendirme şeridi.
 */
export function DemoDataBanner({ onClearDemoAndStart }: DemoDataBannerProps) {
  return (
    <section
      aria-label={tr.demoMode.bannerAria}
      data-testid="demo-data-banner"
      className="kr-card flex flex-col gap-2.5 border p-3 sm:flex-row sm:items-center sm:justify-between"
      style={{
        backgroundColor: "var(--gold-soft)",
        borderColor: "var(--warning)",
      }}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-semibold text-slate-900">
          {tr.demoMode.bannerTitle}
        </p>
        <p className="text-xs text-slate-600">{tr.demoMode.bannerDesc}</p>
      </div>
      <button
        type="button"
        data-testid="demo-clear-start-btn"
        onClick={onClearDemoAndStart}
        className="kr-btn-primary kr-touch-btn shrink-0 whitespace-nowrap px-3 text-xs font-semibold sm:text-sm"
      >
        {tr.demoMode.bannerClearBtn}
      </button>
    </section>
  );
}
