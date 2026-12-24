"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCloseOnExternalAdopt } from "@/components/dashboard/useCloseOnExternalAdopt";
import { useRegisterOpenUi } from "./openUiGuardSignal";

export interface BottomSheetShellProps {
  open?: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  panelClassName?: string;
  dialogId?: string;
  closeTestId?: string;
  ariaLabel?: string;
  dataTestId?: string;
  closeOnExternalAdopt?: boolean;
  children?: React.ReactNode;
}

export function BottomSheetShell({
  open = true,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  maxWidthClass,
  panelClassName,
  dialogId,
  closeTestId,
  ariaLabel,
  dataTestId,
  closeOnExternalAdopt = true,
  children,
}: BottomSheetShellProps) {
  useCloseOnExternalAdopt(onClose, open && closeOnExternalAdopt);
  useRegisterOpenUi(open);
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropPressedRef = useRef(false);
  const sawPointerRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("wheel", blockBackgroundScroll, { passive: false });
    document.addEventListener("touchmove", blockBackgroundScroll, { passive: false });
    const focusTimer = window.setTimeout(() => panelRef.current?.focus({ preventScroll: true }), 0);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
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
      if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  const sheetContent = (
    <div
      className="kr-sheet-backdrop fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="presentation"
      data-testid={dataTestId ? `${dataTestId}-backdrop` : undefined}
      onPointerDown={(event) => {
        sawPointerRef.current = true;
        backdropPressedRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const onBackdrop = event.target === event.currentTarget;
        if (onBackdrop && (!sawPointerRef.current || backdropPressedRef.current)) onCloseRef.current();
        sawPointerRef.current = false;
        backdropPressedRef.current = false;
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        id={dialogId}
        aria-label={ariaLabel ?? title}
        data-testid={dataTestId}
        className={`kr-sheet-panel flex w-full max-h-[88dvh] flex-col overflow-hidden rounded-t-2xl bg-[var(--bg-surface)] outline-none sm:max-w-lg sm:rounded-2xl ${maxWidthClass ?? ""} ${panelClassName ?? ""}`}
      >
        <div className="kr-sheet-handle" aria-hidden="true" />
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2">
          <div className="min-w-0">
            <h3 className="min-w-0 text-base font-semibold">{title}</h3>
            {subtitle ? (
              <p
                data-testid={dataTestId ? `${dataTestId}-subtitle` : undefined}
                className="text-xs text-slate-600"
              >
                {subtitle}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerActions}
            <button
              type="button"
              data-testid={closeTestId ?? (dataTestId ? `${dataTestId}-close` : undefined)}
              aria-label="Kapat"
              className="kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border text-lg font-semibold leading-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
              onClick={() => onCloseRef.current()}
            >
              ×
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
        {footer ? (
          <div className="kr-sheet-footer shrink-0 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );

  if (mounted && typeof document !== "undefined") {
    return createPortal(sheetContent, document.body);
  }
  return sheetContent;
}
