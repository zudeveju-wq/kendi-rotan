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
  parseDriveCookieSecretKey,
} from "@/lib/backup/driveOAuthCookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const DRIVE_AUTH_RATE_LIMIT = 30;
const DRIVE_AUTH_RATE_WINDOW_MS = 60_000;

export async function POST(request: NextRequest) {
  const originRejection = assertSameOriginRequest(request);
  if (originRejection) {
    return originRejection;
  }

  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `drive-auth:disconnect:${ip}`,
    limit: DRIVE_AUTH_RATE_LIMIT,
    windowMs: DRIVE_AUTH_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return buildRateLimitResponse(rate.retryAfterSeconds);
  }

  const rawCookie = request.cookies.get(DRIVE_REFRESH_COOKIE_NAME)?.value;
  const cookieKey = parseDriveCookieSecretKey(process.env.DRIVE_TOKEN_COOKIE_SECRET);

  if (rawCookie && cookieKey) {
    const refreshToken = decryptDriveRefreshToken(rawCookie, cookieKey);
    if (refreshToken) {
      try {
        await fetch(GOOGLE_REVOKE_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: refreshToken }).toString(),
          cache: "no-store",
          signal: AbortSignal.timeout(GOOGLE_OAUTH_TIMEOUT_MS),
        });
      } catch {
        // Best-effort iptal: ag hatasinda dahi yerel cerez temizlenir.
      }
    }
  }

  const response = driveAuthJsonResponse({ disconnected: true }, 200);
  clearDriveRefreshCookie(response);
  return response;
}
