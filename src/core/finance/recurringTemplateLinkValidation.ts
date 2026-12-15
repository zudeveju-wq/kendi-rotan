import { isValidFirstOccurrenceCashflowId, isValidYearMonth } from "./recurringCashflowEngine";

export type RecurringTemplateLinkValidationResult =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Yerel yükleme ve yedekten dönüşte tekrarlayan şablonların `firstOccurrenceCashflowId`
 * bağlarını fail-closed doğrular.
 * - Alanın yokluğu (eski bağsız şablon) geçerlidir.
 * - Silinmiş ilk kaydın cashflows içinde bulunmaması tek başına bozukluk sayılmaz.
 * - Geçersiz biçim, aynı ilk kayda birden fazla şablon bağlanması veya mevcut kaydın
 *   ayının şablon startMonth değeriyle çelişmesi reddedilir.
 */
export function validateRecurringTemplateLinks(
  rawTemplates: unknown,
  rawCashflows: unknown,
): RecurringTemplateLinkValidationResult {
  if (rawTemplates === undefined) {
    return { ok: true };
  }
  if (!Array.isArray(rawTemplates)) {
    return { ok: false, reason: "Tekrarlayan şablon listesi geçersiz." };
  }

  const cashflowMonthById = new Map<string, string>();
  if (Array.isArray(rawCashflows)) {
    for (const entry of rawCashflows) {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const id = Object.hasOwn(entry, "id") ? (entry as { id?: unknown }).id : undefined;
        const flowDate = Object.hasOwn(entry, "flowDate")
          ? (entry as { flowDate?: unknown }).flowDate
          : undefined;
        if (typeof id === "string" && typeof flowDate === "string" && flowDate.length >= 7) {
          cashflowMonthById.set(id, flowDate.slice(0, 7));
        }
      }
    }
  }

  const seenFirstIds = new Set<string>();
  for (const item of rawTemplates) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    if (!Object.hasOwn(item, "firstOccurrenceCashflowId")) {
      continue;
    }
    const rawLink = (item as { firstOccurrenceCashflowId?: unknown }).firstOccurrenceCashflowId;
    if (rawLink === undefined) {
      continue;
    }
    if (!isValidFirstOccurrenceCashflowId(rawLink)) {
      return { ok: false, reason: "Tekrarlayan şablon ilk oluşum bağı geçersiz." };
    }
    if (seenFirstIds.has(rawLink)) {
      return {
        ok: false,
        reason: "Çelişkili tekrarlayan şablon bağı: aynı ilk kayıt birden fazla şablona bağlı.",
      };
    }
    seenFirstIds.add(rawLink);

    const linkedMonth = cashflowMonthById.get(rawLink);
    if (linkedMonth !== undefined) {
      const tplStart = Object.hasOwn(item, "startMonth")
        ? (item as { startMonth?: unknown }).startMonth
        : undefined;
      const startMonth = typeof tplStart === "string" ? tplStart.trim() : "";
      if (!isValidYearMonth(startMonth) || linkedMonth !== startMonth) {
        return {
          ok: false,
          reason: "Çelişkili tekrarlayan şablon bağı: ilk kayıt ayı şablon başlangıç ayıyla uyuşmuyor.",
        };
      }
    }
  }

  return { ok: true };
}
