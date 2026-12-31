import type { CurrencyCode } from "@/core/finance";

export type ExplanationId =
  | "netWorth"
  | "savingsRate"
  | "fireGoal"
  | "benchmark"
  | "termDeposit";

export type ExplanationOperator = "+" | "−" | "=";

export type ExplanationRow =
  | {
      kind: "money";
      label: string;
      amount: string;
      currency: CurrencyCode;
      operator?: ExplanationOperator;
      emphasize?: boolean;
      secondaryLabel?: string;
      secondaryAmount?: string;
      secondaryCurrency?: CurrencyCode;
    }
  | {
      kind: "percent";
      label: string;
      value: string;
      maskWhenPrivate: boolean;
      operator?: ExplanationOperator;
      emphasize?: boolean;
    }
  | {
      kind: "runway";
      label: string;
      runwayLabel: string;
      secondaryLabel?: string;
      secondaryAmount?: string;
      secondaryCurrency?: CurrencyCode;
      emphasize?: boolean;
    }
  | {
      kind: "text";
      label: string;
      textValue: string;
      maskedTextValue?: string;
    };

export interface ExplanationPayload {
  id: ExplanationId;
  buttonAriaLabel: string;
  title: string;
  meaning: string;
  rows: ExplanationRow[];
  scopeNotes: string[];
}
