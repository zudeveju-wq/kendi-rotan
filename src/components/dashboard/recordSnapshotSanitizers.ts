import {
  createNetWorthSnapshot,
  mergeNetWorthSnapshot,
  type NetWorthSnapshot,
} from "@/core/finance";

export function normalizeVaultVersion(raw: unknown, fallback = 0): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) {
    return raw;
  }
  return fallback;
}

export function sanitizeSnapshots(raw: unknown): NetWorthSnapshot[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  let acc: NetWorthSnapshot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Partial<NetWorthSnapshot>;
    if (typeof rec.month !== "string" || typeof rec.netWorth !== "string") {
      continue;
    }
    try {
      const valid = createNetWorthSnapshot(rec.month, rec.netWorth, rec.currency ?? "TRY");
      acc = mergeNetWorthSnapshot(acc, valid).snapshots;
    } catch {
      // Gecersiz snapshot kaydi atlanir
    }
  }
  return acc;
}
