// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { DRIVE_PENDING_INTENT_STORAGE_KEY } from "@/components/backup/backupUiHelpers";
import {
  clearDriveSyncTracking,
  readDriveAutoSyncEnabled,
  resetDriveAccountSessionMeta,
} from "@/components/backup/driveAutoSyncState";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { clearGoogleDriveToken, getCachedAccessToken } from "@/lib/backup/googleDriveAuth";
import { OAUTH_STATE_STORAGE_KEY } from "@/lib/backup/googleDriveRedirect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeState(symbols: Array<[string, string]>): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "17171717-1717-4171-8171-171717171717",
    holdings: symbols.map(([symbol, costTry]) => ({
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST" as const,
      quantity: "10", costTry, currency: "TRY" as const, marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    })),
  };
}

function installPopupBlockedGis() {
  (globalThis as unknown as { google?: unknown }).google = {
    accounts: {
      oauth2: {
        initCodeClient: (cfg: { error_callback?: (err: { type?: string }) => void }) => ({
          requestCode: () => cfg.error_callback?.({ type: "popup_failed_to_open" }),
        }),
      },
    },
  };
}

function seedRedirectPkce(stateVal: string) {
  window.sessionStorage.setItem(
    OAUTH_STATE_STORAGE_KEY,
    JSON.stringify({
      state: stateVal, codeVerifier: "b".repeat(48),
      redirectUri: `${window.location.origin}/ayarlar`, createdAt: Date.now(),
    }),
  );
}

function mountBackupWithAutoSync(initialState: StoredAppState, debounceMs = 40) {
  const ref: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
  const onRestore = vi.fn(() => true);
  let currentState = initialState;
  let mutationSeq = 0;

  function Harness({ state, seq }: { state: StoredAppState; seq: number }) {
    const autoSync = useDriveAutoSync({
      state, hydrated: true, userMutationSeq: seq, onRestoreState: onRestore, debounceMs, active: true,
    });
    ref.current = useDriveAndFileBackup(state, onRestore, autoSync);
    return null;
  }

  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const renderNow = () => {
    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(Harness, { state: currentState, seq: mutationSeq })));
    });
  };
  renderNow();
  return {
    ref,
    onRestore,
    updateState: (next: StoredAppState, bumpMutation = true) => {
      currentState = next;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (bumpMutation) mutationSeq += 1;
      renderNow();
    },
    unmount: () => { act(() => root.unmount()); host.remove(); },
  };
}

describe("KR-DRIVE-DEVAM-01-EK6 · Yönlendirmeli giriş düzeltmeleri", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/ayarlar");
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();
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

  it("Madde 1a: Kilidi aç -> redirect -> dönüş: oturum açık, 0 POST, 0 geri yükleme, depolamada parola yok", async () => {
    const localState = makeState([["THYAO", "3000"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    const secretPass = "KasaAcmaParolasi99!";
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    installPopupBlockedGis();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));

    const h1 = mountBackupWithAutoSync(localState);
    act(() => { h1.ref.current?.setDrivePassphrase(secretPass); });
    act(() => { h1.ref.current?.handleUnlockDrivePassphrase(); });
    await vi.waitFor(() => { expect(assignSpy).toHaveBeenCalledTimes(1); });

    const pendingRaw = window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY) ?? "";
    expect(pendingRaw).not.toBe("");
    expect(pendingRaw).not.toContain(secretPass);
    expect(JSON.stringify(window.localStorage)).not.toContain(secretPass);
    h1.unmount();

    // Redirect dönüşü
    seedRedirectPkce("st-ek6-1a");
    let postCalls = 0;
    let exchangeCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        exchangeCalls += 1;
        return new Response(JSON.stringify({ accessToken: "tok-ek6-1a", expiresIn: 3600 }), { status: 200 });
      }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) postCalls += 1;
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    });
    window.history.replaceState({}, "", "/ayarlar?code=c1a&state=st-ek6-1a");

    const h2 = mountBackupWithAutoSync(localState);
    await vi.waitFor(() => { expect(exchangeCalls).toBe(1); });
    expect(getCachedAccessToken()).toBe("tok-ek6-1a");
    expect(h2.ref.current?.errorMsg).toBeNull();
    expect(postCalls).toBe(0);
    expect(h2.onRestore).not.toHaveBeenCalled();
    h2.unmount();
  });

  it("Madde 1b: Sürüm önizleme -> redirect -> dönüş: oturum açık, 0 POST, 0 geri yükleme", async () => {
    const localState = makeState([["THYAO", "3000"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    installPopupBlockedGis();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));

    const h1 = mountBackupWithAutoSync(localState);
    act(() => { h1.ref.current?.handlePreviewDriveVersion("file_ek6_prev_01", { isHistoricalRollback: true }); });
    await vi.waitFor(() => { expect(assignSpy).toHaveBeenCalledTimes(1); });
    expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).not.toBeNull();
    h1.unmount();

    seedRedirectPkce("st-ek6-1b");
    let postCalls = 0;
    let exchangeCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        exchangeCalls += 1;
        return new Response(JSON.stringify({ accessToken: "tok-ek6-1b", expiresIn: 3600 }), { status: 200 });
      }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) postCalls += 1;
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    });
    window.history.replaceState({}, "", "/ayarlar?code=c1b&state=st-ek6-1b");

    const h2 = mountBackupWithAutoSync(localState);
    await vi.waitFor(() => { expect(exchangeCalls).toBe(1); });
    expect(getCachedAccessToken()).toBe("tok-ek6-1b");
    expect(h2.ref.current?.errorMsg).toBeNull();
    expect(postCalls).toBe(0);
    expect(h2.onRestore).not.toHaveBeenCalled();
    h2.unmount();
  });

  it("Madde 1c: Kilidi aç redirect dönüşünden önce epoch değişirse reddedilir (0 exchange, 0 POST)", async () => {
    const localState = makeState([["THYAO", "3000"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    installPopupBlockedGis();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));

    const h1 = mountBackupWithAutoSync(localState);
    act(() => { h1.ref.current?.setDrivePassphrase("KasaAcmaParolasi99!"); });
    act(() => { h1.ref.current?.handleUnlockDrivePassphrase(); });
    await vi.waitFor(() => { expect(assignSpy).toHaveBeenCalledTimes(1); });
    h1.unmount();

    // Dönüşten önce epoch değişir
    resetDriveAccountSessionMeta();
    seedRedirectPkce("st-ek6-1c");
    let exchangeCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/auth/drive/exchange") exchangeCalls += 1;
      return new Response("{}", { status: 200 });
    });
    window.history.replaceState({}, "", "/ayarlar?code=c1c&state=st-ek6-1c");

    const h2 = mountBackupWithAutoSync(localState);
    await vi.waitFor(() => { expect(h2.ref.current?.errorMsg).not.toBeNull(); });
    expect(exchangeCalls).toBe(0);
    expect(getCachedAccessToken()).toBeNull();
    h2.unmount();
  });

  it("Madde 2a: İlk bağlantı + parola + redirect -> dönüşte eşitleme açılmaz (0 POST); parola girilince şifreli yedek + şifreli oto-yedek", async () => {
    const state1 = makeState([["THYAO", "3000"]]);
    const state2 = makeState([["THYAO", "3000"], ["ASELS", "2500"]]);
    const state3 = makeState([["THYAO", "3000"], ["ASELS", "2500"], ["GARAN", "4000"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    const secretPass = "SifreliYedekParola42!";
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    installPopupBlockedGis();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));

    // 1) İlk bağlantı: parola yazıp Yedekle -> redirect
    const h1 = mountBackupWithAutoSync(state1);
    act(() => { h1.ref.current?.setDrivePassphrase(secretPass); });
    act(() => { h1.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(assignSpy).toHaveBeenCalledTimes(1); });
    h1.unmount();

    // 2) Redirect dönüşü (parola bellekte yok)
    seedRedirectPkce("st-ek6-2a");
    const uploadedFiles: Array<{ id: string; name: string; modifiedTime: string; body: string }> = [];
    let genIdx = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        return new Response(JSON.stringify({ accessToken: "tok-ek6-2a", expiresIn: 3600 }), { status: 200 });
      }
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-ek6-2a", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({
          files: uploadedFiles.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
        }), { status: 200 });
      }
      if (url.includes("generateIds")) {
        genIdx += 1;
        return new Response(JSON.stringify({ ids: [`file_ek6_2a_0${genIdx}`] }), { status: 200 });
      }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        const bodyStr = String(init.body ?? "");
        const parts = bodyStr.split("\r\n\r\n");
        const meta = JSON.parse(parts[1].split("\r\n--")[0]) as { id?: string; name?: string };
        const jsonBody = (parts[2] ?? "").split("\r\n--")[0] ?? "";
        const id = meta.id ?? `file_ek6_2a_up${uploadedFiles.length + 1}`;
        const modifiedTime = `2026-12-23T15:0${uploadedFiles.length}:00.000Z`;
        uploadedFiles.push({ id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`, modifiedTime, body: jsonBody });
        return new Response(JSON.stringify({ id, modifiedTime }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        const found = uploadedFiles.find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(found?.body ?? "", { status: found ? 200 : 404 });
      }
      return new Response("{}", { status: 200 });
    });
    window.history.replaceState({}, "", "/ayarlar?code=c2a&state=st-ek6-2a");

    const h2 = mountBackupWithAutoSync(state1, 30);
    await vi.waitFor(() => { expect(h2.ref.current?.errorMsg).not.toBeNull(); });
    expect(readDriveAutoSyncEnabled()).toBe(false);
    expect(uploadedFiles.length).toBe(0);

    // Kayıt ekle + debounce bekle -> eşitleme kapalı olduğu için 0 POST!
    h2.updateState(state2, true);
    await new Promise((r) => setTimeout(r, 120));
    expect(readDriveAutoSyncEnabled()).toBe(false);
    expect(uploadedFiles.length).toBe(0);

    // 3) Kullanıcı parolayı yeniden girip Yedekle -> 1 POST şifreli, eşitleme açılır
    act(() => { h2.ref.current?.setDrivePassphrase(secretPass); });
    act(() => { h2.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(uploadedFiles.length).toBe(1); }, { timeout: 5000 });
    expect(uploadedFiles[0].body).toContain("kendi-rotan/backup-e2ee/v1");
    expect(uploadedFiles[0].body).not.toContain("ASELS");
    expect(readDriveAutoSyncEnabled()).toBe(true);

    // 4) Sonraki kayıt değişikliğinin otomatik yedeği de şifreli (2. POST)
    h2.updateState(state3, true);
    await vi.waitFor(() => { expect(uploadedFiles.length).toBe(2); }, { timeout: 5000 });
    expect(uploadedFiles[1].body).toContain("kendi-rotan/backup-e2ee/v1");
    expect(uploadedFiles[1].body).not.toContain("GARAN");
    h2.unmount();
  }, 15000);

  it("Madde 2b: Parolasız redirect -> standart yedek 1 POST, eşitleme açık", async () => {
    const state1 = makeState([["THYAO", "3000"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    installPopupBlockedGis();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));

    const h1 = mountBackupWithAutoSync(state1);
    act(() => { h1.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(assignSpy).toHaveBeenCalledTimes(1); });
    h1.unmount();

    seedRedirectPkce("st-ek6-2b");
    let postCalls = 0;
    let uploadedBody = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        return new Response(JSON.stringify({ accessToken: "tok-ek6-2b", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      if (url.includes("generateIds")) return new Response(JSON.stringify({ ids: ["file_ek6_2b_01"] }), { status: 200 });
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        postCalls += 1;
        const parts = String(init.body ?? "").split("\r\n\r\n");
        uploadedBody = (parts[2] ?? "").split("\r\n--")[0] ?? "";
        return new Response(JSON.stringify({ id: "file_ek6_2b_01", modifiedTime: "2026-12-23T15:10:00.000Z" }), { status: 200 });
      }
      if (url.includes("alt=media")) return new Response(uploadedBody, { status: 200 });
      return new Response("{}", { status: 200 });
    });
    window.history.replaceState({}, "", "/ayarlar?code=c2b&state=st-ek6-2b");

    const h2 = mountBackupWithAutoSync(state1);
    await vi.waitFor(() => { expect(postCalls).toBe(1); });
    expect(readDriveAutoSyncEnabled()).toBe(true);
    expect(uploadedBody).toContain("THYAO");
    h2.unmount();
  });
});
