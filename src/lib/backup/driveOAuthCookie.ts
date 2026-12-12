import crypto from "node:crypto";
import { NextResponse } from "next/server";

export const DRIVE_REFRESH_COOKIE_NAME = "kr_drive_rt" as const;
export const DRIVE_REFRESH_COOKIE_PATH = "/api/auth/drive" as const;
export const DRIVE_REFRESH_COOKIE_MAX_AGE = 15552000; // 180 gun (saniye)
export const GOOGLE_OAUTH_TIMEOUT_MS = 10_000;
const COOKIE_FORMAT_VERSION = "v1";
const COOKIE_AAD = Buffer.from("kr-drive-rt-v1", "utf8");
const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

export interface DriveOAuthServerConfig {
  configured: true;
  clientId: string;
  clientSecret: string;
  cookieKey: Buffer;
}

export interface DriveOAuthServerConfigMissing {
  configured: false;
  missing: string[];
}

export type DriveOAuthServerConfigResult =
  | DriveOAuthServerConfig
  | DriveOAuthServerConfigMissing;

/**
 * DRIVE_TOKEN_COOKIE_SECRET ortam degiskeninden tam 32-byte AES-256 anahtari cozer.
 * Desteklenen formatlar: 64 haneli hex, base64/base64url (32 byte), ham 32-byte UTF-8.
 */
export function parseDriveCookieSecretKey(raw: string | undefined): Buffer | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, "hex");
    return buf.length === AES_KEY_BYTES ? buf : null;
  }
  if (/^[A-Za-z0-9+/_-]{43,44}={0,2}$/.test(trimmed)) {
    const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const buf = Buffer.from(padded, "base64");
    if (buf.length === AES_KEY_BYTES) {
      return buf;
    }
  }
  const utf8Buf = Buffer.from(trimmed, "utf8");
  if (utf8Buf.length === AES_KEY_BYTES) {
    return utf8Buf;
  }
  return null;
}

export function getDriveOAuthServerConfig(
  env: Record<string, string | undefined> = process.env,
): DriveOAuthServerConfigResult {
  const missing: string[] = [];
  const clientId = env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? "";
  const cookieKey = parseDriveCookieSecretKey(env.DRIVE_TOKEN_COOKIE_SECRET);

  if (!clientId) missing.push("NEXT_PUBLIC_GOOGLE_CLIENT_ID");
  if (!clientSecret) missing.push("GOOGLE_OAUTH_CLIENT_SECRET");
  if (!cookieKey) missing.push("DRIVE_TOKEN_COOKIE_SECRET");

  if (missing.length > 0 || !cookieKey) {
    return { configured: false, missing };
  }
  return { configured: true, clientId, clientSecret, cookieKey };
}

/**
 * Refresh token'i durumsuz AES-256-GCM zarfina sifreli olarak kodlar.
 * Format: v1.<iv_b64url>.<tag_b64url>.<ciphertext_b64url>
 */
export function encryptDriveRefreshToken(refreshToken: string, key: Buffer): string {
  if (typeof refreshToken !== "string" || refreshToken.trim() === "") {
    throw new Error("Geçersiz refresh token.");
  }
  if (!Buffer.isBuffer(key) || key.length !== AES_KEY_BYTES) {
    throw new Error("DRIVE_TOKEN_COOKIE_SECRET 32 bayt olmalıdır.");
  }
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(COOKIE_AAD);
  const encrypted = Buffer.concat([cipher.update(refreshToken, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    COOKIE_FORMAT_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

/**
 * Sifreli kr_drive_rt cerezini dogrular ve cozer.
 * Bozuk, kurcalanmis veya yanlis anahtarli cerezlerde null dondurur (asla ham hata sizdirmaz).
 */
export function decryptDriveRefreshToken(cookieValue: string | undefined, key: Buffer): string | null {
  if (typeof cookieValue !== "string" || !cookieValue.trim()) {
    return null;
  }
  if (!Buffer.isBuffer(key) || key.length !== AES_KEY_BYTES) {
    return null;
  }
  const parts = cookieValue.trim().split(".");
  if (parts.length !== 4 || parts[0] !== COOKIE_FORMAT_VERSION) {
    return null;
  }
  try {
    const iv = Buffer.from(parts[1]!, "base64url");
    const tag = Buffer.from(parts[2]!, "base64url");
    const ciphertext = Buffer.from(parts[3]!, "base64url");
    if (iv.length !== GCM_IV_BYTES || tag.length !== GCM_TAG_BYTES || ciphertext.length === 0) {
      return null;
    }
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(COOKIE_AAD);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return decrypted.trim() ? decrypted : null;
  } catch {
    return null;
  }
}

export function setDriveRefreshCookie(response: NextResponse, encryptedValue: string): void {
  response.cookies.set(DRIVE_REFRESH_COOKIE_NAME, encryptedValue, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: DRIVE_REFRESH_COOKIE_PATH,
    maxAge: DRIVE_REFRESH_COOKIE_MAX_AGE,
  });
}

export function clearDriveRefreshCookie(response: NextResponse): void {
  response.cookies.set(DRIVE_REFRESH_COOKIE_NAME, "", {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: DRIVE_REFRESH_COOKIE_PATH,
    maxAge: 0,
  });
}

export function isGoogleOAuthTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "TimeoutError" || error.name === "AbortError";
}

export function driveAuthJsonResponse(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
    },
  });
}
