// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { clearGoogleDriveToken, storeGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { OAUTH_STATE_STORAGE_KEY } from "@/lib/backup/googleDriveRedirect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeState(symbols: Array<[string, string]>): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "19191919-1919-4191-8191-191919191919",
    holdings: symbols.map(([symbol, costTry]) => ({
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST" as const,
      quantity: "10", costTry, currency: "TRY" as const, marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    })),
  };
}

function installDriveServer() {
  const uploaded: Array<{ id: string; name: string; modifiedTime: string; body: string }> = [];
  let genIdx = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === "/api/auth/drive/exchange" || url === "/api/auth/drive/refresh") {
      return new Response(JSON.stringify({ accessToken: "tok-k2", expiresIn: 3600 }), { status: 200 });
    }
    if (url.includes("spaces=appDataFolder")) {
      return new Response(JSON.stringify({
        files: uploaded.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      }), { status: 200 });
    }
    if (url.includes("generateIds")) {
      genIdx += 1;
      return new Response(JSON.stringify({ ids: [`file_ek7_k2_0${genIdx}`] }), { status: 200 });
    }
    if (init?.method === "POST" && url.includes("uploadType=multipart")) {
      const parts = String(init.body ?? "").split("\r\n\r\n");
      const meta = JSON.parse(parts[1].split("\r\n--")[0]) as { id?: string; name?: string };
      const jsonBody = (parts[2] ?? "").split("\r\n--")[0] ?? "";
      const id = meta.id ?? `file_ek7_k2_up${uploaded.length + 1}`;
      const modifiedTime = `2026-12-23T16:0${uploaded.length}:00.000Z`;
      uploaded.push({ id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`, modifiedTime, body: jsonBody });
      return new Response(JSON.stringify({ id, modifiedTime }), { status: 200 });
    }
    if (url.includes("alt=media")) {
      const found = uploaded.find((f) => url.includes(encodeURIComponent(f.id)));
      return new Response(found?.body ?? "", { status: found ? 200 : 404 });
    }
    return new Response("{}", { status: 200 });
  });
  return { uploaded };
}

function mountHook(initialState: StoredAppState, debounceMs = 30) {
  const ref: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
  let cur = initialState;
  let seq = 0;
  function Harness({ state, s }: { state: StoredAppState; s: number }) {
    const autoSync = useDriveAutoSync({ state, hydrated: true, userMutationSeq: s, onRestoreState: vi.fn(() => true), debounceMs, active: true });
    ref.current = useDriveAndFileBackup(state, vi.fn(() => true), autoSync);
    return null;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const render = () => act(() => root.render(createElement(ActionToastProvider, null, createElement(Harness, { state: cur, s: seq }))));
  render();
  return {
    ref,
    updateState: (next: StoredAppState) => { cur = next; window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); seq += 1; render(); },
    unmount: () => { act(() => root.unmount()); host.remove(); },
  };
}

describe("KR-DRIVE-DEVAM-01-EK7 · K2 (Madde 3: kalıcı şifreleme isteği)", () => {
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

  it("Madde 3a: Eşitleme açık + parola + redirect + yeniden açılış + eşitleme anahtarı -> 0 düz metin POST", async () => {
    const s1 = makeState([["THYAO", "1000"]]);
    const s2 = makeState([["THYAO", "1000"], ["ASELS", "2500"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s1));
    writeDriveAutoSyncEnabled(true);
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    (globalThis as unknown as { google?: unknown }).google = {
      accounts: { oauth2: { initCodeClient: (cfg: { error_callback?: (e: { type?: string }) => void }) => ({ requestCode: () => cfg.error_callback?.({ type: "popup_failed_to_open" }) }) } },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));

    const h1 = mountHook(s1);
    act(() => { h1.ref.current?.setDrivePassphrase("KaliciSifre99!"); });
    act(() => { h1.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(assignSpy).toHaveBeenCalledTimes(1); });
    expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);
    expect(JSON.stringify(window.localStorage)).not.toContain("KaliciSifre99!");
    h1.unmount();

    // Redirect dönüşü (parola bellekte yok)
    window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, JSON.stringify({
      state: "st-k2-a", codeVerifier: "d".repeat(48), redirectUri: `${window.location.origin}/ayarlar`, createdAt: Date.now(),
    }));
    const server = installDriveServer();
    window.history.replaceState({}, "", "/ayarlar?code=ck2&state=st-k2-a");
    const h2 = mountHook(s1);
    await vi.waitFor(() => { expect(h2.ref.current?.errorMsg).not.toBeNull(); });

    // Kayıt ekle + eşitleme açık -> 0 düz metin POST
    h2.updateState(s2);
    await new Promise((r) => setTimeout(r, 100));
    expect(server.uploaded.length).toBe(0);
    // Sayfa yenilenmiş gibi yeniden aç + eşitlemeyi kapat/aç -> hâlâ 0 düz metin POST
    h2.unmount();
    const h3 = mountHook(s2);
    act(() => { h3.ref.current?.autoSync.toggleAutoSync(false); });
    act(() => { h3.ref.current?.autoSync.toggleAutoSync(true); });
    const pushRes = await runDriveAutoPush(s2, "tok-k2");
    expect(pushRes.pushed).toBe(false);
    expect(pushRes.pausedReason).toBe("e2ee_passphrase_required");
    expect(server.uploaded.length).toBe(0);
    h3.unmount();
  });

  it("Madde 3b: Popup iptal -> 0 düz metin POST; bilerek parolasız standart elle yedek tamamlanınca işaret kalkar ve oto standart çalışır", async () => {
    const s1 = makeState([["THYAO", "1000"]]);
    const s2 = makeState([["THYAO", "1000"], ["ASELS", "2500"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s1));
    writeDriveAutoSyncEnabled(true);
    (globalThis as unknown as { google?: unknown }).google = {
      accounts: { oauth2: { initCodeClient: (cfg: { callback: (r: { error?: string }) => void }) => ({ requestCode: () => cfg.callback({ error: "access_denied" }) }) } },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));

    const h = mountHook(s1);
    act(() => { h.ref.current?.setDrivePassphrase("IptalEdilenParola99!"); });
    act(() => { h.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(h.ref.current?.errorMsg).not.toBeNull(); });
    expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);

    // Kayıt ekle -> oto yedek düz metin gönderemez
    const server = installDriveServer();
    storeGoogleDriveToken("tok-k2", 3600, Date.now());
    const blocked = await runDriveAutoPush(s1, "tok-k2");
    expect(blocked.pushed).toBe(false);
    expect(server.uploaded.length).toBe(0);

    // Kullanıcı parola alanını boşaltıp bilerek standart elle yedek alır
    await new Promise((r) => setTimeout(r, 480));
    act(() => { h.ref.current?.setDrivePassphrase(""); });
    act(() => { h.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => { expect(server.uploaded.length).toBe(1); });
    expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(false);

    // Sonraki otomatik standart yedek çalışır
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s2));
    const autoStd = await runDriveAutoPush(s2, "tok-k2");
    expect(autoStd.pushed).toBe(true);
    expect(server.uploaded.length).toBe(2);
    h.unmount();
  });
});
