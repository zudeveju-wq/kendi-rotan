export type TombstoneKind = "holding" | "trade" | "cashflow" | "quickEntry" | "snapshot" | "termDeposit" | "debt";

export interface TombstoneEntry {
  kind: TombstoneKind;
  id: string;
}

const VALID_PREFIXES = new Set<TombstoneKind>([
  "holding",
  "trade",
  "cashflow",
  "quickEntry",
  "snapshot",
  "termDeposit",
  "debt",
]);

export const MAX_TOMBSTONES = 200;
export const TOMBSTONE_RETENTION_DAYS = 90;
const TOMBSTONE_RETENTION_MS = TOMBSTONE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function tombstoneKey(kind: TombstoneKind, id: string): string {
  return `${kind}:${id.trim()}`;
}

function isValidTombstoneKey(key: string): boolean {
  const sep = key.indexOf(":");
  if (sep <= 0 || sep >= key.length - 1) return false;
  const prefix = key.slice(0, sep) as TombstoneKind;
  return VALID_PREFIXES.has(prefix);
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.length >= 10 && !Number.isNaN(Date.parse(value));
}

function trimTombstones(
  map: Record<string, string>,
  nowMs: number = Date.now(),
): Record<string, string> {
  const cutoffMs = nowMs - TOMBSTONE_RETENTION_MS;
  const freshEntries = Object.entries(map).filter(([, ts]) => {
    const parsed = Date.parse(ts);
    return !Number.isNaN(parsed) && parsed >= cutoffMs;
  });
  if (freshEntries.length <= MAX_TOMBSTONES) {
    return Object.fromEntries(freshEntries);
  }
  freshEntries.sort((a, b) => (a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0));
  return Object.fromEntries(freshEntries.slice(0, MAX_TOMBSTONES));
}

export function sanitizeDeletedRecords(
  raw: unknown,
  nowMs: number = Date.now(),
): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidTombstoneKey(key) && isValidIsoTimestamp(value)) {
      clean[key] = value;
    }
  }
  if (Object.keys(clean).length === 0) return undefined;
  const trimmed = trimTombstones(clean, nowMs);
  return Object.keys(trimmed).length > 0 ? trimmed : undefined;
}

export function markDeletedRecords(
  current: Record<string, string> | undefined,
  entries: readonly TombstoneEntry[],
  deletedAtIso: string = new Date().toISOString(),
  nowMs: number = Date.now(),
): Record<string, string> | undefined {
  const next: Record<string, string> = { ...(current ?? {}) };
  for (const entry of entries) {
    const id = entry.id.trim();
    if (!id) continue;
    next[tombstoneKey(entry.kind, id)] = deletedAtIso;
  }
  const trimmed = trimTombstones(next, nowMs);
  return Object.keys(trimmed).length > 0 ? trimmed : undefined;
}

export function unmarkDeletedRecords(
  current: Record<string, string> | undefined,
  entries: readonly TombstoneEntry[],
): Record<string, string> | undefined {
  if (!current) return undefined;
  const next: Record<string, string> = { ...current };
  for (const entry of entries) {
    const id = entry.id.trim();
    if (!id) continue;
    delete next[tombstoneKey(entry.kind, id)];
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export function mergeDeletedRecords(
  local?: Record<string, string>,
  remote?: Record<string, string>,
  nowMs: number = Date.now(),
): Record<string, string> | undefined {
  const cleanLocal = sanitizeDeletedRecords(local, nowMs) ?? {};
  const cleanRemote = sanitizeDeletedRecords(remote, nowMs) ?? {};
  const merged: Record<string, string> = { ...cleanRemote };
  for (const [key, ts] of Object.entries(cleanLocal)) {
    if (!merged[key] || ts > merged[key]) {
      merged[key] = ts;
    }
  }
  const trimmed = trimTombstones(merged, nowMs);
  return Object.keys(trimmed).length > 0 ? trimmed : undefined;
}

export function isDeletedRecord(
  deleted: Record<string, string> | undefined,
  kind: TombstoneKind,
  id: string,
): boolean {
  if (!deleted) return false;
  return Object.prototype.hasOwnProperty.call(deleted, tombstoneKey(kind, id));
}

export function holdingTombstoneEntries(
  holding: { id: string; trades?: ReadonlyArray<{ id: string }> } | null,
  quickEntry?: { id: string } | null,
): TombstoneEntry[] {
  return [
    ...(holding ? [{ kind: "holding" as const, id: holding.id }] : []),
    ...(holding?.trades ?? []).map((t): TombstoneEntry => ({ kind: "trade", id: t.id })),
    ...(quickEntry ? [{ kind: "quickEntry" as const, id: quickEntry.id }] : []),
  ];
}
