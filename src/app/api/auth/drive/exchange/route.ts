import { type NextRequest } from "next/server";
import { assertSameOriginRequest, isAllowedOrigin } from "@/core/security/originGuard";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";
import { isStrictDriveAppDataScope } from "@/lib/backup/googleDriveScope";
import {
  DRIVE_REFRESH_COOKIE_NAME,
  GOOGLE_OAUTH_TIMEOUT_MS,
  clearDriveRefreshCookie,
  decryptDriveRefreshToken,
  driveAuthJsonResponse,
  encryptDriveRefreshToken,
  getDriveOAuthServerConfig,
  isGoogleOAuthTimeoutError,
  setDriveRefreshCookie,
} from "@/lib/backup/driveOAuthCookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const MAX_EXCHANGE_BODY_BYTES = 8_192;
const DRIVE_AUTH_RATE_LIMIT = 30;
const DRIVE_AUTH_RATE_WINDOW_MS = 60_000;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;
const ALLOWED_REDIRECT_PATH = "/ayarlar";

interface GoogleTokenEndpointResponse {
  access_token?: string;
  expires_in?: number | string;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

function resolveRedirectUri(raw: unknown, requestUrl: string): string | null {
  if (raw === undefined || raw === null || raw === "") {
    return "postmessage";
  }
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === "postmessage") {
    return "postmessage";
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.pathname !== ALLOWED_REDIRECT_PATH ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return null;
    }
    return isAllowedOrigin(parsed.origin, requestUrl) ? `${parsed.origin}${ALLOWED_REDIRECT_PATH}` : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const originRejection = assertSameOriginRequest(request);
  if (originRejection) {
    return originRejection;
  }

  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `drive-auth:exchange:${ip}`,
    limit: DRIVE_AUTH_RATE_LIMIT,
    windowMs: DRIVE_AUTH_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return buildRateLimitResponse(rate.retryAfterSeconds);
  }

  const config = getDriveOAuthServerConfig();
  if (!config.configured) {
    return driveAuthJsonResponse(
      {
        code: "OAUTH_SERVER_NOT_CONFIGURED",
        message:
          "Google Drive sunucu OAuth yapılandırması eksik. Cihaza dosya yedeğini (.json) kullanabilirsiniz.",
      },
      503,
    );
  }

  let body: { code?: unknown; codeVerifier?: unknown; redirectUri?: unknown } | null = null;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_EXCHANGE_BODY_BYTES) {
      return driveAuthJsonResponse(
        { code: "PAYLOAD_TOO_LARGE", message: "Yetkilendirme isteği izin verilen boyutu aşıyor." },
        413,
      );
    }
    body = JSON.parse(rawText) as { code?: unknown; codeVerifier?: unknown; redirectUri?: unknown };
  } catch {
    return driveAuthJsonResponse(
      { code: "INVALID_REQUEST", message: "Geçersiz istek gövdesi." },
      400,
    );
  }

  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (code.length < 4 || code.length > 4096) {
    return driveAuthJsonResponse(
      { code: "INVALID_CODE", message: "Geçersiz Google yetkilendirme kodu." },
      400,
    );
  }

  const redirectUri = resolveRedirectUri(body?.redirectUri, request.url);
  if (!redirectUri) {
    return driveAuthJsonResponse(
      { code: "INVALID_REDIRECT_URI", message: "Geçersiz yönlendirme adresi." },
      400,
    );
  }

  let codeVerifier: string | null = null;
  if (body?.codeVerifier !== undefined && body?.codeVerifier !== null && body?.codeVerifier !== "") {
    if (typeof body.codeVerifier !== "string" || !PKCE_VERIFIER_PATTERN.test(body.codeVerifier.trim())) {
      return driveAuthJsonResponse(
        { code: "INVALID_CODE_VERIFIER", message: "Geçersiz PKCE doğrulama kodu." },
        400,
      );
    }
    codeVerifier = body.codeVerifier.trim();
  }

  const tokenParams = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (codeVerifier) {
    tokenParams.set("code_verifier", codeVerifier);
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams.toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(GOOGLE_OAUTH_TIMEOUT_MS),
    });
  } catch (error) {
    if (isGoogleOAuthTimeoutError(error)) {
      return driveAuthJsonResponse(
        { code: "UPSTREAM_TIMEOUT", message: "Google yetkilendirme sunucusu zaman aşımına uğradı." },
        504,
      );
    }
    return driveAuthJsonResponse(
      { code: "UPSTREAM_NETWORK_ERROR", message: "Google yetkilendirme sunucusuna ulaşılamadı." },
      502,
    );
  }

  const data = (await upstreamRes.json().catch(() => null)) as GoogleTokenEndpointResponse | null;
  if (!upstreamRes.ok || !data?.access_token) {
    const isInvalidGrant = data?.error === "invalid_grant";
    return driveAuthJsonResponse(
      {
        code: isInvalidGrant ? "REAUTH_REQUIRED" : "TOKEN_EXCHANGE_FAILED",
        message: isInvalidGrant
          ? "Google yetkilendirme kodunun süresi dolmuş. Lütfen yeniden bağlanın."
          : "Google yetkilendirme takası tamamlanamadı.",
      },
      isInvalidGrant ? 401 : 502,
    );
  }

  if (data.scope && !isStrictDriveAppDataScope(data.scope)) {
    const rejected = driveAuthJsonResponse(
      { code: "INSUFFICIENT_SCOPE", message: "Yalnızca drive.appdata yedek izni kabul edilir." },
      403,
    );
    clearDriveRefreshCookie(rejected);
    return rejected;
  }

  const expiresInRaw = Number(data.expires_in);
  const expiresIn = Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? expiresInRaw : 3600;
  const refreshToken = typeof data.refresh_token === "string" ? data.refresh_token.trim() : "";

  const existingCookie = request.cookies.get(DRIVE_REFRESH_COOKIE_NAME)?.value;
  const hasExistingValidCookie =
    !refreshToken && decryptDriveRefreshToken(existingCookie, config.cookieKey) !== null;
  const hasRefreshCookie = refreshToken.length > 0 || hasExistingValidCookie;

  const response = driveAuthJsonResponse(
    {
      accessToken: data.access_token,
      expiresIn,
      hasRefreshCookie,
    },
    200,
  );

  if (refreshToken.length > 0) {
    const encrypted = encryptDriveRefreshToken(refreshToken, config.cookieKey);
    setDriveRefreshCookie(response, encrypted);
  }

  return response;
}
