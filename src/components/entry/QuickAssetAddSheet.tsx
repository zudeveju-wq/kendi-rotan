"use client";

import React, { useState } from "react";
import type { BulkHoldingCommitInput } from "@/components/dashboard/bulkAssetCommit";
import type {
  QuickEntryEditPatch,
  QuickEntryRecord,
  SnapshotEditPatch,
} from "@/components/dashboard/recordTypes";
import { RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import {
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type CsvGroupHoldingLike,
  type CustomPortfolio,
  type NetWorthSnapshot,
} from "@/core/finance";
import { BulkAssetEntryForm } from "./BulkAssetEntryForm";
import { QuickEntryPanel } from "./QuickEntryPanel";
import type { BulkCommitOptions, BulkCommitStatus } from "./csvCommitOutcome";

export interface QuickAssetAddSheetProps {
  portfolios: readonly CustomPortfolio[];
  holdings?: readonly CsvGroupHoldingLike[];
  usdTryRate?: string;
  defaultPortfolioId?: string;
  snapshots: NetWorthSnapshot[];
  quickEntries?: QuickEntryRecord[];
  onClose: () => void;
  onAddSnapshot: (snapshot: NetWorthSnapshot) => { skipped: boolean };
  onUpdateSnapshot: (fingerprint: string, patch: SnapshotEditPatch) => void;
  onDeleteSnapshot: (fingerprint: string) => void;
  onAddQuickEntry: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => void;
  onUpdateQuickEntry: (id: string, patch: QuickEntryEditPatch) => void;
  onDeleteQuickEntry: (id: string) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions) => BulkCommitStatus | unknown;
}

export function QuickAssetAddSheet({
  portfolios,
  holdings,
  usdTryRate,
  defaultPortfolioId,
  snapshots,
  quickEntries,
  onClose,
  onAddSnapshot,
  onUpdateSnapshot,
  onDeleteSnapshot,
  onAddQuickEntry,
  onUpdateQuickEntry,
  onDeleteQuickEntry,
  onCommitBulkAssets,
}: QuickAssetAddSheetProps) {
  const safePortfolios = sanitizeCustomPortfolios(portfolios);
  const initialId =
    defaultPortfolioId && safePortfolios.some((item) => item.id === defaultPortfolioId)
      ? defaultPortfolioId
      : resolveFallbackPortfolioId(safePortfolios);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>(initialId);
  const [showTwoTap, setShowTwoTap] = useState(false);

  return (
    <RecordEditSheet
      title={tr.quickAdd.quickAssetSheetTitle}
      testId="quick-asset-add-sheet"
      onClose={onClose}
    >
      <div className="space-y-4">
        <BulkAssetEntryForm
          portfolios={safePortfolios}
          selectedPortfolioId={selectedPortfolioId}
          onSelectPortfolio={setSelectedPortfolioId}
          onCommitAssets={(items, options) => onCommitBulkAssets?.(items, options)}
        />

        <div className="border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={() => setShowTwoTap((prev) => !prev)}
            data-testid="toggle-two-tap-panel"
            className="kr-touch-target text-xs font-medium text-slate-600 underline"
          >
            {showTwoTap ? "2 Dokunuşlu Girişi Gizle" : "2 Dokunuşlu Hızlı Nakit / Aylık Net"}
          </button>
          {showTwoTap ? (
            <div className="mt-2">
              <QuickEntryPanel
                initialKind="ASSET_BUY"
                portfolios={safePortfolios}
                holdings={holdings}
                usdTryRate={usdTryRate}
                selectedPortfolioId={selectedPortfolioId}
                onSelectPortfolio={setSelectedPortfolioId}
                snapshots={snapshots}
                quickEntries={quickEntries}
                onAddSnapshot={onAddSnapshot}
                onUpdateSnapshot={onUpdateSnapshot}
                onDeleteSnapshot={onDeleteSnapshot}
                onAddQuickEntry={onAddQuickEntry}
                onUpdateQuickEntry={onUpdateQuickEntry}
                onDeleteQuickEntry={onDeleteQuickEntry}
                onCommitBulkAssets={onCommitBulkAssets}
              />
            </div>
          ) : null}
        </div>
      </div>
    </RecordEditSheet>
  );
}
