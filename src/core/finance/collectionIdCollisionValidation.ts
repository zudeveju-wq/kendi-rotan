import { validateRecurringTemplateLinks } from "./recurringTemplateLinkValidation";

export type CollectionIntegrityResult =
  | { ok: true }
  | { ok: false; reason: string };

const TRIMMED_ID_COLLECTIONS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "holdings", label: "Varlık" },
  { key: "recurringTemplates", label: "Şablon" },
  { key: "portfolios", label: "Portföy" },
  { key: "debts", label: "Borç" },
  { key: "termDeposits", label: "Vadeli mevduat" },
  { key: "besContracts", label: "BES sözleşme" },
  { key: "besPendingContributions", label: "BES bekleyen katkı" },
  { key: "customCashflowCategories", label: "Özel kategori" },
  { key: "dividends", label: "Temettü" },
];

function checkTrimmedIdCollision(
  items: unknown,
  label: string,
): CollectionIntegrityResult {
  if (!Array.isArray(items)) {
    return { ok: true };
  }
  const rawIdByNormalized = new Map<string, string>();
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    if (!Object.hasOwn(item, "id")) {
      continue;
    }
    const id = (item as { id?: unknown }).id;
    if (typeof id !== "string") {
      continue;
    }
    const normalizedId = id.trim();
    if (normalizedId.length === 0) {
      continue;
    }
    const prevRawId = rawIdByNormalized.get(normalizedId);
    if (prevRawId !== undefined && prevRawId !== id) {
      return { ok: false, reason: `${label} kimlikleri çakışıyor.` };
    }
    rawIdByNormalized.set(normalizedId, id);
  }
  return { ok: true };
}

/**
 * Kimliği kırpılarak (`.trim()`) normalize edilen tüm koleksiyonlarda, kırpılınca aynı
 * fakat ham hali farklı olan çakışan kimlikleri fail-closed reddeder.
 * Birebir aynı ham kimlikler ve çakışmasız tek boşluklu kimlikler reddedilmez.
 */
export function validateCollectionIdCollisions(
  candidate: unknown,
): CollectionIntegrityResult {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { ok: true };
  }
  const record = candidate as Record<string, unknown>;
  for (const { key, label } of TRIMMED_ID_COLLECTIONS) {
    if (!Object.hasOwn(record, key)) continue;
    const check = checkTrimmedIdCollision(record[key], label);
    if (!check.ok) {
      return check;
    }
  }
  if (Object.hasOwn(record, "holdings") && Array.isArray(record.holdings)) {
    for (const holding of record.holdings) {
      if (!holding || typeof holding !== "object" || Array.isArray(holding)) {
        continue;
      }
      if (!Object.hasOwn(holding, "corporateActions")) {
        continue;
      }
      const corpCheck = checkTrimmedIdCollision(
        (holding as { corporateActions?: unknown }).corporateActions,
        "Kurumsal işlem",
      );
      if (!corpCheck.ok) {
        return corpCheck;
      }
    }
  }
  return { ok: true };
}

/**
 * Tekrarlayan şablon/nakit bağlarını ve kimlik kırpma çakışmalarını tek çağrıda doğrular.
 */
export function validatePersistedCollectionIntegrity(
  candidate: unknown,
): CollectionIntegrityResult {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { ok: true };
  }
  const record = candidate as Record<string, unknown>;
  const linkCheck = validateRecurringTemplateLinks(
    Object.hasOwn(record, "recurringTemplates") ? record.recurringTemplates : undefined,
    Object.hasOwn(record, "cashflows") ? record.cashflows : undefined,
  );
  if (!linkCheck.ok) {
    return linkCheck;
  }
  return validateCollectionIdCollisions(record);
}
