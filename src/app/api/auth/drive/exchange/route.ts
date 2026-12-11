import { type NextRequest } from "next/server";
import { assertSameOriginRequest } from "@/core/security/originGuard";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";
import { DRIVE_APPDATA_SCOPE } from "@/lib/backup/googleDriveAuth";
import {
  DRIVE_REFRESH_COOKIE_NAME,
  decryptDriveRefreshToken,
  driveAuthJsonResponse,
  encryptDriveRefreshToken,
  getDriveOAuthServerConfig,
  setDriveRefreshCookie,
} from "@/lib/backup/driveOAuthCookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const MAX_EXCHANGE_BODY_BYTES = 8_192;
const DRIVE_AUTH_RATE_LIMIT = 30;
const DRIVE_AUTH_RATE_WINDOW_MS = 60_000;
const GOOGLE_DRIVE_SCOPE_PREFIX = /^https:\/\/www\.googleapis\.com\/auth\/drive(?:\.|$)/i;

interface GoogleTokenEndpointResponse {
  access_token?: string;
  expires_in?: number | string;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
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

  let body: { code?: unknown } | null = null;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_EXCHANGE_BODY_BYTES) {
      return driveAuthJsonResponse(
        { code: "PAYLOAD_TOO_LARGE", message: "Yetkilendirme isteği izin verilen boyutu aşıyor." },
        413,
      );
    }
    body = JSON.parse(rawText) as { code?: unknown };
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

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: "postmessage",
        grant_type: "authorization_code",
      }).toString(),
      cache: "no-store",
    });
  } catch {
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

  if (data.scope) {
    const grantedScopes = data.scope.split(/\s+/).filter(Boolean);
    const hasAppDataScope = grantedScopes.includes(DRIVE_APPDATA_SCOPE);
    const hasOverbroadDriveScope = grantedScopes.some(
      (scope) => GOOGLE_DRIVE_SCOPE_PREFIX.test(scope) && scope !== DRIVE_APPDATA_SCOPE,
    );
    if (!hasAppDataScope || hasOverbroadDriveScope) {
      return driveAuthJsonResponse(
        { code: "INSUFFICIENT_SCOPE", message: "Yalnızca drive.appdata yedek izni kabul edilir." },
        403,
      );
    }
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
