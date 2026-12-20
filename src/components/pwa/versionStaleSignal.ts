import { resolvePwaBuildId } from "./swLifecycle";

export const LATEST_BUILD_STORAGE_KEY = "kr_latest_build_v1";
export const VERSION_RELOAD_FLAG_KEY = "kr_version_reload_v1";
export const SW_CONTROLLER_CHANGE_EVENT = "kr:sw-controllerchange";

export const VERSION_STALE_BLOCK_MESSAGE =
  "Yeni sürüm hazır; değişiklikleri kaydetmek için sayfayı yenileyin.";

export const VERSION_CHECKING_BLOCK_MESSAGE =
  "Sürüm denetleniyor, birkaç saniye sonra tekrar deneyin.";

export const BUILD_ID_PATTERN = /^[a-zA-Z0-9._-]{1,12}$/;

export type VersionStatus = "current" | "checking" | "stale";

export interface LatestBuildRecord {
  readonly buildId: string;
  readonly requestedAt: number;
}

export interface VersionSignalSnapshot {
  readonly status: VersionStatus;
  readonly ownBuildId: string;
  readonly targetBuildId: string | null;
  readonly lastServerEvidence: LatestBuildRecord | null;
  readonly initialCheckCompleted: boolean;
}

export interface VersionWriteGateResult {
  readonly blocked: boolean;
  readonly status: VersionStatus;
  readonly message: string | null;
  readonly targetBuildId: string | null;
}

type VersionSignalListener = (snapshot: VersionSignalSnapshot) => void;

const listeners = new Set<VersionSignalListener>();

let signalState: VersionSignalSnapshot = {
  status: "current",
  ownBuildId: resolvePwaBuildId(),
  targetBuildId: null,
  lastServerEvidence: null,
  initialCheckCompleted: false,
};

let initialCheckPromise: Promise<VersionStatus> | null = null;
let resolveInitialCheckFn: ((status: VersionStatus) => void) | null = null;

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function notifyListeners(): void {
  const snap = signalState;
  for (const listener of Array.from(listeners)) {
    listener(snap);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Sunucu /api/version JSON yanitini kati olarak ayristirir; aksi halde null doner (Poka-Yoke). */
export function parseVersionPayload(raw: unknown): string | null {
  if (!isPlainObject(raw)) return null;
  if (Object.hasOwn(raw, "__proto__") || Object.hasOwn(raw, "constructor") || Object.hasOwn(raw, "prototype")) {
    return null;
  }
  if (!Object.hasOwn(raw, "buildId")) return null;
  const candidate = raw.buildId;
  if (typeof candidate !== "string" || !BUILD_ID_PATTERN.test(candidate)) return null;
  return candidate;
}

/** Ham JSON metninde __proto__ gibi kirletici anahtar varsa dogrudan reddeder. */
export function parseVersionResponseText(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (/"__proto__"\s*:/.test(trimmed)) return null;
  try {
    return parseVersionPayload(JSON.parse(trimmed) as unknown);
  } catch {
    return null;
  }
}

/** Ortak surum kaydini (kr_latest_build_v1) kati ayristirir; bozuk kaydi yok sayar. */
export function parseLatestBuildRecord(raw: string | null): LatestBuildRecord | null {
  if (!raw || raw.length > 512) return null;
  if (/"__proto__"\s*:/.test(raw)) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainObject(parsed)) return null;
    if (!Object.hasOwn(parsed, "buildId") || !Object.hasOwn(parsed, "requestedAt")) return null;
    const { buildId, requestedAt } = parsed;
    if (typeof buildId !== "string" || !BUILD_ID_PATTERN.test(buildId)) return null;
    if (typeof requestedAt !== "number" || !Number.isFinite(requestedAt) || requestedAt <= 0) {
      return null;
    }
    return { buildId, requestedAt };
  } catch {
    return null;
  }
}

export function readLatestBuildRecord(storageOverride?: Storage | null): LatestBuildRecord | null {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage) return null;
  try {
    return parseLatestBuildRecord(storage.getItem(LATEST_BUILD_STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * Yalniz gecerli sunucu yanitindan sonra ve yalniz requestedAt mevcut kayittan buyukse yazar.
 * Gecikmis eski istek daha sonra baslamis istegin kaydini ezemez (V25).
 */
export function writeLatestBuildRecord(
  record: LatestBuildRecord,
  storageOverride?: Storage | null,
): boolean {
  if (!BUILD_ID_PATTERN.test(record.buildId)) return false;
  if (!Number.isFinite(record.requestedAt) || record.requestedAt <= 0) return false;
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage) return false;
  try {
    const existing = parseLatestBuildRecord(storage.getItem(LATEST_BUILD_STORAGE_KEY));
    if (existing && record.requestedAt <= existing.requestedAt) {
      return false;
    }
    storage.setItem(
      LATEST_BUILD_STORAGE_KEY,
      JSON.stringify({ buildId: record.buildId, requestedAt: record.requestedAt }),
    );
    return true;
  } catch {
    return false;
  }
}

export function pickNewestBuildEvidence(
  a: LatestBuildRecord | null,
  b: LatestBuildRecord | null,
): LatestBuildRecord | null {
  if (!a) return b;
  if (!b) return a;
  return b.requestedAt > a.requestedAt ? b : a;
}

export function getVersionSignalSnapshot(): VersionSignalSnapshot {
  return signalState;
}

export function subscribeVersionSignal(listener: VersionSignalListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function configureOwnBuildId(ownBuildId: string): void {
  if (signalState.ownBuildId === ownBuildId) return;
  signalState = { ...signalState, ownBuildId };
  notifyListeners();
}

export function recordServerBuildEvidence(record: LatestBuildRecord): void {
  const newest = pickNewestBuildEvidence(signalState.lastServerEvidence, record);
  if (newest === signalState.lastServerEvidence) return;
  signalState = { ...signalState, lastServerEvidence: newest };
  notifyListeners();
}

export function beginInitialVersionCheckTracking(): void {
  signalState = { ...signalState, initialCheckCompleted: false };
  if (initialCheckPromise) return;
  initialCheckPromise = new Promise<VersionStatus>((resolve) => {
    resolveInitialCheckFn = resolve;
  });
}

export function completeInitialVersionCheck(status: VersionStatus): void {
  signalState = { ...signalState, initialCheckCompleted: true };
  if (resolveInitialCheckFn) {
    const fn = resolveInitialCheckFn;
    resolveInitialCheckFn = null;
    fn(status);
  }
  notifyListeners();
}

/** OAuth donusu gibi bekleyen islemlerin ilk surum sonucunu beklemesini saglar (V19). */
export async function waitForInitialVersionCheck(timeoutMs = 5000): Promise<VersionStatus> {
  if (signalState.status === "stale") return "stale";
  if (signalState.initialCheckCompleted || !initialCheckPromise) {
    return signalState.status;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const status = await Promise.race<VersionStatus>([
      initialCheckPromise,
      new Promise<VersionStatus>((resolve) => {
        timer = setTimeout(() => resolve(signalState.status), timeoutMs);
      }),
    ]);
    return status;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function markVersionChecking(targetBuildId: string): void {
  if (signalState.status === "stale") return;
  signalState = {
    ...signalState,
    status: "checking",
    targetBuildId,
  };
  notifyListeners();
}

export function markVersionStale(targetBuildId: string): void {
  if (signalState.status === "stale" && signalState.targetBuildId === targetBuildId) return;
  signalState = {
    ...signalState,
    status: "stale",
    targetBuildId,
    initialCheckCompleted: true,
  };
  if (resolveInitialCheckFn) {
    const fn = resolveInitialCheckFn;
    resolveInitialCheckFn = null;
    fn("stale");
  }
  notifyListeners();
}

export function resolveVersionCurrent(): void {
  // Tek yonlu kural: stale olduktan sonra yenilemeye kadar stale kalir.
  if (signalState.status === "stale") return;
  const changed =
    signalState.status !== "current" ||
    signalState.targetBuildId !== null ||
    !signalState.initialCheckCompleted;
  signalState = {
    ...signalState,
    status: "current",
    targetBuildId: null,
    initialCheckCompleted: true,
  };
  if (resolveInitialCheckFn) {
    const fn = resolveInitialCheckFn;
    resolveInitialCheckFn = null;
    fn("current");
  }
  if (changed) notifyListeners();
}

/**
 * Her finansal yazma kapisinda canli sinyali ve ortak surum kaydini eszamanli okur (Davranis 4-5, V26).
 */
export function evaluateVersionWriteGate(options?: {
  storage?: Storage | null;
  ownBuildId?: string;
}): VersionWriteGateResult {
  const ownBuildId = options?.ownBuildId ?? signalState.ownBuildId;
  if (signalState.status === "stale") {
    return {
      blocked: true,
      status: "stale",
      message: VERSION_STALE_BLOCK_MESSAGE,
      targetBuildId: signalState.targetBuildId,
    };
  }

  const shared = readLatestBuildRecord(options?.storage);
  const newest = pickNewestBuildEvidence(signalState.lastServerEvidence, shared);

  if (newest && newest.buildId !== ownBuildId) {
    if (!signalState.initialCheckCompleted) {
      return {
        blocked: true,
        status: "checking",
        message: VERSION_CHECKING_BLOCK_MESSAGE,
        targetBuildId: newest.buildId,
      };
    }
    markVersionStale(newest.buildId);
    return {
      blocked: true,
      status: "stale",
      message: VERSION_STALE_BLOCK_MESSAGE,
      targetBuildId: newest.buildId,
    };
  }

  if (signalState.status === "checking") {
    return {
      blocked: true,
      status: "checking",
      message: VERSION_CHECKING_BLOCK_MESSAGE,
      targetBuildId: signalState.targetBuildId,
    };
  }

  return { blocked: false, status: "current", message: null, targetBuildId: null };
}

export function isVersionWriteBlocked(storageOverride?: Storage | null): boolean {
  return evaluateVersionWriteGate({ storage: storageOverride }).blocked;
}

export function getVersionWriteBlockMessage(storageOverride?: Storage | null): string | null {
  return evaluateVersionWriteGate({ storage: storageOverride }).message;
}

/** Yalnizca birim testlerde temiz baslangic icin kullanilir. */
export function resetVersionSignalForTests(
  ownBuildId = "dev",
  options?: { initialCheckCompleted?: boolean },
): void {
  initialCheckPromise = null;
  resolveInitialCheckFn = null;
  signalState = {
    status: "current",
    ownBuildId,
    targetBuildId: null,
    lastServerEvidence: null,
    initialCheckCompleted: options?.initialCheckCompleted ?? true,
  };
  notifyListeners();
}
