import { buildServiceWorkerUrl, resolvePwaBuildId } from "./swLifecycle";
import { isVersionBusy } from "./versionBusyGuard";
import {
  BUILD_ID_PATTERN,
  LATEST_BUILD_STORAGE_KEY,
  SW_CONTROLLER_CHANGE_EVENT,
  VERSION_RELOAD_FLAG_KEY,
  beginInitialVersionCheckTracking,
  configureOwnBuildId,
  getVersionSignalSnapshot,
  markVersionChecking,
  markVersionStale,
  parseVersionResponseText,
  pickNewestBuildEvidence,
  readLatestBuildRecord,
  recordServerBuildEvidence,
  resolveVersionCurrent,
  writeLatestBuildRecord,
  type VersionStatus,
} from "./versionStaleSignal";

export const VERSION_CHECK_THROTTLE_MS = 60_000;
export const VERSION_POLL_INTERVAL_MS = 30 * 60 * 1000;
export const VERSION_FETCH_TIMEOUT_MS = 5_000;

interface VersionReloadFlag {
  from: string;
  to: string;
}

export interface VersionMonitorOptions {
  ownBuildId?: string;
  fetchFn?: typeof fetch;
  now?: () => number;
  localStorage?: Storage | null;
  sessionStorage?: Storage | null;
  reload?: () => void;
  registerSw?: (targetBuildId: string) => void;
  hasOpenUi?: () => boolean;
  isBackupInFlight?: () => boolean;
  getVisibilityState?: () => DocumentVisibilityState;
  throttleMs?: number;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

function getDefaultLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function getDefaultSessionStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function parseReloadFlag(raw: string | null): VersionReloadFlag | null {
  if (!raw || raw.length > 256) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (!Object.hasOwn(parsed, "from") || !Object.hasOwn(parsed, "to")) return null;
    if (
      typeof parsed.from !== "string" ||
      typeof parsed.to !== "string" ||
      !BUILD_ID_PATTERN.test(parsed.from) ||
      !BUILD_ID_PATTERN.test(parsed.to)
    ) {
      return null;
    }
    return { from: parsed.from, to: parsed.to };
  } catch {
    return null;
  }
}

function cleanupStaleReloadFlag(storage: Storage | null, ownBuildId: string): void {
  if (!storage) return;
  try {
    const flag = parseReloadFlag(storage.getItem(VERSION_RELOAD_FLAG_KEY));
    if (flag && flag.from !== ownBuildId) {
      storage.removeItem(VERSION_RELOAD_FLAG_KEY);
    }
  } catch {
    // Depolama kapaliysa sessizce devam et.
  }
}

/**
 * K2 = a otomatik yenileme + dongu korumasi (V10, V22).
 * sessionStorage okunamaz veya yazilamazsa otomatik yenileme hic yapilmaz, yalniz bant kalir.
 */
export function attemptVersionAutoReload(params: {
  ownBuildId: string;
  targetBuildId: string;
  sessionStorage: Storage | null;
  reload: () => void;
  hasOpenUi: boolean;
  isBackupInFlight: boolean;
}): boolean {
  if (params.hasOpenUi || params.isBackupInFlight) return false;
  if (!params.sessionStorage) return false;
  try {
    const existing = parseReloadFlag(params.sessionStorage.getItem(VERSION_RELOAD_FLAG_KEY));
    if (existing && existing.from === params.ownBuildId) {
      return false;
    }
    params.sessionStorage.setItem(
      VERSION_RELOAD_FLAG_KEY,
      JSON.stringify({ from: params.ownBuildId, to: params.targetBuildId }),
    );
  } catch {
    return false;
  }
  params.reload();
  return true;
}

function defaultRegisterSw(targetBuildId: string): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register(buildServiceWorkerUrl(targetBuildId), { updateViaCache: "none" })
    .catch(() => undefined);
}

export function createVersionMonitor(options: VersionMonitorOptions = {}) {
  const ownBuildId = options.ownBuildId ?? resolvePwaBuildId();
  const fetchFn = options.fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const now = options.now ?? (() => Date.now());
  const localStore = options.localStorage !== undefined ? options.localStorage : getDefaultLocalStorage();
  const sessionStore = options.sessionStorage !== undefined ? options.sessionStorage : getDefaultSessionStorage();
  const reload =
    options.reload ??
    (() => {
      if (typeof window !== "undefined") window.location.reload();
    });
  const registerSw = options.registerSw ?? defaultRegisterSw;
  const hasOpenUi = options.hasOpenUi ?? (() => false);
  const isBackupInFlight = options.isBackupInFlight ?? (() => false);
  const getVisibilityState =
    options.getVisibilityState ??
    (() => (typeof document === "undefined" ? "visible" : document.visibilityState));
  const throttleMs = options.throttleMs ?? VERSION_CHECK_THROTTLE_MS;
  const pollIntervalMs = options.pollIntervalMs ?? VERSION_POLL_INTERVAL_MS;
  const timeoutMs = options.timeoutMs ?? VERSION_FETCH_TIMEOUT_MS;

  configureOwnBuildId(ownBuildId);
  cleanupStaleReloadFlag(sessionStore, ownBuildId);

  let lastAttemptAt = 0;
  let lastRequestedAt = 0;
  let storageUrgentCheckUsed = false;
  let lastVisibility: DocumentVisibilityState = getVisibilityState();
  let swRequestedForBuild: string | null = null;

  const triggerSwForTarget = (targetBuildId: string) => {
    if (swRequestedForBuild === targetBuildId) return;
    swRequestedForBuild = targetBuildId;
    registerSw(targetBuildId);
  };

  const maybeAutoReload = (targetBuildId: string, allowAutoReload: boolean) => {
    if (!allowAutoReload) return false;
    return attemptVersionAutoReload({
      ownBuildId,
      targetBuildId,
      sessionStorage: sessionStore,
      reload,
      hasOpenUi: hasOpenUi(),
      isBackupInFlight: isBackupInFlight() || isVersionBusy(),
    });
  };

  const checkNow = async (params?: {
    bypassThrottle?: boolean;
    isInitial?: boolean;
    allowAutoReload?: boolean;
  }): Promise<VersionStatus> => {
    const bypass = params?.bypassThrottle === true;
    const isInitial = params?.isInitial === true;
    const currentNow = now();
    if (!bypass && lastAttemptAt > 0 && currentNow - lastAttemptAt < throttleMs) {
      return getVersionSignalSnapshot().status;
    }
    lastAttemptAt = currentNow;
    const requestedAt = currentNow > lastRequestedAt ? currentNow : lastRequestedAt + 1;
    lastRequestedAt = requestedAt;

    let serverBuildId: string | null = null;
    try {
      const signal =
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(timeoutMs)
          : undefined;
      const response = await fetchFn("/api/version", {
        cache: "no-store",
        ...(signal ? { signal } : {}),
      });
      if (response.ok) {
        const text = await response.text();
        serverBuildId = parseVersionResponseText(text);
      }
    } catch {
      serverBuildId = null;
    }

    if (!serverBuildId) {
      const snap = getVersionSignalSnapshot();
      if (isInitial) {
        const shared = readLatestBuildRecord(localStore);
        const fallbackTarget = shared?.buildId ?? (snap.status === "checking" ? snap.targetBuildId : null);
        if (fallbackTarget && fallbackTarget !== ownBuildId) {
          markVersionStale(fallbackTarget);
          triggerSwForTarget(fallbackTarget);
          maybeAutoReload(fallbackTarget, params?.allowAutoReload === true);
          return "stale";
        }
        resolveVersionCurrent();
        return getVersionSignalSnapshot().status;
      }
      return getVersionSignalSnapshot().status;
    }

    const serverEvidence = { buildId: serverBuildId, requestedAt };
    recordServerBuildEvidence(serverEvidence);
    writeLatestBuildRecord(serverEvidence, localStore);

    const shared = readLatestBuildRecord(localStore);
    const newest = pickNewestBuildEvidence(getVersionSignalSnapshot().lastServerEvidence, shared);
    if (newest && newest.buildId !== ownBuildId) {
      markVersionStale(newest.buildId);
      triggerSwForTarget(newest.buildId);
      const shouldReload =
        params?.allowAutoReload === true || getVisibilityState() === "hidden";
      maybeAutoReload(newest.buildId, shouldReload);
      return "stale";
    }

    cleanupStaleReloadFlag(sessionStore, ownBuildId);
    resolveVersionCurrent();
    return getVersionSignalSnapshot().status;
  };

  const startInitialCheck = (): Promise<VersionStatus> => {
    beginInitialVersionCheckTracking();
    const shared = readLatestBuildRecord(localStore);
    if (shared && shared.buildId !== ownBuildId) {
      markVersionChecking(shared.buildId);
    }
    return checkNow({ isInitial: true, bypassThrottle: true, allowAutoReload: false });
  };

  const handleVisibilityChange = async (
    nextState: DocumentVisibilityState = getVisibilityState(),
    prevOverride?: DocumentVisibilityState,
  ): Promise<VersionStatus> => {
    const prev = prevOverride ?? lastVisibility;
    lastVisibility = nextState;
    if (nextState !== "visible") return getVersionSignalSnapshot().status;
    const cameFromHidden = prev === "hidden";
    const snap = getVersionSignalSnapshot();
    if (snap.status === "stale" && snap.targetBuildId) {
      maybeAutoReload(snap.targetBuildId, cameFromHidden);
      return "stale";
    }
    return checkNow({ allowAutoReload: cameFromHidden });
  };

  const handleControllerChange = async (): Promise<VersionStatus> => {
    return checkNow({ bypassThrottle: true, allowAutoReload: true });
  };

  const handleStorageEvent = async (key: string | null): Promise<VersionStatus> => {
    if (key !== null && key !== LATEST_BUILD_STORAGE_KEY) {
      return getVersionSignalSnapshot().status;
    }
    const shared = readLatestBuildRecord(localStore);
    const newest = pickNewestBuildEvidence(getVersionSignalSnapshot().lastServerEvidence, shared);
    if (newest && newest.buildId !== ownBuildId) {
      markVersionStale(newest.buildId);
      triggerSwForTarget(newest.buildId);
      if (getVisibilityState() === "hidden") {
        maybeAutoReload(newest.buildId, true);
      } else if (!storageUrgentCheckUsed) {
        storageUrgentCheckUsed = true;
        return checkNow({ bypassThrottle: true, allowAutoReload: false });
      }
      return "stale";
    }
    return getVersionSignalSnapshot().status;
  };

  const attachListeners = (): (() => void) => {
    if (typeof window === "undefined") return () => undefined;
    void startInitialCheck();

    const onVisibility = () => {
      void handleVisibilityChange(getVisibilityState());
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void checkNow({ allowAutoReload: true });
    };
    const onOnline = () => {
      void checkNow({ allowAutoReload: false });
    };
    const onStorage = (event: StorageEvent) => {
      void handleStorageEvent(event.key);
    };
    const onController = () => {
      void handleControllerChange();
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", onOnline);
    window.addEventListener("storage", onStorage);
    window.addEventListener(SW_CONTROLLER_CHANGE_EVENT, onController);

    const intervalId = setInterval(() => {
      if (getVisibilityState() === "visible") {
        void checkNow({ allowAutoReload: false });
      }
    }, pollIntervalMs);

    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SW_CONTROLLER_CHANGE_EVENT, onController);
      clearInterval(intervalId);
    };
  };

  return {
    checkNow,
    startInitialCheck,
    handleVisibilityChange,
    handleControllerChange,
    handleStorageEvent,
    attachListeners,
  };
}
