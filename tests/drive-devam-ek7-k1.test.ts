// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { savePendingDriveIntent } from "@/components/backup/backupUiHelpers";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
} from "@/components/backup/driveAutoSyncState";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import * as redirectFp from "@/components/backup/redirectRestoreFingerprint";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  clearGoogleDriveToken,
  getCachedAccessToken,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveAuth";
import { OAUTH_STATE_STORAGE_KEY } from "@/lib/backup/googleDriveRedirect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeState(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "18181818-1818-4181-8181-181818181818",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    }],
  };
}

function seedRedirectPkce(stateVal: string) {
  window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, JSON.stringify({
    state: stateVal, codeVerifier: "c".repeat(48),
    redirectUri: `${window.location.origin}/ayarlar`, createdAt: Date.now(),
  }));
}

function mountBackup(state: StoredAppState, onRestore = vi.fn(() => true)) {
  const ref: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
  function Harness() {
    ref.current = useDriveAndFileBackup(state, onRestore);
    return null;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
  return { ref, onRestore, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

describe("KR-DRIVE-DEVAM-01-EK7 · K1 (Madde 1-2: uçuşta takas ve redirect geri yükleme)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/ayarlar");
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    delete (globalThis as unknown as { google?: unknown }).google;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/");
    document.body.innerHTML = "";
    delete (globalThis as unknown as { google?: unknown }).google;
  });

  it("Madde 1a: Redirect takası uçuşta -> B hesap değişimini bitirir -> token saklanmaz, çerez temizlenir, sonraki sessiz yenileme 0 eski istek", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    savePendingDriveIntent("backup");
    seedRedirectPkce("st-ek7-1a");

    let resolveExchange!: (r: Response) => void;
    let cookieOwner: "none" | "old-a" | "new-b" = "none";
    let disconnectCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        cookieOwner = "old-a";
        return new Promise<Response>((r) => { resolveExchange = r; });
      }
      if (url === "/api/auth/drive/disconnect") {
        disconnectCalls += 1;
        cookieOwner = "none";
        return Promise.resolve(new Response("{}", { status: 200 }));
      }
      if (url === "/api/auth/drive/refresh") {
        if (cookieOwner === "old-a") {
          return Promise.resolve(new Response(JSON.stringify({ accessToken: "tok-old-a-cookie", expiresIn: 3600 }), { status: 200 }));
        }
        return Promise.resolve(new Response("{}", { status: 401 }));
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    });

    window.history.replaceState({}, "", "/ayarlar?code=c7a&state=st-ek7-1a");
    const h = mountBackup(localState);
    await vi.waitFor(() => { expect(resolveExchange).toBeDefined(); });

    // B sekmesi hesap değişimini başlatıp bitirir (yeni epoch, switchInProgress: false)
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: false });

    // A'nın takası geç döner
    resolveExchange(new Response(JSON.stringify({ accessToken: "tok-old-a", expiresIn: 3600 }), { status: 200 }));
    await vi.waitFor(() => { expect(h.ref.current?.errorMsg).not.toBeNull(); });

    expect(getCachedAccessToken()).toBeNull();
    expect(disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(readDriveSyncMeta().sessionNeedsRefresh).toBe(true);
    // Sonraki sessiz yenileme eski hesabın çerezini/token'ını kullanamaz
    const silent = await trySilentAccessToken();
    expect(silent).toBeNull();
    h.unmount();
  });

  it("Madde 1b: Popup takası uçuşta -> B hesap değişimini bitirir -> token saklanmaz, çerez temizlenir, sessionNeedsRefresh true", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    (globalThis as unknown as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initCodeClient: (cfg: { callback: (r: { code: string; scope: string }) => void }) => ({
            requestCode: () => cfg.callback({ code: "pop-c1", scope: "https://www.googleapis.com/auth/drive.appdata" }),
          }),
        },
      },
    };

    let resolveExchange!: (r: Response) => void;
    let disconnectCalls = 0;
    let cookieOwner: "none" | "old-a" = "none";
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return Promise.resolve(
          cookieOwner === "old-a"
            ? new Response(JSON.stringify({ accessToken: "tok-old-pop-cookie", expiresIn: 3600 }), { status: 200 })
            : new Response("{}", { status: 401 }),
        );
      }
      if (url === "/api/auth/drive/exchange") {
        cookieOwner = "old-a";
        return new Promise<Response>((r) => { resolveExchange = r; });
      }
      if (url === "/api/auth/drive/disconnect") {
        disconnectCalls += 1;
        cookieOwner = "none";
        return Promise.resolve(new Response("{}", { status: 200 }));
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    });

    const h = mountBackup(localState);
    act(() => { h.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(resolveExchange).toBeDefined(); });

    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: false });
    resolveExchange(new Response(JSON.stringify({ accessToken: "tok-old-pop", expiresIn: 3600 }), { status: 200 }));

    await vi.waitFor(() => { expect(h.ref.current?.errorMsg).not.toBeNull(); });
    expect(getCachedAccessToken()).toBeNull();
    expect(disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(readDriveSyncMeta().sessionNeedsRefresh).toBe(true);
    expect(await trySilentAccessToken()).toBeNull();
    h.unmount();
  });

  it("Madde 2: Redirect geri yükleme dönüşünde parmak izi beklerken epoch değişir -> 0 indirme, 0 geri yükleme", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    savePendingDriveIntent("restore", Date.now(), { stateFingerprint: "fp-match-1" });
    seedRedirectPkce("st-ek7-2");

    let resolveFp!: (v: string) => void;
    vi.spyOn(redirectFp, "readCurrentPersistedSemanticFingerprint").mockImplementation(
      () => new Promise<string>((r) => { resolveFp = r; }),
    );

    let driveApiCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        return new Response(JSON.stringify({ accessToken: "tok-ek7-2", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("googleapis.com")) driveApiCalls += 1;
      return new Response("{}", { status: 200 });
    });

    window.history.replaceState({}, "", "/ayarlar?code=c72&state=st-ek7-2");
    const onRestore = vi.fn(() => true);
    const h = mountBackup(localState, onRestore);
    await vi.waitFor(() => { expect(resolveFp).toBeDefined(); });

    // Parmak izi beklerken başka sekme hesap değişimini bitirir
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: false });
    resolveFp("fp-match-1");

    await vi.waitFor(() => { expect(h.ref.current?.errorMsg).not.toBeNull(); });
    expect(driveApiCalls).toBe(0);
    expect(onRestore).not.toHaveBeenCalled();
    h.unmount();
  });
});
