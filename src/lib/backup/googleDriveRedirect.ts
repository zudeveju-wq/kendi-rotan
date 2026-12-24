import type { DriveAuthSessionStamp } from "./driveAuthSessionStamp";
import {
  GoogleDriveError,
  clearGoogleDriveToken,
  exchangeAuthorizationCode,
  requireGoogleClientId,
} from "./googleDriveAuth";
import { DRIVE_APPDATA_SCOPE, isStrictDriveAppDataScope } from "./googleDriveScope";

const OAUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const REDIRECT_PATH = "/ayarlar";
export const OAUTH_STATE_STORAGE_KEY = "kendi_rotan_oauth_state";
const STATE_TTL_MS = 10 * 60 * 1000;

interface StoredOAuthPkceSession {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function requireWebCryptoRandom(): Crypto {
  if (!globalThis.crypto?.getRandomValues) {
    throw new GoogleDriveError(
      "AUTH_FAILED",
      "Güvenli rastgele sayı üreteci bulunamadı; oturum açılamadı.",
    );
  }
  return globalThis.crypto;
}

export function generateOAuthState(): string {
  const bytes = requireWebCryptoRandom().getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** RFC 7636 PKCE code_verifier (32 bayt rastgele -> 43 karakter base64url). */
export function generatePkceCodeVerifier(): string {
  const bytes = requireWebCryptoRandom().getRandomValues(new Uint8Array(32));
  return bytesToBase64Url(bytes);
}

/** RFC 7636 PKCE S256 code_challenge = BASE64URL(SHA256(code_verifier)). */
export async function derivePkceCodeChallenge(codeVerifier: string): Promise<string> {
  if (!globalThis.crypto?.subtle?.digest) {
    throw new GoogleDriveError(
      "AUTH_FAILED",
      "Tarayıcıda SHA-256 PKCE desteği bulunamadı; oturum açılamadı.",
    );
  }
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return bytesToBase64Url(new Uint8Array(digest));
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function buildRedirectAuthUrl(
  origin: string,
  state: string,
  prompt: string = "select_account consent",
  codeChallenge?: string,
): string {
  const effectivePrompt = prompt.trim().length > 0 ? prompt.trim() : "select_account consent";
  const params = new URLSearchParams({
    client_id: requireGoogleClientId(),
    redirect_uri: `${origin}${REDIRECT_PATH}`,
    response_type: "code",
    access_type: "offline",
    scope: DRIVE_APPDATA_SCOPE,
    state,
    include_granted_scopes: "false",
    prompt: effectivePrompt,
  });
  if (codeChallenge && codeChallenge.trim().length > 0) {
    params.set("code_challenge", codeChallenge.trim());
    params.set("code_challenge_method", "S256");
  }
  return `${OAUTH_ENDPOINT}?${params.toString()}`;
}

/** Kisa omurlu PKCE verifier + state'i sessionStorage'a yazip OAuth 2.1 code akisina yonlendirir. */
export async function startRedirectAuth(
  now: number = Date.now(),
  prompt?: string,
): Promise<void> {
  const storage = safeSessionStorage();
  if (!storage || typeof window === "undefined") {
    throw new GoogleDriveError("AUTH_FAILED", "Bu ortamda Google yönlendirmeli oturum açılamıyor.");
  }
  const state = generateOAuthState();
  const codeVerifier = generatePkceCodeVerifier();
  const codeChallenge = await derivePkceCodeChallenge(codeVerifier);
  const redirectUri = `${window.location.origin}${REDIRECT_PATH}`;
  const url = buildRedirectAuthUrl(window.location.origin, state, prompt, codeChallenge);
  const payload: StoredOAuthPkceSession = { state, codeVerifier, redirectUri, createdAt: now };
  storage.setItem(OAUTH_STATE_STORAGE_KEY, JSON.stringify(payload));
  window.location.assign(url);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function consumeStoredPkceSession(now: number): StoredOAuthPkceSession | null {
  const storage = safeSessionStorage();
  if (!storage) return null;
  const raw = storage.getItem(OAUTH_STATE_STORAGE_KEY);
  storage.removeItem(OAUTH_STATE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredOAuthPkceSession>;
    if (
      typeof parsed.state === "string" &&
      typeof parsed.codeVerifier === "string" &&
      parsed.codeVerifier.length >= 43 &&
      typeof parsed.redirectUri === "string" &&
      typeof parsed.createdAt === "number" &&
      now - parsed.createdAt >= 0 &&
      now - parsed.createdAt <= STATE_TTL_MS
    ) {
      return {
        state: parsed.state,
        codeVerifier: parsed.codeVerifier,
        redirectUri: parsed.redirectUri,
        createdAt: parsed.createdAt,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function scrubOAuthCallbackUrl(): void {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  window.history.replaceState(null, "", window.location.pathname);
}

/**
 * /ayarlar'a donuste OAuth 2.1 Authorization Code + PKCE query parametrelerini isler.
 * State ve PKCE verifier dogrulanip takas biter bitmez temizlenir; token yalnizca bellekte kalir.
 */
export async function handleRedirectAuthCallback(
  search: string,
  now: number = Date.now(),
  options?: {
    beforeExchange?: () => DriveAuthSessionStamp | void;
    expectedStamp?: DriveAuthSessionStamp;
  },
): Promise<string | null> {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  const returnedState = params.get("state");
  const code = params.get("code");
  const oauthError = params.get("error");
  const returnedScope = params.get("scope");
  if (!code && !oauthError) return null;

  scrubOAuthCallbackUrl();
  if (!returnedState) {
    consumeStoredPkceSession(now);
    if (oauthError) {
      throw new GoogleDriveError(
        "AUTH_FAILED",
        "Google yetkilendirmesi reddedildi veya tamamlanamadı.",
      );
    }
    return null;
  }

  const session = consumeStoredPkceSession(now);
  if (!session || !constantTimeEqual(session.state, returnedState)) {
    clearGoogleDriveToken();
    throw new GoogleDriveError(
      "STATE_MISMATCH",
      "Güvenlik doğrulaması başarısız (geçersiz veya süresi dolmuş oturum isteği). Lütfen yeniden bağlanın.",
    );
  }
  if (oauthError || !code) {
    clearGoogleDriveToken();
    throw new GoogleDriveError("AUTH_FAILED", "Google yetkilendirmesi reddedildi veya tamamlanamadı.");
  }
  if (returnedScope !== null && !isStrictDriveAppDataScope(returnedScope, { requirePresent: true })) {
    clearGoogleDriveToken();
    throw new GoogleDriveError("AUTH_FAILED", "Yalnızca drive.appdata yedek izni kabul edilir.");
  }

  const resolvedStamp = options?.beforeExchange?.() ?? options?.expectedStamp;
  return exchangeAuthorizationCode(code, now, {
    codeVerifier: session.codeVerifier,
    redirectUri: session.redirectUri,
  }, resolvedStamp);
}
