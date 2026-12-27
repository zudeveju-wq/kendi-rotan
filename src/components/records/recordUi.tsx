"use client";

import React, { useEffect } from "react";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { undoAmount, type UndoEntry } from "@/components/dashboard/recordTypes";

export function RecordEditSheet({
  title,
  subtitle,
  testId,
  onClose,
  headerRightExtra,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  testId: string;
  onClose: () => void;
  headerRightExtra?: React.ReactNode;
  closeButtonVariant?: "text" | "icon";
  footer?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <BottomSheetShell
      open
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      dataTestId={testId}
      headerActions={headerRightExtra}
      footer={footer}
    >
      {children}
    </BottomSheetShell>
  );
}

export function RecordActions({
  editLabel,
  deleteLabel,
  editTestId,
  deleteTestId,
  onEdit,
  onDelete,
}: {
  editLabel: string;
  deleteLabel: string;
  editTestId: string;
  deleteTestId: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="kr-touch-btn rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800" data-testid={editTestId} aria-label={editLabel} onClick={onEdit}>
        Düzenle
      </button>
      <InlineConfirmButton
        label="Sil"
        confirmLabel="Evet, sil"
        cancelLabel="Vazgeç"
        ariaLabel={deleteLabel}
        testId={deleteTestId}
        confirmTestId={`${deleteTestId}-confirm`}
        cancelTestId={`${deleteTestId}-cancel`}
        className="kr-touch-btn rounded-md border border-slate-300 px-3 text-sm font-semibold text-rose-800"
        onConfirm={onDelete}
      />
    </div>
  );
}

export function PrivateNumberInput({
  label,
  value,
  masked,
  testId,
  onChange,
}: {
  label: string;
  value: string;
  masked: boolean;
  testId: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-xs text-slate-600">
      {label}
      <input
        className="input-field kr-tabular mt-1 w-full"
        inputMode="decimal"
        value={value}
        placeholder={masked ? "****" : undefined}
        aria-label={masked ? `${label} gizli` : label}
        data-testid={testId}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function pickDraft(draft: string, original: string, masked: boolean): string {
  if (draft.trim() === "" && masked) {
    return original;
  }
  return draft;
}

export function UndoDeleteBanner({
  undo,
  onUndo,
  onDismiss,
}: {
  undo: UndoEntry | null;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!undo) {
      return;
    }
    const timeoutMs = undo.kind === "portfolioAction" ? undo.expiresInMs : 7000;
    const timer = window.setTimeout(onDismiss, timeoutMs);
    return () => window.clearTimeout(timer);
  }, [onDismiss, undo]);

  if (!undo) {
    return null;
  }
  const money = undoAmount(undo);
  return (
    <div role="status" data-testid="undo-delete-banner" className="kr-undo-banner">
      <p className="text-sm font-medium text-slate-800">
        {undo.kind === "portfolioAction" ? (
          undo.actionType === "clear"
            ? `"${undo.portfolioName}" portföyü boşaltıldı (${undo.removedCount} varlık).`
            : `"${undo.portfolioName}" portföyü ve ${undo.removedCount} varlık silindi.`
        ) : (
          <>Kayıt silindi — <MaskedAmount amount={money.amount} currency={money.currency} className="kr-tabular" /></>
        )}
      </p>
      <button type="button" data-testid="undo-delete-button" className="kr-touch-btn rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900" onClick={onUndo}>
        Geri Al
      </button>
    </div>
  );
}
