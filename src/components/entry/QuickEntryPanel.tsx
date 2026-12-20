"use client";

import React, { useState } from "react";
import type { BulkHoldingCommitInput } from "@/components/dashboard/bulkAssetCommit";
import type { QuickEntryEditPatch, QuickEntryRecord, SnapshotEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { RecordActions } from "@/components/records/recordUi";
import {
  QUICK_ENTRY_PRESETS,
  buildQuickHolding,
  createNetWorthSnapshot,
  mergeNetWorthSnapshot,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type CsvGroupHoldingLike,
  type CustomPortfolio,
  type NetWorthSnapshot,
  type QuickEntryKind,
  type QuickHoldingDraft,
} from "@/core/finance";
import { QuickEntryEditSheet, SnapshotEditSheet } from "./QuickRecordEditor";
import { SimpleCsvImportPanel } from "./SimpleCsvImportPanel";
import type { BulkCommitOptions, BulkCommitStatus } from "./csvCommitOutcome";

export interface QuickEntryPanelProps {
  defaultMonth?: string;
  initialKind?: QuickEntryKind | null;
  initialSnapshots?: NetWorthSnapshot[];
  snapshots?: NetWorthSnapshot[];
  quickEntries?: QuickEntryRecord[];
  onAddSnapshot?: (snapshot: NetWorthSnapshot) => { skipped: boolean };
  onUpdateSnapshot?: (fingerprint: string, patch: SnapshotEditPatch) => void;
  onDeleteSnapshot?: (fingerprint: string) => void;
  onAddHolding?: (draft: QuickHoldingDraft) => void;
  onAddQuickEntry?: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => void;
  onUpdateQuickEntry?: (id: string, patch: QuickEntryEditPatch) => void;
  onDeleteQuickEntry?: (id: string) => void;
  portfolios?: readonly CustomPortfolio[];
  holdings?: readonly CsvGroupHoldingLike[];
  usdTryRate?: string;
  selectedPortfolioId?: string;
  onSelectPortfolio?: (portfolioId: string) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions) => BulkCommitStatus | unknown;
}

export function QuickEntryPanel({
  defaultMonth = "2026-12",
  initialKind = null,
  initialSnapshots = [],
  snapshots: controlledSnapshots,
  quickEntries = [],
  onAddSnapshot,
  onUpdateSnapshot,
  onDeleteSnapshot,
  onAddHolding,
  onAddQuickEntry,
  onUpdateQuickEntry,
  onDeleteQuickEntry,
  portfolios,
  holdings,
  usdTryRate,
  selectedPortfolioId,
  onSelectPortfolio,
  onCommitBulkAssets,
}: QuickEntryPanelProps) {
  const safePortfolios = portfolios && portfolios.length > 0 ? sanitizeCustomPortfolios(portfolios) : [];
  const resolvedPortfolioId =
    selectedPortfolioId && safePortfolios.some((item) => item.id === selectedPortfolioId)
      ? selectedPortfolioId
      : safePortfolios.length > 0
        ? resolveFallbackPortfolioId(safePortfolios)
        : undefined;
  const [localPortfolioId, setLocalPortfolioId] = useState<string | undefined>(resolvedPortfolioId);
  const activePortfolioId = selectedPortfolioId ? resolvedPortfolioId : localPortfolioId ?? resolvedPortfolioId;
  const [kind, setKind] = useState<QuickEntryKind | null>(initialKind);
  const [month, setMonth] = useState(defaultMonth);
  const [localSnapshots, setLocalSnapshots] = useState<NetWorthSnapshot[]>(initialSnapshots);
  const [status, setStatus] = useState<string | null>(null);
  const [editingSnapshot, setEditingSnapshot] = useState<string | null>(null);
  const [editingQuick, setEditingQuick] = useState<string | null>(null);
  const [showCsvImport, setShowCsvImport] = useState(false);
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
      if (onAddQuickEntry) {
        onAddQuickEntry(kind, amount, activePortfolioId);
      } else {
        onAddHolding?.(buildQuickHolding(kind, amount));
      }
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
      {safePortfolios.length > 0 && kind !== "NET_WORTH_SNAPSHOT" ? (
        <label className="block text-xs text-slate-600">
          Hedef Portföy
          <select
            value={activePortfolioId ?? ""}
            onChange={(event) => {
              setLocalPortfolioId(event.target.value);
              onSelectPortfolio?.(event.target.value);
            }}
            data-testid="quick-asset-portfolio-select"
            className="input-field mt-1 w-full"
          >
            {safePortfolios.map((pf) => (
              <option key={pf.id} value={pf.id}>
                {pf.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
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
        <button
          type="button"
          className="kr-touch-target rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800"
          data-testid="quick-kind-csv"
          onClick={() => setShowCsvImport((prev) => !prev)}
        >
          CSV Aktar
        </button>
      </div>
      {showCsvImport ? (
        <div className="rounded-md border border-slate-200 bg-slate-50/40 p-3">
          <SimpleCsvImportPanel
            portfolios={safePortfolios}
            existingHoldings={holdings}
            defaultPortfolioId={activePortfolioId}
            defaultUsdTryRate={usdTryRate}
            onCommitImportedTransactions={(_txs, items, options) => {
              const result = onCommitBulkAssets?.(items, {
                ...options,
                onCommitted: () => {
                  options?.onCommitted?.();
                  setStatus(`${items.length} işlem CSV üzerinden aktarıldı.`);
                },
              });
              if (result === undefined || result === "written") {
                setStatus(`${items.length} işlem CSV üzerinden aktarıldı.`);
              }
              return result;
            }}
          />
        </div>
      ) : null}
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
        <div key={item.fingerprint} className="flex flex-wrap items-center justify-between gap-2" data-testid="net-worth-snapshot">
          <p className="kr-tabular text-sm text-slate-800">
            {item.month}{" "}
            <MaskedAmount amount={item.netWorth} currency={item.currency} className="kr-tabular" />
          </p>
          <RecordActions
            editLabel={`${item.month} anlık görüntüsünü düzenle`}
            deleteLabel={`${item.month} anlık görüntüsünü sil`}
            editTestId={`snapshot-edit-${item.fingerprint}`}
            deleteTestId={`snapshot-delete-${item.fingerprint}`}
            onEdit={() => setEditingSnapshot(item.fingerprint)}
            onDelete={() => onDeleteSnapshot?.(item.fingerprint)}
          />
        </div>
      ))}
      {quickEntries.map((item) => (
        <div key={item.id} className="flex flex-wrap items-center justify-between gap-2" data-testid="quick-entry-row">
          <p className="kr-tabular text-sm text-slate-800">
            {item.kind === "CASH_ADD" ? "Nakit" : "Varlık"} {item.tradeDate}{" "}
            <MaskedAmount amount={item.amount} currency="TRY" className="kr-tabular" />
          </p>
          <RecordActions
            editLabel="Hızlı giriş kaydını düzenle"
            deleteLabel="Hızlı giriş kaydını sil"
            editTestId={`quick-edit-${item.id}`}
            deleteTestId={`quick-delete-${item.id}`}
            onEdit={() => setEditingQuick(item.id)}
            onDelete={() => onDeleteQuickEntry?.(item.id)}
          />
        </div>
      ))}
      {snapshots.find((item) => item.fingerprint === editingSnapshot) ? (
        <SnapshotEditSheet
          snapshot={snapshots.find((item) => item.fingerprint === editingSnapshot)!}
          onClose={() => setEditingSnapshot(null)}
          onSave={(patch) => {
            if (editingSnapshot) {
              onUpdateSnapshot?.(editingSnapshot, patch);
            }
          }}
        />
      ) : null}
      {quickEntries.find((item) => item.id === editingQuick) ? (
        <QuickEntryEditSheet
          entry={quickEntries.find((item) => item.id === editingQuick)!}
          onClose={() => setEditingQuick(null)}
          onSave={(patch) => {
            if (editingQuick) {
              onUpdateQuickEntry?.(editingQuick, patch);
            }
          }}
        />
      ) : null}
      {status ? (
        <p className="text-xs text-slate-600" data-testid="quick-entry-status">
          {status}
        </p>
      ) : null}
    </section>
  );
}
