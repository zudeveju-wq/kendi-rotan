"use client";

import React from "react";
import { tr } from "@/content/tr";

export interface OverviewRouteNotesProps {
  lines: ReadonlyArray<string>;
}

/**
 * Hero içindeki özet yorum cümlelerini hero altında "Rota notları" kart dizisi olarak sunar.
 */
export function OverviewRouteNotes({ lines }: OverviewRouteNotesProps) {
  if (lines.length === 0) return null;

  return (
    <section
      aria-label={tr.overviewPolish.humanSummaryAria}
      data-testid="overview-route-notes"
      className="min-w-0 space-y-3"
    >
      <div>
        <p className="kr-eyebrow">{tr.overview.routeNotesEyebrow}</p>
        <h2 className="kr-card-serif-title">{tr.overview.routeNotesTitle}</h2>
      </div>
      <div
        data-testid="overview-human-summary"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        {lines.map((line, index) => (
          <article
            key={index}
            data-testid={`route-note-card-${index}`}
            className="kr-card kr-route-note-card p-4 text-xs leading-relaxed"
          >
            <p className="text-slate-700">{line}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
