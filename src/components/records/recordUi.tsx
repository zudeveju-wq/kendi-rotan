"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { undoAmount, type UndoEntry } from "@/components/dashboard/recordTypes";

export function RecordEditSheet({
  title,
  testId,
  onClose,
  headerRightExtra,
  closeButtonVariant = "text",
  children,
}: {
  title: string;
  testId: string;
  onClose: () => void;
  headerRightExtra?: React.ReactNode;
  closeButtonVariant?: "text" | "icon";
  children?: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const backdropPressedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.documentElement;
    const main = document.querySelector("main");
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    const previousRootOverflow = root.style.overflow;
    const previousRootOverscroll = root.style.overscrollBehavior;
    const previousMainOverflow = main instanceof HTMLElement ? main.style.overflow : "";
    const previousMainOverscroll = main instanceof HTMLElement ? main.style.overscrollBehavior : "";
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "contain";
    root.style.overflow = "hidden";
    root.style.overscrollBehavior = "contain";
    if (main instanceof HTMLElement) {
      main.style.overflow = "hidden";
      main.style.overscrollBehavior = "contain";
    }

    const blockBackgroundScroll = (event: Event) => {
      const raw = event.target;
      const el = raw instanceof Element ? raw : raw instanceof Node ? raw.parentElement : null;
      if (el?.closest("[role='dialog']")) return;
      event.preventDefault();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("wheel", blockBackgroundScroll, { passive: false });
    document.addEventListener("touchmove", blockBackgroundScroll, { passive: false });

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("wheel", blockBackgroundScroll);
      document.removeEventListener("touchmove", blockBackgroundScroll);
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
      root.style.overflow = previousRootOverflow;
      root.style.overscrollBehavior = previousRootOverscroll;
      if (main instanceof HTMLElement) {
        main.style.overflow = previousMainOverflow;
        main.style.overscrollBehavior = previousMainOverscroll;
      }
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (!mounted) {
      return;
    }
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [mounted]);

  const sheetContent = (
    <div
      className="kr-sheet-backdrop"
      role="presentation"
      onPointerDown={(event) => {
        backdropPressedRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropPressedRef.current && event.target === event.currentTarget) {
          onCloseRef.current();
        }
        backdropPressedRef.current = false;
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className="kr-sheet-panel space-y-3"
      >
        <div className="kr-sheet-handle" aria-hidden="true" />
        <div className="flex items-center justify-between gap-2 border-b pb-2.5">
          <h3 className="min-w-0 truncate text-base font-semibold text-slate-900">{title}</h3>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerRightExtra}
            <button
              ref={closeButtonRef}
              type="button"
              data-testid={`${testId}-close`}
              aria-label={closeButtonVariant === "icon" ? "Kapat" : undefined}
              className={
                closeButtonVariant === "icon"
                  ? "kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-slate-300 text-lg font-semibold leading-none text-slate-800 hover:bg-slate-100"
                  : "kr-touch-btn rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
              }
              onClick={() => onCloseRef.current()}
            >
              {closeButtonVariant === "icon" ? "×" : "Vazgeç"}
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );

  if (mounted && typeof document !== "undefined") {
    return createPortal(sheetContent, document.body);
  }
  return sheetContent;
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
