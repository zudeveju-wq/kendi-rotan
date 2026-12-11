// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import {
  DRIVE_LAST_BACKUP_STORAGE_KEY,
  DRIVE_PENDING_INTENT_STORAGE_KEY,
  savePendingDriveIntent,
} from "@/components/backup/backupUiHelpers";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { buildDashboardInsights } from "@/components/dashboard/dashboardInsights";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { SESSION_VAULT_KEY_STORAGE } from "@/components/privacy/vaultRecoveryHelpers";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  DRIVE_APPDATA_SCOPE,
  clearGoogleDriveToken,
  getCachedAccessToken,
  requestAccessTokenWithPopup,
} from "@/lib/backup/googleDriveAuth";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, "..");
const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const ORIGINAL_UA = navigator.userAgent;
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mount(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => { root.render(element); });
  return host;
}

const waitMs = (ms = 25) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

function makeUserState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    isDemoData: false,
    holdings: [
      {
        ...base.holdings[0]!,
        id: "user-h-1", symbol: "THYAO.IS", marketValueTry: "450000", costTry: "300000",
        trades: [{
          id: "tr-1", side: "buy", quantity: "100", unitPrice: "300", feeAmount: "0",
          currency: "TRY", tradeDate: "2026-02-01", fxAtTradeDate: "36.00",
          costTry: "30000", costUsdHistorical: "833.33",
        }],
      },
    ],
    ...overrides,
  };
}

function mountBackupCard(state: StoredAppState, onRestoreState = vi.fn()) {
  const host = mount(
    createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, { state, onRestoreState })),
  );
  return { host, onRestoreState };
}

function mountToolsTab(state: StoredAppState, legacyVaultOpenSignal = 0) {
  return mount(createElement(PrivacyProvider, { defaultPrivate: false }, createElement(ActionToastProvider, null,
    createElement(ToolsTab, {
      state, insights: buildDashboardInsights("420000"), besSettings: state.besSettings!,
      isAndroidApp: false, legacyVaultOpenSignal, onUpdateBesSettings: vi.fn(),
      onResetToDemo: vi.fn(), onClearAll: vi.fn(), onRestoreState: vi.fn(), onVaultVersionChange: vi.fn(),
    }))));
}

function installFakeGis(code = "gis-code-abc") {
  (globalThis as unknown as { google?: unknown }).google = {
    accounts: { oauth2: { initCodeClient: (cfg: { callback: (res: { code: string; scope: string }) => void }) => ({
      requestCode: () => cfg.callback({ code, scope: DRIVE_APPDATA_SCOPE }),
    }) } },
  };
}

async function selectBackupFile(host: HTMLDivElement, file: File) {
  const input = host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await waitMs();
}

beforeEach(() => {
  clearGoogleDriveToken();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ayarlar");
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
  delete (globalThis as unknown as { google?: unknown }).google;
  Object.defineProperty(window.navigator, "userAgent", { value: ORIGINAL_UA, configurable: true });
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => { entry.root.unmount(); });
    entry.host.remove();
  }
  clearGoogleDriveToken();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
  Object.defineProperty(window.navigator, "userAgent", { value: ORIGINAL_UA, configurable: true });
});

describe("Google Drive ve Dosya Yedekleme Arayüzü + Eski Kasa Geçiş Köprüsü", () => {
  it("Google Drive'a yedekler ve Drive'dan geri yüklemede önizleme/onay olmadan onRestoreState çağırmaz", async () => {
    installFakeGis("drive-token-1");
    const remoteEnvelope = await createBackupEnvelope(makeUserState({ usdTryRate: "39.50" }), {
      now: new Date("2026-12-08T10:30:00.000Z"),
    });
    const remoteJson = serializeBackupEnvelope(remoteEnvelope);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange" || url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "drive-token-1", expiresIn: 3600, hasRefreshCookie: true }), { status: 200 });
      }
      if (url.includes("/upload/drive/v3/files") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "drive_file_001", modifiedTime: "2026-12-08T11:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        const hasBackup = window.localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY) !== null;
        return new Response(JSON.stringify({ files: hasBackup ? [{ id: "drive_file_001", modifiedTime: "2026-12-08T11:00:00.000Z" }] : [] }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        return new Response(remoteJson, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const { host, onRestoreState } = mountBackupCard(makeUserState());
    expect(host.querySelector('[data-testid="drive-last-backup-status"]')?.textContent).toContain(
      "Henüz Google Drive yedeği alınmadı",
    );

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="drive-backup-btn"]')!.click();
    });
    await waitMs();
    expect(fetchSpy).toHaveBeenCalled();
    expect(host.querySelector('[data-testid="drive-last-backup-status"]')?.textContent).toContain("Son yedek:");
    expect(host.querySelector('[data-testid="action-toast-message"]')?.textContent).toContain("Google Drive");

    await waitMs(480);
    const restoreBtn = host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!;
    await act(async () => { restoreBtn.click(); });
    await waitMs();

    expect(host.querySelector('[data-testid="backup-restore-preview"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="restore-preview-assets"]')?.textContent).toBe("1");
    expect(host.querySelector('[data-testid="restore-preview-trades"]')?.textContent).toBe("1");
    expect(onRestoreState).not.toHaveBeenCalled();

    // Vazgeç -> mevcut veri korunur
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-cancel-btn"]')!.click();
    });
    expect(host.querySelector('[data-testid="backup-restore-preview"]')).toBeNull();
    expect(onRestoreState).not.toHaveBeenCalled();

    // Onayla ve Geri Yükle
    await waitMs(480);
    await act(async () => { restoreBtn.click(); });
    await waitMs();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
    });
    await waitMs();

    expect(onRestoreState).toHaveBeenCalledTimes(1);
    expect(onRestoreState.mock.calls[0]?.[0]).toMatchObject({ usdTryRate: "39.50" });
    expect(host.querySelector('[data-testid="action-toast-message"]')?.textContent).toContain(
      "Drive yedeği geri yüklendi (1 varlık, 1 işlem).",
    );
  });

  it("dosya yedeği indirir, geçerli dosyayı onaylı geri yükler ve bozuk SHA-256 dosyasında veriyi korur", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:yedek-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const { host, onRestoreState } = mountBackupCard(makeUserState());

    await act(async () => { host.querySelector<HTMLButtonElement>('[data-testid="file-backup-export-btn"]')!.click(); });
    await waitMs();
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="action-toast-message"]')?.textContent).toContain("Yedek dosyası indirildi");

    await waitMs(350);
    const validEnvelope = await createBackupEnvelope(makeUserState({ usdTryRate: "41.25" }));
    const tampered = { ...validEnvelope, payload: { ...validEnvelope.payload, usdTryRate: "99.99" } };
    await selectBackupFile(host, new File([JSON.stringify(tampered)], "bozuk-yedek.json", { type: "application/json" }));

    expect(host.querySelector('[data-testid="backup-restore-preview"]')).toBeNull();
    const errorText = host.querySelector('[data-testid="backup-error-banner"]')?.textContent ?? "";
    expect(errorText).toContain("bütünlük doğrulaması başarısız");
    expect(errorText).toContain("Mevcut verileriniz korundu");
    expect(onRestoreState).not.toHaveBeenCalled();

    await waitMs(350);
    await selectBackupFile(host, new File([serializeBackupEnvelope(validEnvelope)], "saglam-yedek.json", { type: "application/json" }));
    expect(host.querySelector('[data-testid="backup-restore-preview"]')).not.toBeNull();
    expect(onRestoreState).not.toHaveBeenCalled();

    await act(async () => { host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click(); });
    await waitMs();
    expect(onRestoreState).toHaveBeenCalledTimes(1);
    expect(onRestoreState.mock.calls[0]?.[0]).toMatchObject({ usdTryRate: "41.25" });
  });

  it("Client ID yokken sakin fallback, WebView uyarısı ve /ayarlar redirect dönüşünde hash temizliği çalışır", async () => {
    const ayarlarSrc = fs.readFileSync(path.join(ROOT, "src/app/ayarlar/page.tsx"), "utf8");
    expect(ayarlarSrc).not.toMatch(/\bredirect\s*\(/);
    expect(ayarlarSrc).toContain('initialTab="araclar"');

    delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    const { host: noCfgHost } = mountBackupCard(makeUserState());
    expect(noCfgHost.querySelector('[data-testid="drive-not-configured-notice"]')).not.toBeNull();
    expect(noCfgHost.querySelector<HTMLButtonElement>('[data-testid="drive-backup-btn"]')?.disabled).toBe(true);
    expect(noCfgHost.querySelector<HTMLButtonElement>('[data-testid="file-backup-export-btn"]')?.disabled).toBe(false);

    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
    Object.defineProperty(window.navigator, "userAgent", {
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36",
      configurable: true,
    });
    const { host: webViewHost } = mountBackupCard(makeUserState());
    await waitMs();
    expect(webViewHost.querySelector('[data-testid="drive-webview-warning"]')).not.toBeNull();
    expect(webViewHost.querySelector('[data-testid="drive-open-system-browser"]')?.textContent).toContain(
      "Sistem Tarayıcısında Aç",
    );
    expect(webViewHost.querySelector<HTMLButtonElement>('[data-testid="drive-backup-btn"]')?.disabled).toBe(true);

    Object.defineProperty(window.navigator, "userAgent", { value: ORIGINAL_UA, configurable: true });
    const envelopeJson = serializeBackupEnvelope(await createBackupEnvelope(makeUserState({ usdTryRate: "42.00" })));
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).includes("spaces=appDataFolder")
        ? new Response(JSON.stringify({ files: [{ id: "drive_redirect_1", modifiedTime: "2026-12-08T12:00:00.000Z" }] }), { status: 200 })
        : new Response(envelopeJson, { status: 200 }),
    );

    const stateToken = "a".repeat(64);
    window.sessionStorage.setItem("kendi_rotan_oauth_state", JSON.stringify({ state: stateToken, createdAt: Date.now() }));
    savePendingDriveIntent("restore");
    window.history.replaceState(null, "", `/ayarlar#access_token=redirect-tok-99&expires_in=3600&scope=${encodeURIComponent(DRIVE_APPDATA_SCOPE)}&state=${stateToken}`);

    const { host: redirectHost, onRestoreState: onRestoreRedirect } = mountBackupCard(makeUserState());
    await waitMs();

    expect(window.location.hash).toBe("");
    expect(window.sessionStorage.getItem("kendi_rotan_oauth_state")).toBeNull();
    expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toBeNull();
    expect(redirectHost.querySelector('[data-testid="backup-restore-preview"]')).not.toBeNull();
    expect(onRestoreRedirect).not.toHaveBeenCalled();
  });

  it("Eski Neon kasası yeni kullanıcıda kapalı; bağlantılı, oturum kodlu veya bulut rozetinden gelindiğinde otomatik açık gelir", async () => {
    const newState = createDefaultState();
    const newHost = mountToolsTab(newState);
    expect(newHost.querySelector('[data-testid="data-transparency-box"]')).not.toBeNull();
    expect(newHost.innerHTML.indexOf('data-testid="tools-group-backup"')).toBeLessThan(
      newHost.innerHTML.indexOf('data-testid="tools-group-appearance"'),
    );

    const toggle = newHost.querySelector<HTMLButtonElement>('[data-testid="legacy-vault-bridge-toggle"]')!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(newHost.querySelector('[data-testid="privacy-backup-sheet"]')).toBeNull();

    await act(async () => { toggle.click(); });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(newHost.querySelector('[data-testid="privacy-backup-sheet"]')).not.toBeNull();

    const legacyHost = mountToolsTab(makeUserState({ syncedVaultDeviceId: "11111111-1111-4111-8111-111111111111" }));
    expect(legacyHost.querySelector('[data-testid="legacy-vault-bridge-toggle"]')?.getAttribute("aria-expanded")).toBe("true");
    expect(legacyHost.querySelector('[data-testid="privacy-backup-sheet"]')).not.toBeNull();

    const badgeTriggeredHost = mountToolsTab(newState, 1);
    expect(badgeTriggeredHost.querySelector('[data-testid="legacy-vault-bridge-toggle"]')?.getAttribute("aria-expanded")).toBe("true");
    expect(badgeTriggeredHost.querySelector('[data-testid="privacy-backup-sheet"]')).not.toBeNull();

    window.sessionStorage.setItem(SESSION_VAULT_KEY_STORAGE, "ABCD-EFGH-JKLM-NPQR");
    const sessionHost = mountToolsTab(newState);
    await waitMs();
    expect(sessionHost.querySelector('[data-testid="legacy-vault-bridge-toggle"]')?.getAttribute("aria-expanded")).toBe("true");
    expect(sessionHost.querySelector('[data-testid="privacy-backup-sheet"]')).not.toBeNull();
  });

  it("popup kapandiginda ayni sekmede redirect dugmesini gosterir ve Tum Verileri Sil akisinda Drive token'ini temizler", async () => {
    (globalThis as unknown as { google?: unknown }).google = {
      accounts: { oauth2: { initCodeClient: (cfg: { error_callback?: (err: { type?: string }) => void }) => ({
        requestCode: () => cfg.error_callback?.({ type: "popup_closed" }),
      }) } },
    };
    const assignSpy = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    const { host } = mountBackupCard(makeUserState());

    await act(async () => { host.querySelector<HTMLButtonElement>('[data-testid="drive-backup-btn"]')!.click(); });
    await vi.waitFor(() => {
      expect(host.querySelector('[data-testid="backup-error-banner"]')?.textContent ?? "").toContain("kapatıldı");
    });

    const fallbackBtn = host.querySelector<HTMLButtonElement>('[data-testid="drive-redirect-fallback-btn"]')!;
    expect(fallbackBtn).not.toBeNull();
    expect(fallbackBtn.textContent).toContain("Aynı Sekmede Google ile Bağlan");

    await waitMs(480);
    await act(async () => { fallbackBtn.click(); });
    await waitMs();
    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(String(assignSpy.mock.calls[0]?.[0])).toContain("accounts.google.com/o/oauth2/v2/auth");
    expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toContain('"backup"');

    // Tum Verileri Sil -> bellek ici Drive token'i temizlenmeli ve disconnect cagrilmali
    installFakeGis("code-before-wipe");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input) === "/api/auth/drive/exchange"
        ? new Response(JSON.stringify({ accessToken: "token-before-wipe", expiresIn: 3600, hasRefreshCookie: true }), { status: 200 })
        : new Response(JSON.stringify({ disconnected: true }), { status: 200 }),
    );
    await requestAccessTokenWithPopup();
    expect(getCachedAccessToken()).toBe("token-before-wipe");
    const toolsHost = mountToolsTab(makeUserState({ syncedVaultDeviceId: "11111111-1111-4111-8111-111111111111" }));
    await act(async () => { toolsHost.querySelector<HTMLButtonElement>('[data-testid="clear-all-btn"]')!.click(); });
    await act(async () => { toolsHost.querySelector<HTMLButtonElement>('[data-testid="confirm-clear-btn"]')!.click(); });
    await waitMs();
    expect(getCachedAccessToken()).toBeNull();
  });

  it("Geri Yükle yükleniyor/çift tıklama kilidi, boş Drive uyarısı ve ağ/503/401 hatalarını kart + toastta gösterir", async () => {
    installFakeGis("drive-err-code");
    let resolveList!: (res: Response) => void;
    let listCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/exchange") {
        return new Response(JSON.stringify({ accessToken: "tok-empty-1", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        listCalls += 1;
        return new Promise<Response>((r) => { resolveList = r; });
      }
      return new Response("not found", { status: 404 });
    });

    const { host } = mountBackupCard(makeUserState());
    const restoreBtn = host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!;
    await act(async () => { restoreBtn.click(); restoreBtn.click(); });
    await waitMs();

    expect(restoreBtn.disabled).toBe(true);
    expect(restoreBtn.textContent).toContain("Drive kontrol ediliyor...");
    expect(listCalls).toBe(1);

    await act(async () => {
      resolveList(new Response(JSON.stringify({ files: [] }), { status: 200 }));
    });
    await waitMs();
    const emptyMsg = "Google Drive'da kayıtlı yedek bulunamadı. Önce 'Şimdi Yedekle' ile yedek oluşturun.";
    expect(host.querySelector('[data-testid="backup-error-banner"]')?.textContent).toContain(emptyMsg);
    expect(host.querySelector('[data-testid="action-toast-message"]')?.textContent).toContain(emptyMsg);

    clearGoogleDriveToken();
    await waitMs(480);
    const err503 = new Response(JSON.stringify({ code: "OAUTH_SERVER_NOT_CONFIGURED", message: "Sunucu OAuth yapılandırması eksik." }), { status: 503 });
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(err503);
    await act(async () => { restoreBtn.click(); });
    await waitMs();
    expect(host.querySelector('[data-testid="backup-error-banner"]')?.textContent).toContain("Sunucu OAuth yapılandırması eksik.");
    expect(host.querySelector('[data-testid="action-toast-message"]')?.textContent).toContain("Sunucu OAuth yapılandırması eksik.");

    await waitMs(480);
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => { restoreBtn.click(); });
    await waitMs();
    expect(host.querySelector('[data-testid="backup-error-banner"]')?.textContent).toContain("ulaşılamadı");
    expect(host.querySelector('[data-testid="action-toast-message"]')?.textContent).toContain("ulaşılamadı");
  });
});
