"use client";

import React, { useEffect, useState } from "react";
import { CalculationExplanationSheet } from "./CalculationExplanationSheet";
import type { ExplanationPayload } from "./explanationTypes";

export type InfoButtonTone = "hero" | "paper" | "subtle";

export interface CalculationInfoButtonProps {
  payload: ExplanationPayload | null;
  tone?: InfoButtonTone;
  testId?: string;
}

const TONE_CLASS: Record<InfoButtonTone, string> = {
  hero: "kr-info-badge--hero",
  paper: "kr-info-badge--paper",
  subtle: "kr-info-badge--subtle",
};

/**
 * 48x48 dokunma hedefli bilgi düğmesi; tıklanınca ortak hesap açıklama panelini açar.
 * Payload null ise (ör. karşılaştırmada yetersiz veri) hiç render edilmez ve açık panel kapanır.
 */
export function CalculationInfoButton({
  payload,
  tone = "subtle",
  testId,
}: CalculationInfoButtonProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!payload) {
      setOpen(false);
    }
  }, [payload]);

  if (!payload) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        data-testid={testId ?? `info-btn-${payload.id}`}
        aria-label={payload.buttonAriaLabel}
        onClick={() => setOpen(true)}
        className="kr-info-btn"
      >
        <span aria-hidden="true" className={`kr-info-badge ${TONE_CLASS[tone]}`}>
          i
        </span>
      </button>

      {open ? (
        <CalculationExplanationSheet
          open={open}
          onClose={() => setOpen(false)}
          payload={payload}
        />
      ) : null}
    </>
  );
}
