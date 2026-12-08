"use client";

import React, { useState } from "react";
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
  type CustomPortfolio,
  type NetWorthSnapshot,
} from "@/core/finance";
import { QuickEntryPanel } from "./QuickEntryPanel";

export interface QuickAssetAddSheetProps {
  portfolios: readonly CustomPortfolio[];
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
}

export function QuickAssetAddSheet({
  portfolios,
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
}: QuickAssetAddSheetProps) {
  const safePortfolios = sanitizeCustomPortfolios(portfolios);
  const initialId =
    defaultPortfolioId && safePortfolios.some((item) => item.id === defaultPortfolioId)
      ? defaultPortfolioId
      : resolveFallbackPortfolioId(safePortfolios);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>(initialId);

  return (
    <RecordEditSheet
      title={tr.quickAdd.quickAssetSheetTitle}
      testId="quick-asset-add-sheet"
      onClose={onClose}
    >
      <QuickEntryPanel
        initialKind="ASSET_BUY"
        portfolios={safePortfolios}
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
      />
    </RecordEditSheet>
  );
}
