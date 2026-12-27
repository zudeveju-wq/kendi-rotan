import type { CurrencyCode } from "@/core/finance";
import { formatYearMonthTr } from "@/components/fire/cashflowLabels";
import { decimalsEqual, normalizeDecimalForDiff } from "./backupDiffFormatters";
import type { BackupDiffFieldChange, BackupDiffFieldValue } from "./backupDiffTypes";

export type FieldSpec<T> = readonly [label: string, read: (item: T) => BackupDiffFieldValue];

const EMPTY_TEXT = "Yok";

export function text(value: string | number | null | undefined): BackupDiffFieldValue {
  const raw = value === null || value === undefined ? "" : String(value).trim();
  return { type: "text", text: raw || EMPTY_TEXT };
}

export function yesNo(value: boolean | undefined): BackupDiffFieldValue {
  return text(value ? "Açık" : "Kapalı");
}

export function percent(value: unknown): BackupDiffFieldValue {
  const normalized = normalizeDecimalForDiff(value);
  return text(normalized ? `%${normalized}` : "");
}

export function money(value: unknown, currency: CurrencyCode = "TRY"): BackupDiffFieldValue {
  const normalized = normalizeDecimalForDiff(value);
  return normalized ? { type: "money", amount: normalized, currency } : text("");
}

export function unitPrice(value: unknown, currency: CurrencyCode): BackupDiffFieldValue {
  const normalized = normalizeDecimalForDiff(value);
  return normalized ? { type: "unitPrice", amount: normalized, currency } : text("");
}

export function quantity(value: unknown): BackupDiffFieldValue {
  const normalized = normalizeDecimalForDiff(value);
  return normalized ? { type: "quantity", amount: normalized } : text("");
}

const MAX_LISTED_MONTHS = 3;

function listMonths(values: ReadonlyArray<string>): string {
  const shown = values.slice(0, MAX_LISTED_MONTHS).map(formatYearMonthTr).join(", ");
  const rest = values.length - MAX_LISTED_MONTHS;
  return rest > 0 ? `${shown} ve ${rest} ay daha` : shown;
}

/** Yillar icinde uzayan ay listesinin tamami yerine yalniz eklenen ve cikan aylari yazar. */
export function describeMonthListChange(
  label: string,
  previous: ReadonlyArray<string>,
  next: ReadonlyArray<string>,
): BackupDiffFieldChange[] {
  const added = next.filter((month) => !previous.includes(month));
  const removed = previous.filter((month) => !next.includes(month));
  const details = [
    added.length > 0 ? `eklenen: ${listMonths(added)}` : "",
    removed.length > 0 ? `çıkan: ${listMonths(removed)}` : "",
  ].filter(Boolean);
  if (details.length === 0) return [];
  return [
    {
      label,
      previous: text(`${previous.length} ay`),
      next: text(`${next.length} ay (${details.join("; ")})`),
    },
  ];
}

/** Duz tarihi gun.ay.yil, zaman damgasini cihaz saatine gore saatiyle birlikte yazar. */
export function dateText(value: string | null | undefined): BackupDiffFieldValue {
  const raw = value?.trim() ?? "";
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (plain) return text(`${plain[3]}.${plain[2]}.${plain[1]}`);
  const parsed = new Date(raw);
  if (!raw || Number.isNaN(parsed.getTime())) return text(raw);
  const day = String(parsed.getDate()).padStart(2, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const hour = String(parsed.getHours()).padStart(2, "0");
  const minute = String(parsed.getMinutes()).padStart(2, "0");
  return text(`${day}.${month}.${parsed.getFullYear()} ${hour}:${minute}`);
}

function sameValue(a: BackupDiffFieldValue, b: BackupDiffFieldValue): boolean {
  if (a.type === "text" || b.type === "text") {
    return a.type === "text" && b.type === "text" && a.text === b.text;
  }
  const currencyA = "currency" in a ? a.currency : "";
  const currencyB = "currency" in b ? b.currency : "";
  return currencyA === currencyB && decimalsEqual(a.amount, b.amount);
}

export function compareFields<T>(prev: T, next: T, specs: ReadonlyArray<FieldSpec<T>>): BackupDiffFieldChange[] {
  const changes: BackupDiffFieldChange[] = [];
  for (const [label, read] of specs) {
    const previous = read(prev);
    const current = read(next);
    if (!sameValue(previous, current)) {
      changes.push({ label, previous, next: current });
    }
  }
  return changes;
}
