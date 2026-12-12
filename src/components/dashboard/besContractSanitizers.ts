import {
  createBesContract,
  isValidIsoDate,
  isValidYearMonth,
  parseFiniteDecimal,
  type BesContract,
  type BesPendingContribution,
  type BesPendingStatus,
} from "@/core/finance";

function safeOptionalMoney(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const text = String(raw).trim();
  if (!text) return undefined;
  try {
    const dec = parseFiniteDecimal(text, "Opsiyonel BES tutarı");
    return dec.gt(0) ? dec.toFixed(2) : undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeBesContracts(raw: unknown): BesContract[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: BesContract[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Partial<BesContract>;
    try {
      const valid = createBesContract({
        id: String(rec.id ?? ""),
        provider: String(rec.provider ?? ""),
        label: String(rec.label ?? ""),
        startDate: String(rec.startDate ?? ""),
        funds: Array.isArray(rec.funds) ? rec.funds : [],
        stateContributionMode: rec.stateContributionMode,
        stateSymbol: rec.stateSymbol,
        recurringPlan: rec.recurringPlan ?? {
          enabled: false,
          paused: false,
          amountTry: "0",
          dayOfMonth: 1,
          paymentMethod: "BANK_ACCOUNT",
        },
        retirementEligible: rec.retirementEligible,
        participantPrincipalTry: safeOptionalMoney(rec.participantPrincipalTry),
        statePrincipalTry: safeOptionalMoney(rec.statePrincipalTry),
        pendingContributionTry: safeOptionalMoney(rec.pendingContributionTry),
        ...(typeof rec.portfolioId === "string" && rec.portfolioId.trim().length > 0
          ? { portfolioId: rec.portfolioId.trim() }
          : {}),
      });
      if (seen.has(valid.id)) {
        continue;
      }
      seen.add(valid.id);
      out.push(valid);
    } catch {
      // Bozuk BES sozlesme kaydi atlanir
    }
  }
  return out;
}

const VALID_STATUSES: ReadonlySet<string> = new Set<BesPendingStatus>([
  "PENDING",
  "SETTLED",
  "CANCELLED",
]);

export function sanitizeBesPendingContributions(raw: unknown): BesPendingContribution[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seenIds = new Set<string>();
  const out: BesPendingContribution[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Partial<BesPendingContribution>;
    try {
      const id = typeof rec.id === "string" ? rec.id.trim() : "";
      const contractId = typeof rec.contractId === "string" ? rec.contractId.trim() : "";
      const idempotencyKey = typeof rec.idempotencyKey === "string" ? rec.idempotencyKey.trim() : "";
      if (!id || !contractId || !idempotencyKey || seenIds.has(id)) {
        continue;
      }
      if (rec.kind !== "RECURRING" && rec.kind !== "EXTRA") {
        continue;
      }
      if (rec.paymentMethod !== "BANK_ACCOUNT" && rec.paymentMethod !== "CREDIT_CARD") {
        continue;
      }
      if (typeof rec.status !== "string" || !VALID_STATUSES.has(rec.status)) {
        continue;
      }
      if (!isValidIsoDate(String(rec.paymentDate ?? "")) || !isValidIsoDate(String(rec.expectedSettlementDate ?? ""))) {
        continue;
      }
      if (rec.monthKey !== undefined && !isValidYearMonth(String(rec.monthKey))) {
        continue;
      }
      const amount = parseFiniteDecimal(String(rec.amountTry ?? ""), "Bekleyen katkı tutarı");
      if (amount.lte(0)) {
        continue;
      }
      const settlementDays =
        typeof rec.settlementDays === "number" &&
        Number.isInteger(rec.settlementDays) &&
        rec.settlementDays >= 0 &&
        rec.settlementDays <= 90
          ? rec.settlementDays
          : rec.paymentMethod === "CREDIT_CARD"
            ? 35
            : 2;
      const settledDate =
        rec.settledDate && isValidIsoDate(String(rec.settledDate)) ? String(rec.settledDate) : null;
      seenIds.add(id);
      out.push({
        id,
        contractId,
        kind: rec.kind,
        ...(rec.monthKey ? { monthKey: rec.monthKey } : {}),
        idempotencyKey,
        amountTry: amount.toFixed(2),
        paymentDate: String(rec.paymentDate),
        expectedSettlementDate: String(rec.expectedSettlementDate),
        paymentMethod: rec.paymentMethod,
        settlementDays,
        status: rec.status as BesPendingStatus,
        settledDate,
        ...(typeof rec.note === "string" && rec.note.trim().length > 0 ? { note: rec.note.trim() } : {}),
      });
    } catch {
      // Bozuk bekleyen katki kaydi atlanir
    }
  }
  return out;
}
