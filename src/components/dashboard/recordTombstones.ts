export type TombstoneKind = "holding" | "trade" | "cashflow" | "quickEntry" | "snapshot";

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
]);

const MAX_TOMBSTONES = 500;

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

function trimTombstones(map: Record<string, string>): Record<string, string> {
  const entries = Object.entries(map);
  if (entries.length <= MAX_TOMBSTONES) return map;
  entries.sort((a, b) => (a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0));
  return Object.fromEntries(entries.slice(0, MAX_TOMBSTONES));
}

export function sanitizeDeletedRecords(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidTombstoneKey(key) && isValidIsoTimestamp(value)) {
      clean[key] = value;
    }
  }
  const keys = Object.keys(clean);
  if (keys.length === 0) return undefined;
  return trimTombstones(clean);
}

export function markDeletedRecords(
  current: Record<string, string> | undefined,
  entries: readonly TombstoneEntry[],
  deletedAtIso: string = new Date().toISOString(),
): Record<string, string> | undefined {
  const next: Record<string, string> = { ...(current ?? {}) };
  for (const entry of entries) {
    const id = entry.id.trim();
    if (!id) continue;
    next[tombstoneKey(entry.kind, id)] = deletedAtIso;
  }
  return Object.keys(next).length > 0 ? trimTombstones(next) : undefined;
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
): Record<string, string> | undefined {
  const cleanLocal = sanitizeDeletedRecords(local) ?? {};
  const cleanRemote = sanitizeDeletedRecords(remote) ?? {};
  const merged: Record<string, string> = { ...cleanRemote };
  for (const [key, ts] of Object.entries(cleanLocal)) {
    if (!merged[key] || ts > merged[key]) {
      merged[key] = ts;
    }
  }
  return Object.keys(merged).length > 0 ? trimTombstones(merged) : undefined;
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
