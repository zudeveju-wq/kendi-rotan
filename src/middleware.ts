import { NextResponse, type NextRequest } from "next/server";
import {
  API_CONTENT_SECURITY_POLICY,
  buildContentSecurityPolicy,
  isHttpsOrigin,
} from "@/core/security/csp";

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    const apiResponse = NextResponse.next();
    apiResponse.headers.set("Content-Security-Policy", API_CONTENT_SECURITY_POLICY);
    apiResponse.headers.set("X-Content-Type-Options", "nosniff");
    apiResponse.headers.set("Referrer-Policy", "no-referrer");
    apiResponse.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    return apiResponse;
  }

  const nonce = generateNonce();
  const isDev = process.env.NODE_ENV !== "production";
  const isHttps = isHttpsOrigin(request.url, request.headers.get("x-forwarded-proto"));
  const csp = buildContentSecurityPolicy({ nonce, isDev, isHttps });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  return response;
}

export const config = {
  matcher: [
    {
      source:
        "/((?!_next/static|_next/image|icons/|sw\\.js|apple-touch-icon\\.png|\\.well-known/|favicon\\.ico|manifest\\.webmanifest).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
