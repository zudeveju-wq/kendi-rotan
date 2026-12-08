export interface ContentSecurityPolicyOptions {
  nonce: string;
  isDev: boolean;
  isHttps: boolean;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

export const API_CONTENT_SECURITY_POLICY =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/**
 * Istegin gercek bir HTTPS uretim origin'i uzerinden gelip gelmedigini belirler.
 * Yerel gelistirme ve Playwright (localhost / 127.0.0.1) ortamlarinda daima false doner.
 */
export function isHttpsOrigin(urlString: string, forwardedProto?: string | null): boolean {
  try {
    const parsed = new URL(urlString);
    const hostname = parsed.hostname.toLowerCase();
    if (LOCAL_HOSTNAMES.has(hostname) || hostname.endsWith(".local")) {
      return false;
    }
    const protoFromHeader = forwardedProto?.split(",")[0]?.trim().toLowerCase();
    if (protoFromHeader) {
      return protoFromHeader === "https";
    }
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Nonce tabanli, sifir dis izleyici ve Strict-Dynamic destekli Content-Security-Policy basligi uretir.
 */
export function buildContentSecurityPolicy({
  nonce,
  isDev,
  isHttps,
}: ContentSecurityPolicyOptions): string {
  const safeNonce = nonce.replace(/[^A-Za-z0-9+/=_-]/g, "");
  const scriptSrcParts = [
    "'self'",
    `'nonce-${safeNonce}'`,
    "'strict-dynamic'",
    "https://accounts.google.com",
  ];
  if (isDev) {
    scriptSrcParts.push("'unsafe-eval'");
  }

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src https://accounts.google.com",
    "object-src 'none'",
    `script-src ${scriptSrcParts.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' wss://stream.binance.com:9443 https://data-api.binance.vision https://accounts.google.com https://www.googleapis.com https://oauth2.googleapis.com",
    "worker-src 'self'",
    "manifest-src 'self'",
  ];

  if (isHttps) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}
