"use client";

import React, { useEffect } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { undoAmount, type UndoEntry } from "@/components/dashboard/recordTypes";

export function RecordEditSheet({
  title,
  testId,
  onClose,
  children,
}: {
  title: string;
  testId: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-3 sm:items-center" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className="kr-card max-h-[92dvh] w-full max-w-lg space-y-3 overflow-y-auto p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button type="button" className="kr-touch-btn rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800" onClick={onClose}>
            Vazgeç
          </button>
        </div>
        {children}
      </div>
    </div>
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
      <button type="button" className="kr-touch-btn rounded-md border border-slate-300 px-3 text-sm font-semibold text-rose-800" data-testid={deleteTestId} aria-label={deleteLabel} onClick={onDelete}>
        Sil
      </button>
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
    const timer = window.setTimeout(onDismiss, 7000);
    return () => window.clearTimeout(timer);
  }, [onDismiss, undo]);

  if (!undo) {
    return null;
  }
  const money = undoAmount(undo);
  return (
    <div role="status" data-testid="undo-delete-banner" className="kr-undo-banner">
      <p className="text-sm font-medium text-slate-800">
        Kayıt silindi — <MaskedAmount amount={money.amount} currency={money.currency} className="kr-tabular" />
      </p>
      <button type="button" data-testid="undo-delete-button" className="kr-touch-btn rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900" onClick={onUndo}>
        Geri Al
      </button>
    </div>
  );
}
