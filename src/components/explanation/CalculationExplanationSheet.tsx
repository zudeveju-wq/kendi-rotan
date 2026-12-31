"use client";

import React from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import { PRIVACY_MASK } from "@/core/finance";
import { EXPLANATION_COPY } from "./explanationCopy";
import type { ExplanationPayload, ExplanationRow } from "./explanationTypes";

export interface CalculationExplanationSheetProps {
  open: boolean;
  onClose: () => void;
  payload: ExplanationPayload;
}

function renderRowValue(row: ExplanationRow, isPrivacyMode: boolean) {
  if (row.kind === "money") {
    return (
      <span className="kr-exp-sub">
        <MaskedAmount amount={row.amount} currency={row.currency} />
        {row.secondaryLabel && row.secondaryAmount !== undefined ? (
          <span className="kr-exp-sub-note">
            {row.secondaryLabel}:{" "}
            <MaskedAmount
              amount={row.secondaryAmount}
              currency={row.secondaryCurrency ?? row.currency}
            />
          </span>
        ) : null}
      </span>
    );
  }
  if (row.kind === "percent") {
    return (
      <MaskedMetric
        value={row.value}
        isPercentage
        maskWhenPrivate={row.maskWhenPrivate}
      />
    );
  }
  if (row.kind === "runway") {
    return (
      <span className="kr-exp-sub">
        <span data-privacy-masked={isPrivacyMode ? "true" : "false"}>
          {isPrivacyMode ? PRIVACY_MASK : row.runwayLabel}
        </span>
        {row.secondaryLabel && row.secondaryAmount !== undefined ? (
          <span className="kr-exp-sub-note">
            {row.secondaryLabel}:{" "}
            <MaskedAmount
              amount={row.secondaryAmount}
              currency={row.secondaryCurrency ?? "TRY"}
            />
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span data-privacy-masked={isPrivacyMode && row.maskedTextValue ? "true" : "false"}>
      {isPrivacyMode && row.maskedTextValue ? row.maskedTextValue : row.textValue}
    </span>
  );
}

/**
 * Beş özet/hesap kartı için ortak, salt okunur hesap açıklama paneli.
 * Sıra: anlam cümlesi → en çok 5 hesap satırı → kapsam/yuvarlama notları.
 */
export function CalculationExplanationSheet({
  open,
  onClose,
  payload,
}: CalculationExplanationSheetProps) {
  const { isPrivacyMode } = usePrivacy();

  return (
    <BottomSheetShell
      open={open}
      onClose={onClose}
      title={payload.title}
      dataTestId={`explanation-sheet-${payload.id}`}
    >
      <div className="kr-exp-body">
        <p className="kr-exp-meaning" data-testid="explanation-meaning">
          {payload.meaning}
        </p>

        <dl className="kr-exp-rows" data-testid="explanation-rows">
          {payload.rows.slice(0, 5).map((row, index) => {
            const isEmphasized = "emphasize" in row && row.emphasize;
            const operator = "operator" in row ? row.operator : undefined;
            return (
              <div
                key={`${row.label}-${index}`}
                className={isEmphasized ? "kr-exp-row kr-exp-row--strong" : "kr-exp-row"}
              >
                <dt className="kr-exp-dt">
                  {operator ? (
                    <span className="kr-exp-op" aria-hidden="true">
                      {operator}
                    </span>
                  ) : null}
                  <span>{row.label}</span>
                </dt>
                <dd className="kr-tabular kr-exp-dd">
                  {renderRowValue(row, isPrivacyMode)}
                </dd>
              </div>
            );
          })}
        </dl>

        {payload.scopeNotes.length > 0 ? (
          <ul className="kr-exp-notes" data-testid="explanation-scope-notes">
            {payload.scopeNotes.map((note, idx) => (
              <li key={idx}>• {note}</li>
            ))}
          </ul>
        ) : null}

        {isPrivacyMode && payload.id === "fireGoal" ? (
          <p className="kr-exp-sr-only">{EXPLANATION_COPY.fireGoal.privacyMaskedRunway}</p>
        ) : null}
      </div>
    </BottomSheetShell>
  );
}
