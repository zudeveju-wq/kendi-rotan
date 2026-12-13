import { isValidIsoDate } from "./cashflowEngine";
import Decimal from "decimal.js";
import {
  CORPORATE_ACTION_MAX_PER_HOLDING,
  CORPORATE_ACTION_NOTE_MAX_LEN,
  type CorporateActionKind,
  type CorporateActionRecord,
} from "./corporateActionTypes";

const ZERO = new Decimal(0);
const VALID_KINDS = new Set<CorporateActionKind>(["bonus", "split", "rights"]);

function isDecMatching(raw: unknown, allowZero: boolean): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || (trimmed.includes(",") && trimmed.includes(".")) || /nan|infinity/i.test(trimmed)) {
    return false;
  }
  const normalized = trimmed.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return false;
  try {
    const dec = new Decimal(normalized);
    if (!dec.isFinite() || dec.isNaN()) return false;
    return allowZero ? dec.gte(ZERO) : dec.gt(ZERO);
  } catch {
    return false;
  }
}

export function cleanCorporateActionNote(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().slice(0, CORPORATE_ACTION_NOTE_MAX_LEN);
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Eski veya bozuk yedeklerdeki kurumsal işlem dizisini güvenle doğrular ve sınırlar. */
export function sanitizeCorporateActions(raw: unknown): CorporateActionRecord[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: CorporateActionRecord[] = [];
  for (const item of raw) {
    if (out.length >= CORPORATE_ACTION_MAX_PER_HOLDING) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    if (!Object.hasOwn(rec, "id") || typeof rec.id !== "string" || !rec.id.trim()) continue;
    if (!Object.hasOwn(rec, "kind") || !VALID_KINDS.has(rec.kind as CorporateActionKind)) continue;
    if (!Object.hasOwn(rec, "effectiveDate") || typeof rec.effectiveDate !== "string" || !isValidIsoDate(rec.effectiveDate)) continue;
    if (!isDecMatching(rec.ratioNumerator, false) || !isDecMatching(rec.ratioDenominator, false)) continue;
    if (!isDecMatching(rec.preQuantity, true) || !isDecMatching(rec.postQuantity, true)) continue;
    if (typeof rec.appliedAt !== "string" || !rec.appliedAt.trim()) continue;

    const action: CorporateActionRecord = {
      id: rec.id.trim().slice(0, 64),
      kind: rec.kind as CorporateActionKind,
      effectiveDate: rec.effectiveDate,
      ratioNumerator: rec.ratioNumerator.trim(),
      ratioDenominator: rec.ratioDenominator.trim(),
      preQuantity: rec.preQuantity.trim(),
      postQuantity: rec.postQuantity.trim(),
      appliedAt: rec.appliedAt.trim(),
    };
    if (Object.hasOwn(rec, "ratePct") && isDecMatching(rec.ratePct, false)) action.ratePct = rec.ratePct.trim();
    if (Object.hasOwn(rec, "subscriptionPrice") && isDecMatching(rec.subscriptionPrice, true)) action.subscriptionPrice = rec.subscriptionPrice.trim();
    if (Object.hasOwn(rec, "commission") && isDecMatching(rec.commission, true)) action.commission = rec.commission.trim();
    if (Object.hasOwn(rec, "usdTryRate") && isDecMatching(rec.usdTryRate, false)) action.usdTryRate = rec.usdTryRate.trim();
    const note = Object.hasOwn(rec, "note") ? cleanCorporateActionNote(rec.note) : undefined;
    if (note) action.note = note;
    out.push(action);
  }
  return out.length > 0 ? out : undefined;
}
