import {
  captureDriveAuthSessionStamp,
  DRIVE_AUTH_SESSION_CHANGED_MESSAGE,
  isDriveAuthSessionStampMatch,
  markDriveAuthSessionUntrusted,
  type DriveAuthSessionStamp,
} from "./driveAuthSessionStamp";
import { requestAccessTokenWithPopup } from "./googleDriveGisPopup";
import { hasAndroidDriveBridge, requestAndroidDriveAccessToken } from "./googleDriveNativeBridge";
import { isEmbeddedWebView, shouldUseRedirectAuth } from "./googleDrivePlatform";
import { startRedirectAuth } from "./googleDriveRedirect";
import {
  clearGoogleDriveToken,
  getCachedAccessToken,
  storeGoogleDriveToken,
} from "./googleDriveTokenStore";

export {
  loadGoogleIdentityScript,
  requestAccessTokenWithPopup,
} from "./googleDriveGisPopup";
export {
  buildRedirectAuthUrl,
  derivePkceCodeChallenge,
  generateOAuthState,
  generatePkceCodeVerifier,
  handleRedirectAuthCallback,
  startRedirectAuth,
} from "./googleDriveRedirect";
export {
  clearGoogleDriveToken,
  getCachedAccessToken,
  storeGoogleDriveToken,
} from "./googleDriveTokenStore";
export { DRIVE_APPDATA_SCOPE, isStrictDriveAppDataScope } from "./googleDriveScope";
export { hasAndroidDriveBridge, isEmbeddedWebView, shouldUseRedirectAuth };
export const DRIVE_BACKUP_FILE_NAME = "kendi-rotan-yedek.json" as const;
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
  expectedStamp?: DriveAuthSessionStamp,
): Promise<string> {
  if (expectedStamp && !isDriveAuthSessionStampMatch(expectedStamp)) {
    throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
  }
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
  if (expectedStamp && !isDriveAuthSessionStampMatch(expectedStamp)) {
    clearGoogleDriveToken();
    markDriveAuthSessionUntrusted();
    await disconnectGoogleDrive();
    throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
  }
  storeGoogleDriveToken(data.accessToken, Number(data.expiresIn), now, expectedStamp);
  return data.accessToken;
}

/** Sunucudaki HttpOnly kr_drive_rt cerezi uzerinden sifir flasli sessiz token yenilemesi. */
async function refreshAccessTokenFromServer(
  now: number,
  startStamp: DriveAuthSessionStamp,
): Promise<string | null> {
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
  if (!response.ok || !data?.accessToken || !isDriveAuthSessionStampMatch(startStamp)) {
    return null;
  }
  storeGoogleDriveToken(data.accessToken, Number(data.expiresIn), now, startStamp);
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

/**
 * Sifir flasli sessiz token yenileme:
 * 1) Bellek ici gecerli token, 2) Android native kopru (silent: true), 3) POST /api/auth/drive/refresh.
 * GIS popup / prompt:"none" / iframe / redirect ASLA cagrilmaz.
 */
export async function trySilentAccessToken(
  options: { now?: number; timeoutMs?: number } = {},
): Promise<string | null> {
  const startStamp = captureDriveAuthSessionStamp();
  if (startStamp.switchInProgress) {
    return null;
  }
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
      if (!isDriveAuthSessionStampMatch(startStamp)) return null;
      storeGoogleDriveToken(nativeRes.accessToken, nativeRes.expiresIn, now, startStamp);
      return nativeRes.accessToken;
    } catch {
      return null;
    }
  }
  if (!isGoogleDriveConfigured() || isEmbeddedWebView()) {
    return null;
  }
  return refreshAccessTokenFromServer(now, startStamp);
}

/** Platforma uygun yetkilendirme: cache -> Android native kopru -> WebView uyarisi -> redirect -> GIS Code Flow popup. */
export async function authorizeGoogleDrive(
  options: {
    preferRedirect?: boolean;
    prompt?: string;
    selectAccount?: boolean;
    beforeExchange?: () => Promise<void>;
    expectedStamp?: DriveAuthSessionStamp;
  } = {},
): Promise<DriveAuthResult> {
  const startStamp = options.expectedStamp ?? captureDriveAuthSessionStamp();
  const cached =
    options.prompt?.includes("select_account") || startStamp.switchInProgress
      ? null
      : getCachedAccessToken();
  if (cached) {
    return { status: "authorized", accessToken: cached };
  }
  if (hasAndroidDriveBridge()) {
    try {
      const nativeRes = await requestAndroidDriveAccessToken({ silent: false });
      if (!isDriveAuthSessionStampMatch(startStamp)) {
        throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
      }
      storeGoogleDriveToken(nativeRes.accessToken, nativeRes.expiresIn, Date.now(), startStamp);
      return { status: "authorized", accessToken: nativeRes.accessToken };
    } catch (error) {
      if (error instanceof GoogleDriveError) throw error;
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
        expectedStamp: startStamp,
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
