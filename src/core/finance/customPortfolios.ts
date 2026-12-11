import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import type { GroupableHoldingLike } from "./portfolioGrouping";
import { resolvePortfolioType, type PortfolioType } from "./portfolioTypes";
export { DEFAULT_PORTFOLIO_TYPE, PORTFOLIO_TYPES, resolvePortfolioType, type PortfolioType } from "./portfolioTypes";

export const DEFAULT_PORTFOLIO_ID = "portfolio-default";
export const DEFAULT_PORTFOLIO_NAME = "Genel Portföy";
export const PORTFOLIO_FILTER_ALL = "ALL" as const;

export type PortfolioFilterId = typeof PORTFOLIO_FILTER_ALL | string;

export interface CustomPortfolio {
  id: string;
  name: string;
  portfolioType?: PortfolioType;
  createdAt?: string;
  updatedAt?: string;
}

export interface PortfolioTaggedHolding extends GroupableHoldingLike {
  portfolioId?: string;
}

export interface CustomPortfolioSummary {
  id: string;
  name: string;
  holdingCount: number;
  totalValueTry: string;
  totalCostTry: string;
  pnlTry: string;
  pnlPct: string;
  allocationPct: string;
}

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);
const MAX_PORTFOLIO_NAME_LENGTH = 60;

function safeDecimal(raw: DecimalInput): Decimal {
  try {
    const dec = new Decimal(raw);
    return dec.isFinite() ? dec : ZERO;
  } catch {
    return ZERO;
  }
}

export function createDefaultPortfolio(
  id: string = DEFAULT_PORTFOLIO_ID,
  name: string = DEFAULT_PORTFOLIO_NAME,
): CustomPortfolio {
  return { id, name };
}

export function normalizePortfolioName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) throw new Error("Portföy adı boş olamaz.");
  if (cleaned.length > MAX_PORTFOLIO_NAME_LENGTH) {
    throw new Error(`Portföy adı en fazla ${MAX_PORTFOLIO_NAME_LENGTH} karakter olabilir.`);
  }
  return cleaned;
}

function portfolioNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
}

/**
 * Ham portföy dizisini temizler ve en az bir geçerli portföy olmasını garanti eder.
 * Kullanıcı varsayılan portföyün adını değiştirmiş veya silmişse özel isimleri korur.
 */
export function sanitizeCustomPortfolios(raw: unknown): CustomPortfolio[] {
  if (!Array.isArray(raw)) {
    return [createDefaultPortfolio()];
  }

  const out: CustomPortfolio[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<CustomPortfolio>;
    const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
    const rawName = typeof candidate.name === "string" ? candidate.name.trim().replace(/\s+/g, " ") : "";
    if (!id || !rawName || seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({
      id,
      name: rawName.slice(0, MAX_PORTFOLIO_NAME_LENGTH),
      portfolioType: resolvePortfolioType(candidate.portfolioType),
      ...(typeof candidate.createdAt === "string" && candidate.createdAt.trim()
        ? { createdAt: candidate.createdAt.trim() }
        : {}),
      ...(typeof candidate.updatedAt === "string" && candidate.updatedAt.trim()
        ? { updatedAt: candidate.updatedAt.trim() }
        : {}),
    });
  }

  return out.length > 0 ? out : [createDefaultPortfolio()];
}

export function resolveFallbackPortfolioId(portfolios: readonly CustomPortfolio[] | undefined): string {
  const safe = sanitizeCustomPortfolios(portfolios);
  return safe[0]?.id ?? DEFAULT_PORTFOLIO_ID;
}

/**
 * Portföy ID'si boş, eski sabit kategoride veya geçersiz olan tüm varlık kayıtlarını
 * kayıpsız biçimde mevcut ilk portföye (varsayılan "Genel Portföy") eşler.
 */
export function migrateHoldingsToCustomPortfolios<T extends { portfolioId?: string }>(
  holdings: readonly T[],
  rawPortfolios: unknown,
): {
  portfolios: CustomPortfolio[];
  holdings: Array<T & { portfolioId: string }>;
} {
  const portfolios = sanitizeCustomPortfolios(rawPortfolios);
  const validIds = new Set(portfolios.map((item) => item.id));
  const fallbackId = resolveFallbackPortfolioId(portfolios);

  const migrated = holdings.map((holding) => {
    const rawId = typeof holding.portfolioId === "string" ? holding.portfolioId.trim() : "";
    const resolvedId = rawId && validIds.has(rawId) ? rawId : fallbackId;
    return {
      ...holding,
      portfolioId: resolvedId,
    };
  });

  return { portfolios, holdings: migrated };
}

export function createCustomPortfolio(
  portfolios: readonly CustomPortfolio[],
  name: string,
  id: string,
  createdAt?: string,
  updatedAt?: string,
  portfolioType?: PortfolioType,
): { portfolios: CustomPortfolio[]; created: CustomPortfolio } {
  const safe = sanitizeCustomPortfolios(portfolios);
  const cleanName = normalizePortfolioName(name);
  const cleanId = id.trim();
  if (!cleanId) throw new Error("Geçerli bir portföy kimliği gereklidir.");
  const key = portfolioNameKey(cleanName);
  if (safe.some((item) => portfolioNameKey(item.name) === key)) throw new Error("Bu adda bir portföy zaten var.");
  if (safe.some((item) => item.id === cleanId)) throw new Error("Bu kimlikte bir portföy zaten var.");
  const cleanUpdatedAt = typeof updatedAt === "string" && updatedAt.trim() ? updatedAt.trim() : undefined;
  const created: CustomPortfolio = {
    id: cleanId,
    name: cleanName,
    portfolioType: resolvePortfolioType(portfolioType),
    ...(createdAt ? { createdAt } : {}),
    ...(cleanUpdatedAt ? { updatedAt: cleanUpdatedAt } : {}),
  };
  return { portfolios: [...safe, created], created };
}

export function renameCustomPortfolio(
  portfolios: readonly CustomPortfolio[],
  portfolioId: string,
  nextName: string,
  updatedAt?: string,
): CustomPortfolio[] {
  const safe = sanitizeCustomPortfolios(portfolios);
  const index = safe.findIndex((item) => item.id === portfolioId);
  if (index < 0) {
    throw new Error("Yeniden adlandırılacak portföy bulunamadı.");
  }
  const cleanName = normalizePortfolioName(nextName);
  const key = portfolioNameKey(cleanName);
  if (safe.some((item, idx) => idx !== index && portfolioNameKey(item.name) === key)) {
    throw new Error("Bu adda başka bir portföy zaten var.");
  }
  const cleanUpdatedAt = typeof updatedAt === "string" && updatedAt.trim() ? updatedAt.trim() : undefined;
  const updated = safe.slice();
  updated[index] = {
    ...safe[index]!,
    name: cleanName,
    ...(cleanUpdatedAt ? { updatedAt: cleanUpdatedAt } : {}),
  };
  return updated;
}

export type DeletePortfolioMode = "move" | "delete_holdings";

export function deleteCustomPortfolio<T extends { portfolioId?: string }>(
  portfolios: readonly CustomPortfolio[],
  holdings: readonly T[],
  portfolioId: string,
  targetPortfolioId?: string,
  options?: { mode?: DeletePortfolioMode },
): {
  portfolios: CustomPortfolio[];
  holdings: Array<T & { portfolioId: string }>;
  removedHoldings: T[];
  movedCount: number;
  removedCount: number;
  targetPortfolioId: string;
} {
  const safe = sanitizeCustomPortfolios(portfolios);
  if (!safe.some((item) => item.id === portfolioId)) {
    throw new Error("Silinecek portföy bulunamadı.");
  }
  if (safe.length <= 1) {
    throw new Error("En az bir portföy bulunmalıdır.");
  }
  const mode: DeletePortfolioMode = options?.mode === "delete_holdings" ? "delete_holdings" : "move";
  const remaining = safe.filter((item) => item.id !== portfolioId);
  const resolvedTarget =
    targetPortfolioId && remaining.some((item) => item.id === targetPortfolioId)
      ? targetPortfolioId
      : remaining[0]!.id;

  const fallbackBeforeDelete = resolveFallbackPortfolioId(safe);
  const validBeforeDeleteIds = new Set(safe.map((item) => item.id));
  const validRemainingIds = new Set(remaining.map((item) => item.id));
  let movedCount = 0;
  const removedHoldings: T[] = [];
  const updatedHoldings: Array<T & { portfolioId: string }> = [];

  for (const holding of holdings) {
    const currentId = typeof holding.portfolioId === "string" ? holding.portfolioId.trim() : "";
    const effectiveId = currentId && validBeforeDeleteIds.has(currentId) ? currentId : fallbackBeforeDelete;
    if (effectiveId === portfolioId) {
      if (mode === "delete_holdings") {
        removedHoldings.push(holding);
        continue;
      }
      movedCount += 1;
      updatedHoldings.push({ ...holding, portfolioId: resolvedTarget });
      continue;
    }
    const safeId = currentId && validRemainingIds.has(currentId) ? currentId : resolvedTarget;
    updatedHoldings.push({ ...holding, portfolioId: safeId });
  }

  return {
    portfolios: remaining,
    holdings: updatedHoldings,
    removedHoldings,
    movedCount,
    removedCount: removedHoldings.length,
    targetPortfolioId: resolvedTarget,
  };
}

/**
 * Seçili portföyün içindeki tüm varlıkları (portföy sepetini koruyarak) temizler.
 * Tek portföy (ör. Genel Portföy) kaldığında da güvenle çalışır.
 */
export function clearPortfolioHoldings<T extends { portfolioId?: string }>(
  portfolios: readonly CustomPortfolio[],
  holdings: readonly T[],
  portfolioId: string,
): {
  holdings: T[];
  removedHoldings: T[];
  removedCount: number;
} {
  const safe = sanitizeCustomPortfolios(portfolios);
  if (!safe.some((item) => item.id === portfolioId)) {
    throw new Error("Boşaltılacak portföy bulunamadı.");
  }
  const fallbackId = resolveFallbackPortfolioId(safe);
  const validIds = new Set(safe.map((item) => item.id));
  const remaining: T[] = [];
  const removedHoldings: T[] = [];

  for (const holding of holdings) {
    const rawId = typeof holding.portfolioId === "string" ? holding.portfolioId.trim() : "";
    const effectiveId = rawId && validIds.has(rawId) ? rawId : fallbackId;
    if (effectiveId === portfolioId) {
      removedHoldings.push(holding);
    } else {
      remaining.push(holding);
    }
  }

  return {
    holdings: remaining,
    removedHoldings,
    removedCount: removedHoldings.length,
  };
}

export function moveHoldingToPortfolio<T extends { id: string; portfolioId?: string }>(
  holdings: readonly T[],
  portfolios: readonly CustomPortfolio[],
  holdingId: string,
  targetPortfolioId: string,
): Array<T & { portfolioId: string }> {
  const safePortfolios = sanitizeCustomPortfolios(portfolios);
  if (!safePortfolios.some((item) => item.id === targetPortfolioId)) {
    throw new Error("Hedef portföy bulunamadı.");
  }
  const fallbackId = resolveFallbackPortfolioId(safePortfolios);
  const validIds = new Set(safePortfolios.map((item) => item.id));
  let found = false;

  const nextHoldings = holdings.map((holding) => {
    if (holding.id === holdingId) {
      found = true;
      return { ...holding, portfolioId: targetPortfolioId };
    }
    const currentId = typeof holding.portfolioId === "string" ? holding.portfolioId.trim() : "";
    return {
      ...holding,
      portfolioId: currentId && validIds.has(currentId) ? currentId : fallbackId,
    };
  });

  if (!found) {
    throw new Error("Taşınacak varlık bulunamadı.");
  }

  return nextHoldings;
}

export function filterHoldingsByPortfolio<T extends { portfolioId?: string }>(
  holdings: readonly T[],
  portfolios: readonly CustomPortfolio[],
  portfolioFilter: PortfolioFilterId,
): T[] {
  if (portfolioFilter === PORTFOLIO_FILTER_ALL) {
    return [...holdings];
  }
  const safe = sanitizeCustomPortfolios(portfolios);
  const fallbackId = resolveFallbackPortfolioId(safe);
  const validIds = new Set(safe.map((item) => item.id));
  return holdings.filter((holding) => {
    const rawId = typeof holding.portfolioId === "string" ? holding.portfolioId.trim() : "";
    const resolvedId = rawId && validIds.has(rawId) ? rawId : fallbackId;
    return resolvedId === portfolioFilter;
  });
}

/**
 * Her kullanıcı tanımlı portföy için Decimal hassasiyetinde toplam değer, maliyet,
 * K/Z ve genel servet içindeki ağırlık (%) özetini üretir.
 */
export function summarizeCustomPortfolios<T extends PortfolioTaggedHolding>(
  holdings: readonly T[],
  rawPortfolios: readonly CustomPortfolio[],
): CustomPortfolioSummary[] {
  const portfolios = sanitizeCustomPortfolios(rawPortfolios);
  const fallbackId = resolveFallbackPortfolioId(portfolios);
  const validIds = new Set(portfolios.map((item) => item.id));

  const openHoldings = holdings.filter((h) => safeDecimal(h.quantity).gt(0));
  let grandTotalTry = ZERO;
  const buckets = new Map<string, T[]>();

  for (const portfolio of portfolios) {
    buckets.set(portfolio.id, []);
  }

  for (const holding of openHoldings) {
    const rawId = typeof holding.portfolioId === "string" ? holding.portfolioId.trim() : "";
    const resolvedId = rawId && validIds.has(rawId) ? rawId : fallbackId;
    grandTotalTry = grandTotalTry.plus(safeDecimal(holding.marketValueTry));
    buckets.get(resolvedId)?.push(holding);
  }

  return portfolios.map((portfolio) => {
    const list = buckets.get(portfolio.id) ?? [];
    let totalVal = ZERO;
    let totalCost = ZERO;
    for (const item of list) {
      totalVal = totalVal.plus(safeDecimal(item.marketValueTry));
      totalCost = totalCost.plus(safeDecimal(item.costTry));
    }
    const pnl = totalVal.minus(totalCost);
    const pnlPct = totalCost.gt(0) ? pnl.div(totalCost).mul(HUNDRED) : ZERO;
    const allocationPct = grandTotalTry.gt(0) ? totalVal.div(grandTotalTry).mul(HUNDRED) : ZERO;

    return {
      id: portfolio.id,
      name: portfolio.name,
      holdingCount: list.length,
      totalValueTry: totalVal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      totalCostTry: totalCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      pnlTry: pnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      pnlPct: pnlPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      allocationPct: allocationPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    };
  });
}
