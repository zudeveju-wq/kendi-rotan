"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { ASSET_CLASS_LABELS, toDecimal } from "@/core/finance";

export function ClosedHoldingsList({
  holdings,
  onSelectDetail,
  onRemove,
}: {
  holdings: HoldingRecord[];
  onSelectDetail: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  if (holdings.length === 0) return null;

  return (
    <div className="space-y-2 border-t border-slate-200 pt-3">
      <h3 className="text-xs font-semibold uppercase text-slate-500">
        Kapanmış Pozisyonlar ({holdings.length})
      </h3>
      <ul className="space-y-1.5">
        {holdings.map((holding) => {
          const realizedDec = toDecimal(holding.realizedPnlTry ?? "0");
          return (
            <li
              key={holding.id}
              data-testid={`holding-row-${holding.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <button
                type="button"
                data-testid={`holding-detail-trigger-${holding.id}`}
                onClick={() => onSelectDetail(holding.id)}
                className="min-h-[48px] w-full min-w-0 flex-1 border-0 bg-transparent p-0 text-left focus:outline-none"
              >
                <span className="font-semibold text-slate-700">{holding.symbol}</span>{" "}
                <span className="text-slate-500">({ASSET_CLASS_LABELS[holding.assetClass]})</span> •{" "}
                <span className="kr-tabular text-slate-600">
                  Gerçekleşen K/Z:{" "}
                  <strong
                    style={{
                      color: realizedDec.gte(0) ? "var(--positive)" : "var(--negative)",
                    }}
                  >
                    <MaskedAmount amount={realizedDec.toFixed(2)} currency="TRY" />
                  </strong>
                </span>
              </button>
              <button
                type="button"
                onClick={() => onRemove(holding.id)}
                className="kr-touch-btn kr-tone-negative rounded border px-2.5 py-1 text-[11px] font-medium"
              >
                Sil
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
