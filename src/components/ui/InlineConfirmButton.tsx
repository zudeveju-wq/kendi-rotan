"use client";

import React, { useState } from "react";

export interface InlineConfirmButtonProps {
  label: string;
  confirmLabel?: string;
  cancelLabel?: string;
  ariaLabel?: string;
  onConfirm: () => void;
  disabled?: boolean;
  testId?: string;
  confirmTestId?: string;
  cancelTestId?: string;
  className?: string;
}

/**
 * Yıkıcı işlemler için popup açmadan satır içi 2 adımlı onay düğmesi.
 */
export function InlineConfirmButton({
  label,
  confirmLabel = "Emin misin? Sil",
  cancelLabel = "Vazgeç",
  ariaLabel,
  onConfirm,
  disabled = false,
  testId,
  confirmTestId,
  cancelTestId,
  className = "kr-btn-danger-soft kr-touch-btn",
}: InlineConfirmButtonProps) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        disabled={disabled}
        data-testid={testId}
        aria-label={ariaLabel}
        onClick={() => setConfirming(true)}
        className={className}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5" role="group" aria-label={confirmLabel}>
      <button
        type="button"
        disabled={disabled}
        data-testid={confirmTestId}
        onClick={() => {
          setConfirming(false);
          onConfirm();
        }}
        className="kr-btn-danger-soft kr-touch-btn font-semibold"
      >
        {confirmLabel}
      </button>
      <button
        type="button"
        disabled={disabled}
        data-testid={cancelTestId}
        onClick={() => setConfirming(false)}
        className="kr-btn-secondary kr-touch-btn"
      >
        {cancelLabel}
      </button>
    </div>
  );
}
