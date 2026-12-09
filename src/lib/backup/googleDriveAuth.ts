import { isKendiRotanAndroidUserAgent } from "@/components/dashboard/androidAppUa";
/** Tek ve sabit scope: yalnizca uygulamanin gizli appDataFolder alani. Baska scope ISTENMEZ. */
export const DRIVE_APPDATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata" as const;
export const DRIVE_BACKUP_FILE_NAME = "kendi-rotan-yedek.json" as const;
const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const OAUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const REDIRECT_PATH = "/ayarlar";
const STATE_STORAGE_KEY = "kendi_rotan_oauth_state";
const STATE_TTL_MS = 10 * 60 * 1000;
const TOKEN_SAFETY_MARGIN_MS = 60 * 1000;

export type GoogleDriveErrorCode =
  | "NOT_CONFIGURED"
  | "EMBEDDED_WEBVIEW"
  | "AUTH_FAILED"
  | "STATE_MISMATCH"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "RATE_LIMITED"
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

/* ------------------------------------------------------- Platform tespit yardimcilari */

interface PlatformEnv {
  userAgent?: string;
  maxTouchPoints?: number;
  platform?: string;
  standalone?: boolean;
  displayModeStandalone?: boolean;
}

function readPlatformEnv(): PlatformEnv {
  if (typeof navigator === "undefined") {
    return {};
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  let displayModeStandalone = false;
  try {
    displayModeStandalone =
      typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches === true;
  } catch {
    displayModeStandalone = false;
  }
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    platform: nav.platform,
    standalone: nav.standalone,
    displayModeStandalone,
  };
}

function isIos(env: PlatformEnv): boolean {
  const ua = env.userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return true;
  }
  // iPadOS 13+ masaustu UA ile gelir.
  return env.platform === "MacIntel" && (env.maxTouchPoints ?? 0) > 1;
}

/** Android WebView (veya iOS uygulama ici tarayici): Google OAuth bu ortamlarda engellenir. */
export function isEmbeddedWebView(env: PlatformEnv = readPlatformEnv()): boolean {
  const ua = env.userAgent ?? "";
  if (isKendiRotanAndroidUserAgent(ua)) return false; // Native kabuk OAuth'u Custom Tabs'e tasir.
  if (/Android/i.test(ua)) {
    return /;\s*wv\)/i.test(ua) || (/Version\/\d+\.\d+/.test(ua) && /Chrome\//.test(ua));
  }
  if (isIos(env)) {
    return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|; wv\)/i.test(ua) || !/Safari\//.test(ua);
  }
  return false;
}

/** iOS Safari standalone PWA: popup guvenilir degildir, ayni origin /ayarlar donuslu akis kullanilir. */
export function shouldUseRedirectAuth(env: PlatformEnv = readPlatformEnv()): boolean {
  if (isKendiRotanAndroidUserAgent(env.userAgent)) return true; // Android kabuk: redirect akisi.
  return isIos(env) && (env.standalone === true || env.displayModeStandalone === true);
}

/* --------------------------------------------------------- Bellek ici token yonetimi */

let memoryToken: { value: string; expiresAt: number } | null = null;

function storeToken(token: string, expiresInSec: number, now: number): void {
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

/* ------------------------------------------------------ GIS (popup) akisi */

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface GisTokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void;
}
interface GisConfig {
  client_id: string;
  scope: string;
  include_granted_scopes?: boolean;
  callback: (response: GisTokenResponse) => void;
  error_callback?: (error: { type?: string }) => void;
}
interface GisGlobal {
  accounts?: { oauth2?: { initTokenClient(config: GisConfig): GisTokenClient } };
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

/** Popup ile erisim token'i ister. Sonuc yalnizca bellekte tutulur. */
export async function requestAccessTokenWithPopup(
  options: { prompt?: string; now?: number } = {},
): Promise<string> {
  const clientId = requireGoogleClientId();
  await loadGoogleIdentityScript();
  const oauth2 = getGis()?.accounts?.oauth2;
  if (!oauth2) {
    throw new GoogleDriveError("AUTH_FAILED", "Google oturum servisi başlatılamadı.");
  }
  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_APPDATA_SCOPE,
      include_granted_scopes: false,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new GoogleDriveError("AUTH_FAILED", "Google yetkilendirmesi reddedildi veya tamamlanamadı."));
          return;
        }
        if (!(response.scope ?? "").split(/\s+/).includes(DRIVE_APPDATA_SCOPE)) {
          reject(new GoogleDriveError("AUTH_FAILED", "Gerekli Drive yedek izni verilmedi."));
          return;
        }
        storeToken(response.access_token, Number(response.expires_in), options.now ?? Date.now());
        resolve(response.access_token);
      },
      error_callback: (error) => {
        const popupBlocked = error?.type === "popup_failed_to_open";
        reject(
          new GoogleDriveError(
            "AUTH_FAILED",
            popupBlocked
              ? "Tarayıcı Google penceresini engelledi. Açılır pencerelere izin verin."
              : "Google oturum penceresi kapatıldı veya açılamadı.",
          ),
        );
      },
    });
    client.requestAccessToken({ prompt: options.prompt ?? "" });
  });
}

/* ------------------------------------------- Redirect akisi + CSRF state korumasi */

export function generateOAuthState(): string {
  if (!globalThis.crypto?.getRandomValues) {
    throw new GoogleDriveError("AUTH_FAILED", "Güvenli rastgele sayı üreteci bulunamadı; oturum açılamadı.");
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function buildRedirectAuthUrl(origin: string, state: string): string {
  const params = new URLSearchParams({
    client_id: requireGoogleClientId(),
    redirect_uri: `${origin}${REDIRECT_PATH}`,
    response_type: "token",
    scope: DRIVE_APPDATA_SCOPE,
    state,
    include_granted_scopes: "false",
  });
  return `${OAUTH_ENDPOINT}?${params.toString()}`;
}

/** Kisa omurlu state'i sessionStorage'a yazip Google'a yonlendirir. */
export function startRedirectAuth(now: number = Date.now()): void {
  const storage = safeSessionStorage();
  if (!storage || typeof window === "undefined") {
    throw new GoogleDriveError("AUTH_FAILED", "Bu ortamda Google yönlendirmeli oturum açılamıyor.");
  }
  const state = generateOAuthState();
  const url = buildRedirectAuthUrl(window.location.origin, state);
  storage.setItem(STATE_STORAGE_KEY, JSON.stringify({ state, createdAt: now }));
  window.location.assign(url);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function consumeStoredState(now: number): string | null {
  const storage = safeSessionStorage();
  if (!storage) {
    return null;
  }
  const raw = storage.getItem(STATE_STORAGE_KEY);
  storage.removeItem(STATE_STORAGE_KEY); // Donuste ANINDA silinir (tek kullanimlik).
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as { state?: unknown; createdAt?: unknown };
    if (
      typeof parsed.state === "string" &&
      typeof parsed.createdAt === "number" &&
      now - parsed.createdAt >= 0 &&
      now - parsed.createdAt <= STATE_TTL_MS
    ) {
      return parsed.state;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * /ayarlar'a donuste URL fragment'ini isler. OAuth donusu degilse null dondurur.
 * State dogrulanmazsa token reddedilir ve bellege yazilmaz.
 */
export function handleRedirectAuthCallback(hash: string, now: number = Date.now()): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const returnedState = params.get("state");
  const accessToken = params.get("access_token");
  const oauthError = params.get("error");
  if (!accessToken && !oauthError) {
    return null;
  }

  scrubUrlFragment();
  if (!returnedState) {
    if (oauthError) {
      throw new GoogleDriveError("AUTH_FAILED", "Google yetkilendirmesi reddedildi veya tamamlanamadı.");
    }
    return null;
  }

  const expected = consumeStoredState(now);
  if (!expected || !constantTimeEqual(expected, returnedState)) {
    throw new GoogleDriveError(
      "STATE_MISMATCH",
      "Güvenlik doğrulaması başarısız (geçersiz veya süresi dolmuş oturum isteği). Lütfen yeniden bağlanın.",
    );
  }
  if (oauthError || !accessToken) {
    throw new GoogleDriveError("AUTH_FAILED", "Google yetkilendirmesi reddedildi veya tamamlanamadı.");
  }
  if (!(params.get("scope") ?? "").split(/\s+/).includes(DRIVE_APPDATA_SCOPE)) {
    throw new GoogleDriveError("AUTH_FAILED", "Gerekli Drive yedek izni verilmedi.");
  }
  storeToken(accessToken, Number(params.get("expires_in")), now);
  return accessToken;
}

function scrubUrlFragment(): void {
  if (typeof window === "undefined" || !window.history?.replaceState) {
    return;
  }
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
}

/** Platforma uygun yetkilendirme: bellek cache -> WebView uyarisi -> redirect -> popup (engellenirse redirect). */
export async function authorizeGoogleDrive(
  options: { preferRedirect?: boolean } = {},
): Promise<DriveAuthResult> {
  requireGoogleClientId();
  const cached = getCachedAccessToken();
  if (cached) {
    return { status: "authorized", accessToken: cached };
  }
  if (isEmbeddedWebView()) {
    throw new GoogleDriveError(
      "EMBEDDED_WEBVIEW",
      "Google girişi uygulama içi tarayıcıda çalışmaz. Lütfen bu sayfayı Chrome veya Safari gibi sistem tarayıcısında açın.",
    );
  }
  if (options.preferRedirect || shouldUseRedirectAuth()) {
    startRedirectAuth();
    return { status: "redirecting" };
  }
  try {
    return { status: "authorized", accessToken: await requestAccessTokenWithPopup() };
  } catch (error) {
    if (error instanceof GoogleDriveError && /engelledi/.test(error.message)) {
      startRedirectAuth();
      return { status: "redirecting" };
    }
    throw error;
  }
}

