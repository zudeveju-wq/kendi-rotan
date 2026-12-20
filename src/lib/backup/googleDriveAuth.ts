import { hasAndroidDriveBridge, requestAndroidDriveAccessToken } from "./googleDriveNativeBridge";
import { isEmbeddedWebView, shouldUseRedirectAuth } from "./googleDrivePlatform";
import { startRedirectAuth } from "./googleDriveRedirect";
import { DRIVE_APPDATA_SCOPE, isStrictDriveAppDataScope } from "./googleDriveScope";

export {
  buildRedirectAuthUrl,
  derivePkceCodeChallenge,
  generateOAuthState,
  generatePkceCodeVerifier,
  handleRedirectAuthCallback,
  startRedirectAuth,
} from "./googleDriveRedirect";
export { DRIVE_APPDATA_SCOPE, isStrictDriveAppDataScope } from "./googleDriveScope";
export { hasAndroidDriveBridge, isEmbeddedWebView, shouldUseRedirectAuth };
export const DRIVE_BACKUP_FILE_NAME = "kendi-rotan-yedek.json" as const;
const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const TOKEN_SAFETY_MARGIN_MS = 60 * 1000;
const SERVER_NOT_CONFIGURED_FALLBACK_MSG =
  "Google Drive sunucu OAuth yapılandırması eksik. Cihaza dosya yedeğini (.json) kullanabilirsiniz.";

export type GoogleDriveErrorCode =
  | "NOT_CONFIGURED"
  | "SERVER_NOT_CONFIGURED"
  | "EMBEDDED_WEBVIEW"
  | "AUTH_FAILED"
  | "STATE_MISMATCH"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED" | "VERSION_STALE"
  | "NETWORK"
  | "API_ERROR"
  | "TOO_LARGE"
  | "BAD_RESPONSE";

export class GoogleDriveError extends Error {
  readonly code: GoogleDriveErrorCode;
  constructor(code: GoogleDriveErrorCode, message: string) {
    super(message);
    this.name = "GoogleDriveError";
    this.code = code;
  }
}

export interface DriveBackupMetadata {
  id: string;
  modifiedTime: string;
}

export type DriveAuthResult =
  | { status: "authorized"; accessToken: string }
  | { status: "redirecting" };

/* ---------------------------------------------------------------- Yapilandirma */

export function isGoogleDriveConfigured(): boolean {
  if (hasAndroidDriveBridge()) return true;
  const id = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  return typeof id === "string" && id.trim() !== "";
}

/** Client ID yoksa net Turkce hata firlatir (uygulamayi cokertmez; cagiran yakalar). */
export function requireGoogleClientId(): string {
  const id = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (typeof id !== "string" || id.trim() === "") {
    throw new GoogleDriveError(
      "NOT_CONFIGURED",
      "Google Drive yedeği bu kurulumda yapılandırılmamış (Google Client ID eksik). Cihaza dosya yedeğini kullanabilirsiniz.",
    );
  }
  return id.trim();
}

/* --------------------------------------------------------- Bellek ici token yonetimi */

let memoryToken: { value: string; expiresAt: number } | null = null;

export function storeGoogleDriveToken(token: string, expiresInSec: number, now: number): void {
  const ttl = Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 300;
  memoryToken = { value: token, expiresAt: now + ttl * 1000 };
}

export function clearGoogleDriveToken(): void {
  memoryToken = null;
}

/** Suresi dolmamis bellek ici token'i dondurur; yoksa null. Token asla kalici depoya yazilmaz. */
export function getCachedAccessToken(now: number = Date.now()): string | null {
  if (memoryToken && memoryToken.expiresAt - TOKEN_SAFETY_MARGIN_MS > now) {
    return memoryToken.value;
  }
  memoryToken = null;
  return null;
}

/* -------------------------------------------------- Sunucu OAuth Code/Refresh/Disconnect */

interface ServerDriveTokenResponse {
  accessToken?: string;
  expiresIn?: number;
  hasRefreshCookie?: boolean;
  code?: string;
  message?: string;
}

export async function exchangeAuthorizationCode(
  code: string,
  now: number,
  pkce?: { codeVerifier?: string; redirectUri?: string },
): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/auth/drive/exchange", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        ...(pkce?.codeVerifier ? { codeVerifier: pkce.codeVerifier } : {}),
        ...(pkce?.redirectUri ? { redirectUri: pkce.redirectUri } : {}),
      }),
    });
  } catch {
    throw new GoogleDriveError("NETWORK", "Google Drive oturum sunucusuna ulaşılamadı.");
  }

  const data = (await response.json().catch(() => null)) as ServerDriveTokenResponse | null;
  if (response.status === 503 || data?.code === "OAUTH_SERVER_NOT_CONFIGURED") {
    throw new GoogleDriveError(
      "SERVER_NOT_CONFIGURED",
      data?.message || SERVER_NOT_CONFIGURED_FALLBACK_MSG,
    );
  }
  if (!response.ok || !data?.accessToken) {
    clearGoogleDriveToken();
    throw new GoogleDriveError(
      "AUTH_FAILED",
      data?.message || "Google yetkilendirmesi tamamlanamadı. Lütfen yeniden deneyin.",
    );
  }
  storeGoogleDriveToken(data.accessToken, Number(data.expiresIn), now);
  return data.accessToken;
}

/** Sunucudaki HttpOnly kr_drive_rt cerezi uzerinden sifir flasli sessiz token yenilemesi. */
async function refreshAccessTokenFromServer(now: number): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch("/api/auth/drive/refresh", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    return null;
  }
  const data = (await response.json().catch(() => null)) as ServerDriveTokenResponse | null;
  if (response.status === 503 || data?.code === "OAUTH_SERVER_NOT_CONFIGURED") {
    return null;
  }
  if (!response.ok || !data?.accessToken) {
    return null;
  }
  storeGoogleDriveToken(data.accessToken, Number(data.expiresIn), now);
  return data.accessToken;
}

/** Bellek ici token'i temizler ve sunucudaki sifreli refresh cerezini iptal eder. */
export async function disconnectGoogleDrive(): Promise<void> {
  clearGoogleDriveToken();
  try {
    await fetch("/api/auth/drive/disconnect", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    // Cevrimdisi veya ag hatasinda yerel temizlik tamamlanmis sayilir.
  }
}

/* ------------------------------------------------------ GIS (Code Flow popup) akisi */

interface GisCodeResponse {
  code?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface GisCodeClient {
  requestCode(): void;
}
interface GisCodeConfig {
  client_id: string;
  scope: string;
  ux_mode: "popup";
  access_type?: "offline" | "online";
  include_granted_scopes?: boolean;
  select_account?: boolean;
  prompt?: string;
  callback: (response: GisCodeResponse) => void;
  error_callback?: (error: { type?: string }) => void;
}
interface GisGlobal {
  accounts?: {
    oauth2?: {
      initCodeClient?(config: GisCodeConfig): GisCodeClient;
    };
  };
}

function getGis(): GisGlobal | undefined {
  return (globalThis as unknown as { google?: GisGlobal }).google;
}

let gisLoadPromise: Promise<void> | null = null;

/** GIS betigini ilk ihtiyacta (lazy) yukler. */
export function loadGoogleIdentityScript(): Promise<void> {
  if (getGis()?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (typeof document === "undefined") {
    return Promise.reject(new GoogleDriveError("AUTH_FAILED", "Google oturumu yalnızca tarayıcıda açılabilir."));
  }
  if (!gisLoadPromise) {
    gisLoadPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        gisLoadPromise = null;
        script.remove();
        reject(new GoogleDriveError("NETWORK", "Google oturum betiği yüklenemedi. İnternet bağlantınızı kontrol edin."));
      };
      document.head.appendChild(script);
    });
  }
  return gisLoadPromise;
}

/** Manuel baglantida GIS initCodeClient ile code alir, /api/auth/drive/exchange ile takas eder. */
export async function requestAccessTokenWithPopup(
  options: { prompt?: string; selectAccount?: boolean; now?: number; timeoutMs?: number; beforeExchange?: () => Promise<void> } = {},
): Promise<string> {
  const clientId = requireGoogleClientId();
  if (!getGis()?.accounts?.oauth2) await loadGoogleIdentityScript();
  const oauth2 = getGis()?.accounts?.oauth2;
  const initCodeClient = oauth2?.initCodeClient;
  if (!oauth2 || typeof initCodeClient !== "function") {
    throw new GoogleDriveError("AUTH_FAILED", "Google oturum servisi başlatılamadı.");
  }
  const code = await new Promise<string>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      fn();
    };
    if (options.timeoutMs && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        finish(() =>
          reject(new GoogleDriveError("AUTH_FAILED", "Google oturum açma isteği zaman aşımına uğradı.")),
        );
      }, options.timeoutMs);
    }
    const client = initCodeClient.call(oauth2, {
      client_id: clientId,
      scope: DRIVE_APPDATA_SCOPE,
      ux_mode: "popup",
      access_type: "offline",
      include_granted_scopes: false,
      select_account: options.selectAccount ?? true,
      prompt: options.prompt ?? "consent",
      callback: (response) => {
        if (response.error || !response.code) {
          finish(() =>
            reject(new GoogleDriveError("AUTH_FAILED", "Google yetkilendirmesi reddedildi veya tamamlanamadı.")),
          );
          return;
        }
        if (response.scope && !isStrictDriveAppDataScope(response.scope, { requirePresent: true })) {
          clearGoogleDriveToken();
          finish(() => reject(new GoogleDriveError("AUTH_FAILED", "Yalnızca drive.appdata yedek izni kabul edilir.")));
          return;
        }
        finish(() => resolve(response.code!));
      },
      error_callback: (error) => {
        const popupBlocked = error?.type === "popup_failed_to_open";
        finish(() =>
          reject(
            new GoogleDriveError(
              "AUTH_FAILED",
              popupBlocked
                ? "Tarayıcı Google penceresini engelledi. Açılır pencerelere izin verin."
                : "Google oturum penceresi kapatıldı veya açılamadı.",
            ),
          ),
        );
      },
    });
    client.requestCode();
  });

  if (options.beforeExchange) await options.beforeExchange();
  return exchangeAuthorizationCode(code, options.now ?? Date.now());
}

/**
 * Sifir flasli sessiz token yenileme:
 * 1) Bellek ici gecerli token, 2) Android native kopru (silent: true), 3) POST /api/auth/drive/refresh.
 * GIS popup / prompt:"none" / iframe / redirect ASLA cagrilmaz.
 */
export async function trySilentAccessToken(
  options: { now?: number; timeoutMs?: number } = {},
): Promise<string | null> {
  const now = options.now ?? Date.now();
  const cached = getCachedAccessToken(now);
  if (cached) {
    return cached;
  }
  if (hasAndroidDriveBridge()) {
    try {
      const nativeRes = await requestAndroidDriveAccessToken({
        silent: true,
        timeoutMs: options.timeoutMs ?? 8000,
      });
      storeGoogleDriveToken(nativeRes.accessToken, nativeRes.expiresIn, now);
      return nativeRes.accessToken;
    } catch {
      return null;
    }
  }
  if (!isGoogleDriveConfigured() || isEmbeddedWebView()) {
    return null;
  }
  return refreshAccessTokenFromServer(now);
}

/** Platforma uygun yetkilendirme: cache -> Android native kopru -> WebView uyarisi -> redirect -> GIS Code Flow popup. */
export async function authorizeGoogleDrive(
  options: { preferRedirect?: boolean; prompt?: string; selectAccount?: boolean; beforeExchange?: () => Promise<void> } = {},
): Promise<DriveAuthResult> {
  const cached = options.prompt?.includes("select_account") ? null : getCachedAccessToken();
  if (cached) {
    return { status: "authorized", accessToken: cached };
  }
  if (hasAndroidDriveBridge()) {
    try {
      const nativeRes = await requestAndroidDriveAccessToken({ silent: false });
      storeGoogleDriveToken(nativeRes.accessToken, nativeRes.expiresIn, Date.now());
      return { status: "authorized", accessToken: nativeRes.accessToken };
    } catch (error) {
      throw new GoogleDriveError(
        "AUTH_FAILED",
        error instanceof Error ? error.message : "Android Google Drive yetkilendirmesi tamamlanamadı.",
      );
    }
  }
  requireGoogleClientId();
  if (isEmbeddedWebView()) {
    throw new GoogleDriveError(
      "EMBEDDED_WEBVIEW",
      "Google girişi uygulama içi tarayıcıda çalışmaz. Lütfen bu sayfayı Chrome veya Safari gibi sistem tarayıcısında açın.",
    );
  }
  if (options.preferRedirect || shouldUseRedirectAuth()) {
    await startRedirectAuth(Date.now(), options.prompt);
    return { status: "redirecting" };
  }
  try {
    return {
      status: "authorized",
      accessToken: await requestAccessTokenWithPopup({
        prompt: options.prompt ?? "consent",
        selectAccount: options.selectAccount,
        beforeExchange: options.beforeExchange,
      }),
    };
  } catch (error) {
    if (error instanceof GoogleDriveError && /engelledi/.test(error.message)) {
      await startRedirectAuth(Date.now(), options.prompt);
      return { status: "redirecting" };
    }
    throw error;
  }
}
