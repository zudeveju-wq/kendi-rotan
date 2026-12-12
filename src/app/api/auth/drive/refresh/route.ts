import { type NextRequest } from "next/server";
import { assertSameOriginRequest } from "@/core/security/originGuard";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";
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
import { isStrictDriveAppDataScope } from "@/lib/backup/googleDriveScope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const DRIVE_AUTH_RATE_LIMIT = 30;
const DRIVE_AUTH_RATE_WINDOW_MS = 60_000;

interface GoogleRefreshResponse {
  access_token?: string;
  expires_in?: number | string;
  refresh_token?: string;
  scope?: string;
  error?: string;
}

export async function POST(request: NextRequest) {
  const originRejection = assertSameOriginRequest(request);
  if (originRejection) {
    return originRejection;
  }

  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `drive-auth:refresh:${ip}`,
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

  const rawCookie = request.cookies.get(DRIVE_REFRESH_COOKIE_NAME)?.value;
  if (!rawCookie) {
    return driveAuthJsonResponse(
      {
        code: "REAUTH_REQUIRED",
        message: "Google Drive oturumu bulunamadı. Lütfen yeniden bağlanın.",
      },
      401,
    );
  }

  const refreshToken = decryptDriveRefreshToken(rawCookie, config.cookieKey);
  if (!refreshToken) {
    const res = driveAuthJsonResponse(
      {
        code: "REAUTH_REQUIRED",
        message: "Google Drive oturum çerezi geçersiz. Lütfen yeniden bağlanın.",
      },
      401,
    );
    clearDriveRefreshCookie(res);
    return res;
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(GOOGLE_OAUTH_TIMEOUT_MS),
    });
  } catch (error) {
    if (isGoogleOAuthTimeoutError(error)) {
      return driveAuthJsonResponse(
        {
          code: "UPSTREAM_TIMEOUT",
          message: "Google oturum yenileme sunucusu zaman aşımına uğradı.",
        },
        504,
      );
    }
    return driveAuthJsonResponse(
      {
        code: "UPSTREAM_NETWORK_ERROR",
        message: "Google oturum yenileme sunucusuna ulaşılamadı.",
      },
      502,
    );
  }

  const data = (await upstreamRes.json().catch(() => null)) as GoogleRefreshResponse | null;
  if (!upstreamRes.ok || !data?.access_token) {
    const isRevoked =
      data?.error === "invalid_grant" ||
      data?.error === "unauthorized_client";
    if (isRevoked) {
      const res = driveAuthJsonResponse(
        {
          code: "REAUTH_REQUIRED",
          message: "Google Drive oturumu iptal edilmiş veya süresi dolmuş. Lütfen yeniden bağlanın.",
        },
        401,
      );
      clearDriveRefreshCookie(res);
      return res;
    }
    return driveAuthJsonResponse(
      {
        code: "REFRESH_FAILED",
        message: "Google Drive oturumu yenilenemedi.",
      },
      502,
    );
  }

  if (data.scope && !isStrictDriveAppDataScope(data.scope)) {
    const res = driveAuthJsonResponse(
      { code: "INSUFFICIENT_SCOPE", message: "Yalnızca drive.appdata yedek izni kabul edilir." },
      403,
    );
    clearDriveRefreshCookie(res);
    return res;
  }

  const expiresInRaw = Number(data.expires_in);
  const expiresIn = Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? expiresInRaw : 3600;
  const response = driveAuthJsonResponse(
    {
      accessToken: data.access_token,
      expiresIn,
      hasRefreshCookie: true,
    },
    200,
  );

  const rotatedRefresh = typeof data.refresh_token === "string" ? data.refresh_token.trim() : "";
  if (rotatedRefresh.length > 0) {
    setDriveRefreshCookie(response, encryptDriveRefreshToken(rotatedRefresh, config.cookieKey));
  }

  return response;
}
