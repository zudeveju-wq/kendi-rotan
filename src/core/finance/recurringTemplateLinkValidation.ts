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
  const cashflowMonthById = new Map<string, string>();
  const rawCashflowIdByNormalized = new Map<string, string>();
  if (Array.isArray(rawCashflows)) {
    for (const entry of rawCashflows) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return { ok: false, reason: "Gelir/gider kaydı yapısı geçersiz." };
      }
      const id = Object.hasOwn(entry, "id") ? (entry as { id?: unknown }).id : undefined;
      if (typeof id === "string") {
        const normalizedId = id.trim();
        if (normalizedId.startsWith("rec:")) {
          return {
            ok: false,
            reason: 'Manuel gelir/gider kaydı ayrılmış "rec:" kimlik önekini kullanamaz.',
          };
        }
        if (normalizedId.length > 0) {
          const prevRawId = rawCashflowIdByNormalized.get(normalizedId);
          if (prevRawId !== undefined && prevRawId !== id) {
            return {
              ok: false,
              reason: "Gelir/gider kimlikleri çakışıyor.",
            };
          }
          rawCashflowIdByNormalized.set(normalizedId, id);
        }
      }
      if (Object.hasOwn(entry, "isRecurring")) {
        const rawRecurring = (entry as { isRecurring?: unknown }).isRecurring;
        if (rawRecurring !== undefined && typeof rawRecurring !== "boolean") {
          return {
            ok: false,
            reason: "Gelir/gider kaydındaki isRecurring alanı yalnızca true veya false olabilir.",
          };
        }
      }
      const flowDate = Object.hasOwn(entry, "flowDate")
        ? (entry as { flowDate?: unknown }).flowDate
        : undefined;
      if (typeof id === "string" && typeof flowDate === "string") {
        const normalizedId = id.trim();
        const normalizedFlowDate = flowDate.trim();
        if (normalizedId.length > 0 && normalizedFlowDate.length >= 7) {
          cashflowMonthById.set(normalizedId, normalizedFlowDate.slice(0, 7));
        }
      }
    }
  }
  if (rawTemplates === undefined) {
    return { ok: true };
  }
  if (!Array.isArray(rawTemplates)) {
    return { ok: false, reason: "Tekrarlayan şablon listesi geçersiz." };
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
