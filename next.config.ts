import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "no-referrer",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin-allow-popups",
  },
];

function resolveBuildId(): string {
  const raw =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    process.env.NEXT_PUBLIC_BUILD_ID ||
    "";
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 12);
  return cleaned || "dev";
}

const NO_CACHE_SW_HEADERS = [
  {
    key: "Cache-Control",
    value: "no-cache, no-store, must-revalidate",
  },
];

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_BUILD_ID: resolveBuildId(),
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        source: "/",
        headers: NO_CACHE_SW_HEADERS,
      },
      {
        source: "/ayarlar",
        headers: NO_CACHE_SW_HEADERS,
      },
      {
        source: "/sw.js",
        headers: NO_CACHE_SW_HEADERS,
      },
      {
        source: "/manifest.webmanifest",
        headers: NO_CACHE_SW_HEADERS,
      },
      {
        source: "/api/auth/drive/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
