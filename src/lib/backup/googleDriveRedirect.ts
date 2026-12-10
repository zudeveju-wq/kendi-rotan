import {
  DRIVE_APPDATA_SCOPE,
  GoogleDriveError,
  requireGoogleClientId,
  storeGoogleDriveToken,
} from "./googleDriveAuth";

const OAUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const REDIRECT_PATH = "/ayarlar";
const STATE_STORAGE_KEY = "kendi_rotan_oauth_state";
const STATE_TTL_MS = 10 * 60 * 1000;

export function generateOAuthState(): string {
  if (!globalThis.crypto?.getRandomValues) {
    throw new GoogleDriveError(
      "AUTH_FAILED",
      "Güvenli rastgele sayı üreteci bulunamadı; oturum açılamadı.",
    );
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

export function buildRedirectAuthUrl(
  origin: string,
  state: string,
  prompt: string = "select_account consent",
): string {
  const effectivePrompt = prompt.trim().length > 0 ? prompt.trim() : "select_account consent";
  const params = new URLSearchParams({
    client_id: requireGoogleClientId(),
    redirect_uri: `${origin}${REDIRECT_PATH}`,
    response_type: "token",
    scope: DRIVE_APPDATA_SCOPE,
    state,
    include_granted_scopes: "false",
    prompt: effectivePrompt,
  });
  return `${OAUTH_ENDPOINT}?${params.toString()}`;
}

/** Kisa omurlu state'i sessionStorage'a yazip Google'a yonlendirir. */
export function startRedirectAuth(now: number = Date.now(), prompt?: string): void {
  const storage = safeSessionStorage();
  if (!storage || typeof window === "undefined") {
    throw new GoogleDriveError("AUTH_FAILED", "Bu ortamda Google yönlendirmeli oturum açılamıyor.");
  }
  const state = generateOAuthState();
  const url = buildRedirectAuthUrl(window.location.origin, state, prompt);
  storage.setItem(STATE_STORAGE_KEY, JSON.stringify({ state, createdAt: now }));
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

function consumeStoredState(now: number): string | null {
  const storage = safeSessionStorage();
  if (!storage) return null;
  const raw = storage.getItem(STATE_STORAGE_KEY);
  storage.removeItem(STATE_STORAGE_KEY);
  if (!raw) return null;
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

function scrubUrlFragment(): void {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
}

/** /ayarlar'a donuste URL fragment'ini isler. State dogrulanmazsa token reddedilir. */
export function handleRedirectAuthCallback(hash: string, now: number = Date.now()): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const returnedState = params.get("state");
  const accessToken = params.get("access_token");
  const oauthError = params.get("error");
  if (!accessToken && !oauthError) return null;

  scrubUrlFragment();
  if (!returnedState) {
    if (oauthError) {
      throw new GoogleDriveError(
        "AUTH_FAILED",
        "Google yetkilendirmesi reddedildi veya tamamlanamadı.",
      );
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
  storeGoogleDriveToken(accessToken, Number(params.get("expires_in")), now);
  return accessToken;
}
