// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  DRIVE_PENDING_INTENT_STORAGE_KEY,
  savePendingDriveIntent,
} from "@/components/backup/backupUiHelpers";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeDrivePassphraseUnlock } from "@/components/backup/drivePassphraseUnlock";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  clearGoogleDriveToken,
  getCachedAccessToken,
  storeGoogleDriveToken,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveAuth";
import { OAUTH_STATE_STORAGE_KEY } from "@/lib/backup/googleDriveRedirect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeState(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "15151515-1515-4151-8151-151515151515",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    }],
  };
}

function installGisMock(
  onRequestCode: (cb: (res: { code?: string; scope?: string; error?: string }) => void, errCb?: (err: { type?: string }) => void) => void,
) {
  (globalThis as unknown as { google?: unknown }).google = {
    accounts: { oauth2: { initCodeClient: (cfg: { callback: (res: { code?: string; scope?: string; error?: string }) => void; error_callback?: (err: { type?: string }) => void }) => ({ requestCode: () => onRequestCode(cfg.callback, cfg.error_callback) }) } },
  };
}

function seedRedirectPkce(stateVal: string) {
  window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, JSON.stringify({ state: stateVal, codeVerifier: "a".repeat(48), redirectUri: `${window.location.origin}/ayarlar`, createdAt: Date.now() }));
}

function mountBackupHook(state: StoredAppState) {
  const ref: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
  function Harness() { ref.current = useDriveAndFileBackup(state, vi.fn(() => true)); return null; }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
  return { ref, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

describe("KR-DRIVE-DEVAM-01-EK5 · Madde 1-3 (token epoch, geç dönüş, parola niyeti)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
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

  it("Madde 1a: B'de eski token -> A hesap değişimi başlatır -> B Yedekle/Yenile/Kilit aç: eski tokenla 0 Drive isteği, bayrak açık", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(true);
    storeGoogleDriveToken("tok-old-account", 3600, Date.now());

    // A sekmesi hesap değişimi başlatır (epoch artar, switchInProgress = true)
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: true });

    let oldTokenUsed = 0;
    let driveApiCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get("Authorization") ?? "";
      if (authHeader.includes("tok-old-account")) oldTokenUsed += 1;
      if (url.includes("googleapis.com")) driveApiCalls += 1;
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-server-old", expiresIn: 3600 }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    // GIS popup kullanıcı tarafından kapatılır (etkileşimsiz önbellek kullanılmamalı)
    installGisMock((cb) => cb({ error: "access_denied" }));

    const h = mountBackupHook(localState);
    act(() => { h.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(h.ref.current?.errorMsg).not.toBeNull(); });
    expect(oldTokenUsed).toBe(0);
    expect(driveApiCalls).toBe(0);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);

    await act(async () => { await h.ref.current?.autoSync.refreshDriveSession(); });
    expect(oldTokenUsed).toBe(0);
    expect(driveApiCalls).toBe(0);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);

    const unlockRes = await executeDrivePassphraseUnlock({
      passphrase: "gizli-kasa-parola-123",
      isCancelled: () => false,
    });
    expect(unlockRes.ok).toBe(false);
    expect(oldTokenUsed).toBe(0);
    expect(driveApiCalls).toBe(0);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
    h.unmount();
  });

  it("Madde 1b: A değişimi bitirir -> B Yedekle: eski epoch'taki token hiç kullanılmaz", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    storeGoogleDriveToken("tok-old-epoch", 3600, Date.now());

    // A değişimi başlatıp bitirir (yeni epoch, bayrak false)
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: false });

    let oldTokenUsed = 0;
    let newTokenUsed = 0;
    let postCalls = 0;
    let uploadedBody = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get("Authorization") ?? "";
      if (authHeader.includes("tok-old-epoch")) oldTokenUsed += 1;
      if (authHeader.includes("tok-new-epoch")) newTokenUsed += 1;
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-new-epoch", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      if (url.includes("generateIds")) return new Response(JSON.stringify({ ids: ["file_ek5_1b_01"] }), { status: 200 });
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        postCalls += 1;
        const bodyStr = String(init.body ?? "");
        const parts = bodyStr.split("\r\n\r\n");
        uploadedBody = (parts[2] ?? "").split("\r\n--")[0] ?? "";
        return new Response(JSON.stringify({ id: "file_ek5_1b_01", modifiedTime: "2026-12-23T14:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("alt=media")) return new Response(uploadedBody, { status: 200 });
      return new Response("{}", { status: 200 });
    });

    const h = mountBackupHook(localState);
    act(() => { h.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => {
      expect(postCalls).toBe(1);
      expect(h.ref.current?.lastDriveBackupAt).not.toBeNull();
    });
    expect(oldTokenUsed).toBe(0);
    expect(newTokenUsed).toBeGreaterThanOrEqual(1);
    h.unmount();
  });

  it("Madde 1c: Sessiz yenileme uçuştayken epoch değişir -> dönen token saklanmaz", async () => {
    let resolveRefresh!: (r: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (String(input) === "/api/auth/drive/refresh") {
        return new Promise<Response>((r) => { resolveRefresh = r; });
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    });

    const pending = trySilentAccessToken();
    await vi.waitFor(() => { expect(resolveRefresh).toBeDefined(); });
    resetDriveAccountSessionMeta();
    resolveRefresh(new Response(JSON.stringify({ accessToken: "tok-stale-refresh", expiresIn: 3600 }), { status: 200 }));

    const result = await pending;
    expect(result).toBeNull();
    expect(getCachedAccessToken()).toBeNull();
  });

  it("Madde 2a: A popup yetkilendirme beklerken B değişim başlatır -> A dönüşü 0 POST, 0 exchange, bayrak açık", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    let finishPopup!: (res: { code?: string; scope?: string }) => void;
    installGisMock((cb) => { finishPopup = cb; });

    let exchangeCalls = 0;
    let postCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response("{}", { status: 401 });
      if (url === "/api/auth/drive/exchange") {
        exchangeCalls += 1;
        return new Response(JSON.stringify({ accessToken: "tok-late-a", expiresIn: 3600 }), { status: 200 });
      }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) postCalls += 1;
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    });

    const h = mountBackupHook(localState);
    act(() => { h.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(finishPopup).toBeDefined(); });

    // B sekmesi hesap değişimi başlatır
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: true });

    // A'nın popup'ı geç döner
    finishPopup({ code: "late-code-a", scope: "https://www.googleapis.com/auth/drive.appdata" });
    await vi.waitFor(() => { expect(h.ref.current?.busyAction).toBeNull(); });

    expect(exchangeCalls).toBe(0);
    expect(postCalls).toBe(0);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
    expect(getCachedAccessToken()).toBeNull();
    h.unmount();
  });

  it("Madde 2b: Redirect dönüşünde başka sekme değişim başlattıysa 0 exchange, 0 POST, bayrak açık, Türkçe ileti", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    savePendingDriveIntent("backup");
    seedRedirectPkce("st-ek5-2b");

    // B değişim başlatır
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: true });

    let exchangeCalls = 0;
    let postCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        exchangeCalls += 1;
        return new Response(JSON.stringify({ accessToken: "tok-late-redir", expiresIn: 3600 }), { status: 200 });
      }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) postCalls += 1;
      return new Response("{}", { status: 200 });
    });

    window.history.replaceState({}, "", "/ayarlar?code=c2b&state=st-ek5-2b");
    const h = mountBackupHook(localState);
    await vi.waitFor(() => { expect(h.ref.current?.errorMsg).not.toBeNull(); });

    expect(exchangeCalls).toBe(0);
    expect(postCalls).toBe(0);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
    h.unmount();
  });

  it("Madde 2c: İki sekme aynı bekleyen değişimi tamamlamaya çalışır -> yalnız ilki kabul edilir", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: true });

    // Sekme 1 ve Sekme 2 aynı bekleyen değişim için popup açar
    const callbacks: Array<(res: { code?: string; scope?: string }) => void> = [];
    installGisMock((cb) => { callbacks.push(cb); });

    let exchangeCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response("{}", { status: 401 });
      if (url === "/api/auth/drive/exchange") {
        exchangeCalls += 1;
        return new Response(JSON.stringify({ accessToken: `tok-sw-${exchangeCalls}`, expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      return new Response("{}", { status: 200 });
    });

    // Sekme 1 ve Sekme 2 aynı (epoch, switchInProgress=true) damgasıyla yenile/devam başlatır
    const h1 = mountBackupHook(localState);
    const h2 = mountBackupHook(localState);
    act(() => { h1.ref.current?.handleDriveRefreshSession(); });
    act(() => { h2.ref.current?.handleDriveRefreshSession(); });
    await vi.waitFor(() => { expect(callbacks.length).toBe(2); });

    // Sekme 1 tamamlar -> switchInProgress false olur
    callbacks[0]({ code: "code-tab-1", scope: "https://www.googleapis.com/auth/drive.appdata" });
    await vi.waitFor(() => { expect(readDriveSyncMeta().accountSwitchInProgress).toBe(false); });
    expect(exchangeCalls).toBe(1);

    // Sekme 2 sonradan döner -> başlangıç damgası (switchInProgress: true) artık tutmadığı için takas edilmez
    callbacks[1]({ code: "code-tab-2", scope: "https://www.googleapis.com/auth/drive.appdata" });
    await vi.waitFor(() => { expect(h2.ref.current?.busyAction).toBeNull(); });
    expect(exchangeCalls).toBe(1);

    h1.unmount();
    h2.unmount();
  });

  it("Madde 3a: Parola yazılıp redirect ile Yedekle -> depolamada parola yok, dönüşte 0 POST ve parola alanı açılır", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    const secretPass = "CokGizliParola99!";

    // Redirect'e zorla (popup engellendi -> otomatik redirect)
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/auth/drive/refresh") return new Response("{}", { status: 401 });
      return new Response("{}", { status: 200 });
    });
    installGisMock((_cb, errCb) => errCb?.({ type: "popup_failed_to_open" }));

    // 1) Kullanıcı parolayı yazar ve Yedekle -> redirect tetiklenir
    const h1 = mountBackupHook(localState);
    act(() => { h1.ref.current?.setDrivePassphrase(secretPass); });
    act(() => { h1.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => {
      expect(assignSpy).toHaveBeenCalledTimes(1);
    });
    // Depolamanın hiçbir yerinde parola düz metin bulunmamalı
    const pendingRaw = window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY) ?? "";
    expect(pendingRaw).not.toContain(secretPass);
    expect(JSON.stringify(window.localStorage)).not.toContain(secretPass);
    expect(pendingRaw).toContain("encryptionRequested");
    h1.unmount();

    // 2) Redirect dönüşü (yeni sayfa yüklemesi -> parola bellekte yok)
    seedRedirectPkce("st-ek5-3a");
    let postCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        return new Response(JSON.stringify({ accessToken: "tok-3a", expiresIn: 3600 }), { status: 200 });
      }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) postCalls += 1;
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    });
    window.history.replaceState({}, "", "/ayarlar?code=c3a&state=st-ek5-3a");

    const h2 = mountBackupHook(localState);
    await vi.waitFor(() => { expect(h2.ref.current?.errorMsg).not.toBeNull(); });
    expect(postCalls).toBe(0);
    expect(h2.ref.current?.passphraseOpen).toBe(true);
    h2.unmount();
  });

  it("Madde 3b: Parolasız redirect ile standart yedek -> 1 POST", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    savePendingDriveIntent("backup");
    seedRedirectPkce("st-ek5-3b");

    let postCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        return new Response(JSON.stringify({ accessToken: "tok-3b", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      if (url.includes("generateIds")) return new Response(JSON.stringify({ ids: ["file_ek5_3b_01"] }), { status: 200 });
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        postCalls += 1;
        return new Response(JSON.stringify({ id: "file_ek5_3b_01", modifiedTime: "2026-12-23T14:05:00.000Z" }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    window.history.replaceState({}, "", "/ayarlar?code=c3b&state=st-ek5-3b");
    const h = mountBackupHook(localState);
    await vi.waitFor(() => { expect(postCalls).toBe(1); });
    h.unmount();
  });
});
