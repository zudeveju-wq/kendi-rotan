"use client";

import React from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { tr } from "@/content/tr";
import type { BesPendingContribution } from "@/core/finance";
import { formatIsoToTrDate } from "./besUiHelpers";

export function BesContractPendingList({
  contractId,
  pendingItems,
  settlingId,
  onSettle,
}: {
  contractId: string;
  pendingItems: readonly BesPendingContribution[];
  settlingId: string | null;
  onSettle: (pendingId: string) => void;
}) {
  if (pendingItems.length === 0) return null;
  return (
    <div
      data-testid={`bes-pending-list-${contractId}`}
      className="space-y-2.5 rounded-md border kr-tone-gold"
      style={{ padding: "12px" }}
    >
      <p className="text-xs font-semibold">{tr.bes.pendingSectionLabel}</p>
      <ul className="space-y-2">
        {pendingItems.map((item) => {
          const busy = settlingId === item.id;
          return (
            <li
              key={item.id}
              data-testid={`bes-pending-item-${item.id}`}
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-md border border-slate-200 kr-surface text-xs text-slate-800"
              style={{ padding: "10px 12px" }}
            >
              <span className="min-w-0 break-words">
                <MaskedAmount amount={item.amountTry} currency="TRY" className="font-semibold" />{" "}
                {tr.bes.pendingStatusSuffix} · {tr.bes.pendingEstimatedPrefix}{" "}
                <strong className="kr-tabular">{formatIsoToTrDate(item.expectedSettlementDate)}</strong>
              </span>
              <button
                type="button"
                disabled={busy}
                data-testid={`bes-settle-${item.id}`}
                onClick={() => onSettle(item.id)}
                className="kr-btn-positive-soft kr-touch-btn shrink-0 disabled:opacity-50"
              >
                {busy ? tr.bes.settlingBtn : tr.bes.settleNowBtn}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function BesContractActionGrid({
  contractId,
  onOpenOpening,
  onOpenStateUpdate,
  onOpenExtra,
  onOpenAllocation,
  onEdit,
  onDelete,
  onClose,
}: {
  contractId: string;
  onOpenOpening: () => void;
  onOpenStateUpdate?: () => void;
  onOpenExtra: () => void;
  onOpenAllocation: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <div data-testid="bes-detail-action-grid" className="grid grid-cols-2 gap-2">
        <button type="button" data-testid={`bes-action-extra-${contractId}`} onClick={onOpenExtra} className="kr-btn-positive-soft kr-touch-btn min-w-0 whitespace-normal px-2 text-center text-xs leading-tight">
          {tr.bes.actionExtraBtn}
        </button>
        <button type="button" data-testid={`bes-action-allocation-${contractId}`} onClick={onOpenAllocation} className="kr-btn-secondary kr-touch-btn min-w-0 whitespace-normal px-2 text-center text-xs leading-tight">
          {tr.bes.actionAllocationBtn}
        </button>
        {onOpenStateUpdate ? (
          <button type="button" data-testid={`bes-action-state-update-${contractId}`} onClick={onOpenStateUpdate} className="kr-btn-secondary kr-touch-btn min-w-0 whitespace-normal px-2 text-center text-xs leading-tight">
            {tr.besExtra.actionStateUpdateBtn}
          </button>
        ) : null}
        <button type="button" data-testid={`bes-action-opening-${contractId}`} onClick={onOpenOpening} className="kr-btn-secondary kr-touch-btn min-w-0 whitespace-normal px-2 text-center text-xs leading-tight">
          {tr.bes.actionOpeningBtn}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <button type="button" data-testid={`bes-edit-${contractId}`} onClick={onEdit} className="kr-btn-secondary kr-touch-btn text-xs">
          {tr.bes.editContractBtn}
        </button>
        <InlineConfirmButton
          label={tr.bes.deleteContractBtn}
          confirmLabel="Emin misin? Sil"
          cancelLabel="Vazgeç"
          testId={`bes-delete-${contractId}`}
          confirmTestId={`bes-delete-confirm-${contractId}`}
          cancelTestId={`bes-delete-cancel-${contractId}`}
          onConfirm={() => {
            onDelete();
            if (!isVersionWriteBlocked()) onClose();
          }}
        />
      </div>
    </>
  );
}
