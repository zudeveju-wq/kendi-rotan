"use client";

import React, { useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import {
  QUICK_ENTRY_PRESETS,
  buildQuickHolding,
  createNetWorthSnapshot,
  mergeNetWorthSnapshot,
  type NetWorthSnapshot,
  type QuickEntryKind,
  type QuickHoldingDraft,
} from "@/core/finance";

export interface QuickEntryPanelProps {
  defaultMonth?: string;
  initialKind?: QuickEntryKind | null;
  initialSnapshots?: NetWorthSnapshot[];
  snapshots?: NetWorthSnapshot[];
  onAddSnapshot?: (snapshot: NetWorthSnapshot) => { skipped: boolean };
  onAddHolding?: (draft: QuickHoldingDraft) => void;
}

export function QuickEntryPanel({
  defaultMonth = "2026-12",
  initialKind = null,
  initialSnapshots = [],
  snapshots: controlledSnapshots,
  onAddSnapshot,
  onAddHolding,
}: QuickEntryPanelProps) {
  const [kind, setKind] = useState<QuickEntryKind | null>(initialKind);
  const [month, setMonth] = useState(defaultMonth);
  const [localSnapshots, setLocalSnapshots] = useState<NetWorthSnapshot[]>(initialSnapshots);
  const [status, setStatus] = useState<string | null>(null);
  const snapshots = controlledSnapshots ?? localSnapshots;

  const applyPreset = (amount: string) => {
    if (kind === "NET_WORTH_SNAPSHOT") {
      try {
        const next = createNetWorthSnapshot(month, amount, "TRY");
        if (onAddSnapshot) {
          const exists = snapshots.some((item) => item.fingerprint === next.fingerprint);
          onAddSnapshot(next);
          setStatus(exists ? "Bu anlık görüntü zaten kayıtlı." : "Aylık net varlık kaydedildi.");
        } else {
          const merged = mergeNetWorthSnapshot(localSnapshots, next);
          setLocalSnapshots(merged.snapshots);
          setStatus(merged.skipped ? "Bu anlık görüntü zaten kayıtlı." : "Aylık net varlık kaydedildi.");
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "Tutar doğrulanamadı.");
      }
      return;
    }
    if (kind !== "CASH_ADD" && kind !== "ASSET_BUY") {
      return;
    }
    try {
      const draft = buildQuickHolding(kind, amount);
      onAddHolding?.(draft);
      setStatus(kind === "CASH_ADD" ? "Nakit eklendi." : "Varlık eklendi.");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Tutar doğrulanamadı.");
    }
  };

  return (
    <section aria-label="Hızlı giriş ve aylık net varlık" className="kr-card space-y-3 p-4" data-testid="quick-entry-panel">
      <div>
        <h2 className="text-base font-semibold text-slate-900">2 Dokunuşlu Giriş</h2>
        <p className="text-xs text-slate-600">Banka şifresi yok. Önce tür, sonra tutar.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="kr-touch-target rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800" data-testid="quick-kind-cash" onClick={() => setKind("CASH_ADD")}>
          Nakit
        </button>
        <button type="button" className="kr-touch-target rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800" data-testid="quick-kind-asset" onClick={() => setKind("ASSET_BUY")}>
          Varlık
        </button>
        <button type="button" className="kr-touch-target rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800" data-testid="quick-kind-snapshot" onClick={() => setKind("NET_WORTH_SNAPSHOT")}>
          Aylık Net
        </button>
      </div>
      {kind === "NET_WORTH_SNAPSHOT" ? (
        <label className="block text-xs text-slate-600">
          Ay
          <input className="input-field kr-tabular mt-1" value={month} onChange={(event) => setMonth(event.target.value)} data-testid="snapshot-month" />
        </label>
      ) : null}
      {kind ? (
        <div className="flex flex-wrap gap-2" data-testid="quick-presets">
          {QUICK_ENTRY_PRESETS.map((preset, index) => (
            <button
              key={preset}
              type="button"
              className="kr-touch-target kr-tabular rounded-md border border-slate-900 bg-slate-900 px-3 text-sm font-medium text-white"
              data-testid={`quick-preset-${index}`}
              aria-label="Tutarı onayla"
              onClick={() => applyPreset(preset)}
            >
              <MaskedAmount amount={preset} currency="TRY" className="kr-tabular" />
            </button>
          ))}
        </div>
      ) : null}
      {snapshots.map((item) => (
        <p key={item.fingerprint} className="kr-tabular text-sm text-slate-800" data-testid="net-worth-snapshot">
          {item.month}{" "}
          <MaskedAmount amount={item.netWorth} currency={item.currency} className="kr-tabular" />
        </p>
      ))}
      {status ? (
        <p className="text-xs text-slate-600" data-testid="quick-entry-status">
          {status}
        </p>
      ) : null}
    </section>
  );
}
