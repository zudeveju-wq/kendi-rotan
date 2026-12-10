import { type NextRequest } from "next/server";
import {
  DRIVE_REFRESH_COOKIE_NAME,
  clearDriveRefreshCookie,
  decryptDriveRefreshToken,
  driveAuthJsonResponse,
  parseDriveCookieSecretKey,
} from "@/lib/backup/driveOAuthCookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";

export async function POST(request: NextRequest) {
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
