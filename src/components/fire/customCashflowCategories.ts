export type CustomCategoryFlow = "INCOME" | "EXPENSE";

export interface CustomCashflowCategory {
  id: string;
  name: string;
  flow: CustomCategoryFlow;
  color: string;
  createdAt: string;
}

export const MAX_CUSTOM_CASHFLOW_CATEGORIES = 40;
export const MAX_CUSTOM_CATEGORY_NAME_LEN = 32;

/**
 * Mevcut yerleşik kategori renkleriyle (negative, positive, accent-primary, accent-gold)
 * çakışmayan, açık ve koyu temada yüksek okunabilirlik sunan OKLCH paleti.
 */
export const CUSTOM_CATEGORY_OKLCH_PALETTE: ReadonlyArray<string> = [
  "oklch(0.60 0.16 292)",
  "oklch(0.58 0.14 198)",
  "oklch(0.60 0.17 338)",
  "oklch(0.58 0.14 148)",
  "oklch(0.60 0.15 236)",
  "oklch(0.60 0.15 58)",
  "oklch(0.57 0.16 312)",
  "oklch(0.56 0.13 176)",
  "oklch(0.60 0.16 18)",
  "oklch(0.57 0.13 122)",
  "oklch(0.58 0.15 268)",
  "oklch(0.60 0.14 82)",
];

const OKLCH_RE = /^oklch\(\s*\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?(?:\s*\/\s*[\d.%]+)?\s*\)$/i;

export function normalizeCategoryName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_CUSTOM_CATEGORY_NAME_LEN);
}

function categoryNameKey(flow: CustomCategoryFlow, name: string): string {
  return `${flow}:${normalizeCategoryName(name).toLocaleLowerCase("tr-TR")}`;
}

function slugifyCategoryName(name: string): string {
  const ascii = name
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 18);
  return ascii || "ozel";
}

/**
 * Mevcut özel kategorilerde henüz kullanılmamış ilk OKLCH rengini seçer.
 */
export function pickNextCustomCategoryColor(
  existing: ReadonlyArray<Pick<CustomCashflowCategory, "color">> = [],
): string {
  const used = new Set(existing.map((item) => item.color.trim().toLowerCase()));
  for (const color of CUSTOM_CATEGORY_OKLCH_PALETTE) {
    if (!used.has(color.toLowerCase())) {
      return color;
    }
  }
  return CUSTOM_CATEGORY_OKLCH_PALETTE[existing.length % CUSTOM_CATEGORY_OKLCH_PALETTE.length]!;
}

/**
 * Yeni bir özel gelir/gider kategorisi doğrular ve oluşturur.
 */
export function createCustomCashflowCategory(
  rawName: string,
  flow: CustomCategoryFlow,
  existing: ReadonlyArray<CustomCashflowCategory> = [],
  options?: { id?: string; createdAt?: string },
): CustomCashflowCategory {
  if (existing.length >= MAX_CUSTOM_CASHFLOW_CATEGORIES) {
    throw new Error(`En fazla ${MAX_CUSTOM_CASHFLOW_CATEGORIES} özel kategori ekleyebilirsiniz.`);
  }
  const name = normalizeCategoryName(rawName);
  if (!name) {
    throw new Error("Kategori adı boş olamaz.");
  }
  const key = categoryNameKey(flow, name);
  if (existing.some((item) => categoryNameKey(item.flow, item.name) === key)) {
    throw new Error(`"${name}" kategorisi zaten mevcut.`);
  }
  const slug = slugifyCategoryName(name);
  const id =
    options?.id?.trim() ||
    `cat_${slug}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000).toString(36)}`;
  const color = pickNextCustomCategoryColor(existing);
  const createdAt = options?.createdAt?.trim() || new Date().toISOString();
  return { id, name, flow, color, createdAt };
}

/**
 * Bozuk, boş, aşırı uzun veya aynı akış altında mükerrer özel kategorileri temizler.
 */
export function sanitizeCustomCashflowCategories(raw: unknown): CustomCashflowCategory[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: CustomCashflowCategory[] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  for (const item of raw) {
    if (out.length >= MAX_CUSTOM_CASHFLOW_CATEGORIES) break;
    if (!item || typeof item !== "object") continue;
    const rec = item as Partial<CustomCashflowCategory>;
    const id = typeof rec.id === "string" ? rec.id.trim().slice(0, 64) : "";
    const name = typeof rec.name === "string" ? normalizeCategoryName(rec.name) : "";
    const flow: CustomCategoryFlow | null =
      rec.flow === "INCOME" || rec.flow === "EXPENSE" ? rec.flow : null;
    if (!id || !name || !flow) continue;
    if (seenIds.has(id)) continue;
    const key = categoryNameKey(flow, name);
    if (seenKeys.has(key)) continue;

    const rawColor = typeof rec.color === "string" ? rec.color.trim() : "";
    const color = OKLCH_RE.test(rawColor) ? rawColor : pickNextCustomCategoryColor(out);
    const createdAt =
      typeof rec.createdAt === "string" && rec.createdAt.trim()
        ? rec.createdAt.trim()
        : "1970-01-01T00:00:00.000Z";

    seenIds.add(id);
    seenKeys.add(key);
    out.push({ id, name, flow, color, createdAt });
  }
  return out;
}

/**
 * Yerel ve uzak (Google Drive) özel kategorileri id bazında kayıpsız birleştirir.
 */
export function mergeCustomCashflowCategories(
  localItems: readonly CustomCashflowCategory[] = [],
  remoteItems: readonly CustomCashflowCategory[] = [],
): CustomCashflowCategory[] {
  const byId = new Map<string, CustomCashflowCategory>();
  for (const item of sanitizeCustomCashflowCategories(remoteItems)) {
    byId.set(item.id, item);
  }
  for (const item of sanitizeCustomCashflowCategories(localItems)) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
    } else if (item.createdAt >= existing.createdAt) {
      byId.set(item.id, { ...existing, name: item.name, color: existing.color || item.color });
    }
  }
  return sanitizeCustomCashflowCategories(Array.from(byId.values()));
}

/**
 * Kimlik veya isim eşleşmesiyle özel kategori kaydını bulur.
 */
export function findCustomCashflowCategory(
  category: string,
  customCategories?: ReadonlyArray<CustomCashflowCategory>,
): CustomCashflowCategory | null {
  if (!customCategories || customCategories.length === 0) return null;
  const trimmed = category.trim();
  if (!trimmed) return null;
  return (
    customCategories.find((item) => item.id === trimmed) ??
    customCategories.find(
      (item) => item.name.toLocaleLowerCase("tr-TR") === trimmed.toLocaleLowerCase("tr-TR"),
    ) ??
    null
  );
}
