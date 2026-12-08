"use client";

import React from "react";
import { tr } from "@/content/tr";

export interface DemoStartConfirmDialogProps {
  open: boolean;
  onConfirmCleanStart: () => void;
  onConfirmKeepDemo: () => void;
  onCancel: () => void;
}

/**
 * Kullanıcı örnek veri modundayken ilk gerçek kaydını eklemeye çalıştığında
 * örnekleri silerek temiz başlama veya yanına ekleme seçeneği sunan onay penceresi.
 */
export function DemoStartConfirmDialog({
  open,
  onConfirmCleanStart,
  onConfirmKeepDemo,
  onCancel,
}: DemoStartConfirmDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-start-confirm-title"
      data-testid="demo-start-confirm-dialog"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-4 sm:items-center"
    >
      <div className="kr-card w-full max-w-lg space-y-4 p-4 sm:p-6">
        <div className="space-y-1.5">
          <h2 id="demo-start-confirm-title" className="text-base font-bold text-slate-900">
            {tr.demoMode.confirmTitle}
          </h2>
          <p className="text-xs text-slate-600">{tr.demoMode.confirmDesc}</p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            data-testid="demo-confirm-clean-start"
            onClick={onConfirmCleanStart}
            className="kr-btn-primary kr-touch-btn flex w-full items-center justify-between gap-2 px-4 text-left text-sm font-semibold"
          >
            <span>{tr.demoMode.confirmCleanBtn}</span>
            <span className="rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold">
              {tr.demoMode.confirmCleanBadge}
            </span>
          </button>

          <button
            type="button"
            data-testid="demo-confirm-keep-demo"
            onClick={onConfirmKeepDemo}
            className="kr-btn-secondary kr-touch-btn w-full px-4 text-left text-sm font-semibold"
          >
            {tr.demoMode.confirmKeepBtn}
          </button>

          <button
            type="button"
            data-testid="demo-confirm-cancel"
            onClick={onCancel}
            className="kr-touch-target w-full rounded-md px-3 text-center text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            {tr.demoMode.confirmCancelBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
