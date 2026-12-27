import type { CurrencyCode } from "@/core/finance";

export type BackupDiffEntityKind =
  | "cashflow"
  | "holding"
  | "holding_trade"
  | "corporate_action"
  | "debt"
  | "term_deposit"
  | "bes_contract"
  | "bes_pending"
  | "recurring_template"
  | "dividend"
  | "portfolio"
  | "custom_category"
  | "quick_entry"
  | "snapshot"
  | "setting"
  | "other";

export interface BackupDiffAmountValue {
  amount: string;
  currency: CurrencyCode;
}

export type BackupDiffFieldValue =
  | { type: "text"; text: string }
  | { type: "money"; amount: string; currency: CurrencyCode }
  | { type: "unitPrice"; amount: string; currency: CurrencyCode }
  | { type: "quantity"; amount: string };

/** Degisen tek alan: tutarlar metne gomulmez, gizlilik modunda gizlenebilir kalir. */
export interface BackupDiffFieldChange {
  label: string;
  previous: BackupDiffFieldValue;
  next: BackupDiffFieldValue;
}

export interface BackupDiffEntry {
  key: string;
  kind: BackupDiffEntityKind;
  kindLabel: string;
  name: string;
  date?: string | null;
  amount?: BackupDiffAmountValue | null;
  valueText?: string | null;
  previousAmount?: BackupDiffAmountValue | null;
  previousValueText?: string | null;
  fieldName?: string;
  quantity?: string;
  fieldChanges?: ReadonlyArray<BackupDiffFieldChange>;
}

export interface BackupDiffResult {
  added: BackupDiffEntry[];
  removed: BackupDiffEntry[];
  changed: BackupDiffEntry[];
  otherChanges: BackupDiffEntry[];
  unchangedCount: number;
  hasVisibleChanges: boolean;
}
