import { recordBlackBoxEvent } from "@/core/observability/blackBox";

export const CHUNK_RELOAD_FLAG_KEY = "kr_chunk_reload_once";
export const SW_UPDATE_RELOAD_FLAG_KEY = "kr_sw_update_reload_once";

export function resolvePwaBuildId(raw?: string): string {
  const source = raw ?? process.env.NEXT_PUBLIC_BUILD_ID ?? "";
  const cleaned = source.trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 12);
  return cleaned || "dev";
}

export function buildServiceWorkerUrl(buildId?: string): string {
  return `/sw.js?v=${encodeURIComponent(resolvePwaBuildId(buildId))}`;
}

export function isChunkLoadFailure(error: unknown): boolean {
  if (!error) return false;
  const candidate = error as { name?: unknown; message?: unknown };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const message =
    typeof error === "string"
      ? error
      : typeof candidate.message === "string"
        ? candidate.message
        : "";
  if (name === "ChunkLoadError") return true;
  return (
    /ChunkLoadError/i.test(message) ||
    /Loading chunk [\w-]+ failed/i.test(message) ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message)
  );
}

function getSafeSessionStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * ChunkLoadError veya dinamik import hatasinda sessionStorage bayragi ile
 * yalnizca bir kez otomatik sayfa yenileme yapar (sonsuz dongu engellenir).
 */
export function attemptOneTimeChunkReload(
  storage: Storage | null = getSafeSessionStorage(),
  reload: () => void = () => {
    if (typeof window !== "undefined") window.location.reload();
  },
  buildId: string = resolvePwaBuildId(),
): boolean {
  if (!storage) return false;
  try {
    if (storage.getItem(CHUNK_RELOAD_FLAG_KEY) === buildId) {
      return false;
    }
    storage.setItem(CHUNK_RELOAD_FLAG_KEY, buildId);
  } catch {
    return false;
  }
  reload();
  return true;
}

export function clearChunkReloadFlag(storage: Storage | null = getSafeSessionStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(CHUNK_RELOAD_FLAG_KEY);
  } catch {
    // Sessizce devam et.
  }
}

export function installChunkLoadRecovery(): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const onError = (event: Event) => {
    const errEvent = event as ErrorEvent;
    if (isChunkLoadFailure(errEvent.error ?? errEvent.message)) {
      recordBlackBoxEvent({ code: "KR-PWA-01", module: "pwa", severity: "warn" });
      attemptOneTimeChunkReload();
    }
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    if (isChunkLoadFailure(event.reason)) {
      recordBlackBoxEvent({ code: "KR-PWA-01", module: "pwa", severity: "warn" });
      attemptOneTimeChunkReload();
    }
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

export function attemptOneTimeSwUpdateReload(
  storage: Storage | null = getSafeSessionStorage(),
  reload: () => void = () => {
    if (typeof window !== "undefined") window.location.reload();
  },
  buildId: string = resolvePwaBuildId(),
): boolean {
  if (!storage) return false;
  try {
    if (storage.getItem(SW_UPDATE_RELOAD_FLAG_KEY) === buildId) {
      return false;
    }
    storage.setItem(SW_UPDATE_RELOAD_FLAG_KEY, buildId);
  } catch {
    return false;
  }
  reload();
  return true;
}

export function requestWaitingWorkerSkipWaiting(
  registration: Pick<ServiceWorkerRegistration, "waiting"> | null | undefined,
  hasExistingController: boolean,
): boolean {
  if (!hasExistingController || !registration?.waiting) {
    return false;
  }
  try {
    registration.waiting.postMessage({ type: "SKIP_WAITING" });
    return true;
  } catch {
    return false;
  }
}

export function registerAndMonitorServiceWorker(
  buildId?: string,
  options?: { onControllerChange?: () => void },
): () => void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return () => undefined;
  }
  let activeRegistration: ServiceWorkerRegistration | null = null;
  let disposed = false;
  let hadInitialController = Boolean(navigator.serviceWorker.controller);

  const attachUpdateListeners = (registration: ServiceWorkerRegistration) => {
    requestWaitingWorkerSkipWaiting(registration, hadInitialController);
    registration.addEventListener?.("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener?.("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          hadInitialController = true;
          requestWaitingWorkerSkipWaiting(registration, true);
        }
      });
    });
  };

  const onControllerChange = () => {
    if (disposed || !hadInitialController) return;
    if (options?.onControllerChange) {
      options.onControllerChange();
      return;
    }
    window.dispatchEvent(new Event("kr:sw-controllerchange"));
  };

  navigator.serviceWorker.addEventListener?.("controllerchange", onControllerChange);

  navigator.serviceWorker
    .register(buildServiceWorkerUrl(buildId), { updateViaCache: "none" })
    .then((registration) => {
      if (disposed) return;
      activeRegistration = registration;
      attachUpdateListeners(registration);
      registration.update().catch(() => undefined);
    })
    .catch(() => {
      recordBlackBoxEvent({ code: "KR-PWA-01", module: "pwa", severity: "warn" });
      // Offline / kisitli webview ortamlarda sessizce devam et
    });

  const onVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      activeRegistration?.update().catch(() => undefined);
    }
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      activeRegistration?.update().catch(() => undefined);
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  window.addEventListener("pageshow", onPageShow);
  return () => {
    disposed = true;
    navigator.serviceWorker.removeEventListener?.("controllerchange", onControllerChange);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    window.removeEventListener("pageshow", onPageShow);
  };
}
