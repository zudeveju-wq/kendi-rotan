import { isValidYearMonth, type RecurringCashflowTemplate } from "@/core/finance";
import { formatYearMonthTr } from "@/components/fire/cashflowLabels";

/**
 * Verilen manuel nakit akışı kimliğine `firstOccurrenceCashflowId` ile bağlı şablonu bulur.
 * Şablon pasif (`isActive === false`) olsa bile bağ geçerlidir; prototip alanları yoksayılır.
 */
export function findLinkedRecurringTemplate(
  templates: ReadonlyArray<RecurringCashflowTemplate> | undefined,
  cashflowId: string,
): RecurringCashflowTemplate | null {
  if (!Array.isArray(templates) || !cashflowId) {
    return null;
  }
  for (const item of templates) {
    if (!item || typeof item !== "object") {
      continue;
    }
    if (!Object.hasOwn(item, "firstOccurrenceCashflowId")) {
      continue;
    }
    if (item.firstOccurrenceCashflowId === cashflowId) {
      return item;
    }
  }
  return null;
}

export const LINKED_CASHFLOW_DATE_ERROR_CODE = "LINKED_CASHFLOW_DATE_OUT_OF_START_MONTH" as const;

export class LinkedCashflowDateError extends Error {
  readonly code = LINKED_CASHFLOW_DATE_ERROR_CODE;

  constructor(message: string) {
    super(message);
    this.name = "LinkedCashflowDateError";
  }
}

export function isLinkedCashflowDateError(err: unknown): err is LinkedCashflowDateError {
  return (
    err instanceof LinkedCashflowDateError ||
    (err instanceof Error &&
      Object.hasOwn(err, "code") &&
      (err as { code?: unknown }).code === LINKED_CASHFLOW_DATE_ERROR_CODE)
  );
}

export function isFlowDateWithinStartMonth(flowDate: string, startMonth: string): boolean {
  if (!isValidYearMonth(startMonth)) {
    return false;
  }
  const normalized = flowDate.trim();
  return normalized.length >= 7 && normalized.slice(0, 7) === startMonth;
}

export function formatLinkedFirstOccurrenceDateError(startMonth: string): string {
  if (!isValidYearMonth(startMonth)) {
    return "Bu işlem aylık tekrarın ilk kaydı, ancak bağlı şablonun başlangıç ayı geçersiz olduğu için tarih güncellenemedi.";
  }
  return `Bu işlem aylık tekrarın ilk kaydı. Lütfen ${formatYearMonthTr(startMonth)} içinde bir tarih seçin.`;
}

/**
 * Yalnızca `firstOccurrenceCashflowId` ile bağlı ilk manuel kaydın şablon başlangıç ayı
 * dışına taşınmasını ortak güncelleme yolunda fail-closed engeller.
 * Bağlı şablonun `startMonth` değeri geçersizse de güncellemeyi reddeder.
 */
export function assertLinkedCashflowDateWithinStartMonth(
  templates: ReadonlyArray<RecurringCashflowTemplate> | undefined,
  cashflowId: string,
  nextFlowDate: string,
): void {
  const linked = findLinkedRecurringTemplate(templates, cashflowId);
  if (!linked) {
    return;
  }
  if (!isValidYearMonth(linked.startMonth) || !isFlowDateWithinStartMonth(nextFlowDate, linked.startMonth)) {
    throw new LinkedCashflowDateError(formatLinkedFirstOccurrenceDateError(linked.startMonth));
  }
}
