import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import {
  API_CONTENT_SECURITY_POLICY,
  buildContentSecurityPolicy,
} from "@/core/security/csp";
import { middleware } from "@/middleware";

function parseDirectives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const rawPart of csp.split(";")) {
    const trimmed = rawPart.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    if (name) {
      map.set(name, values);
    }
  }
  return map;
}

describe("CSP — Google Identity Services ve Google Drive appDataFolder En Dar İzinleri", () => {
  it("yalnızca gerekli Google origin'lerini doğru direktiflere ekler ve nonce/strict-dynamic yapısını korur", () => {
    const csp = buildContentSecurityPolicy({
      nonce: "NonceTest123==",
      isDev: false,
      isHttps: true,
    });
    const directives = parseDirectives(csp);

    const scriptSrc = directives.get("script-src") ?? [];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).toContain("'nonce-NonceTest123=='");
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).toContain("https://accounts.google.com");
    expect(scriptSrc).not.toContain("'unsafe-eval'");

    const connectSrc = directives.get("connect-src") ?? [];
    expect(connectSrc).toContain("'self'");
    expect(connectSrc).toContain("wss://stream.binance.com:9443");
    expect(connectSrc).toContain("https://data-api.binance.vision");
    expect(connectSrc).toContain("https://accounts.google.com");
    expect(connectSrc).toContain("https://www.googleapis.com");
    expect(connectSrc).toContain("https://oauth2.googleapis.com");

    const frameSrc = directives.get("frame-src") ?? [];
    expect(frameSrc).toEqual(["https://accounts.google.com"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
  });

  it("geniş joker (* veya *.google.com / *.googleapis.com) ve gereksiz host sızıntısı içermez", () => {
    const prod = buildContentSecurityPolicy({
      nonce: "StrictNonce99",
      isDev: false,
      isHttps: true,
    });
    const dev = buildContentSecurityPolicy({
      nonce: "StrictNonce99",
      isDev: true,
      isHttps: false,
    });

    for (const policy of [prod, dev, API_CONTENT_SECURITY_POLICY]) {
      expect(policy).not.toContain("*");
      expect(policy).not.toContain("*.google.com");
      expect(policy).not.toContain("*.googleapis.com");
      expect(policy).not.toContain("google-analytics");
      expect(policy).not.toContain("googletagmanager");
    }

    expect(API_CONTENT_SECURITY_POLICY).toBe(
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
  });

  it("HTML sayfa yanıtlarında Google OAuth popup iletişimi için COOP same-origin-allow-popups başlığını ekler", () => {
    const htmlRes = middleware(new NextRequest("https://kendirotan.app/ayarlar"));
    expect(htmlRes.headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin-allow-popups");
    expect(htmlRes.headers.get("Cross-Origin-Embedder-Policy")).toBeNull();

    const apiRes = middleware(new NextRequest("https://kendirotan.app/api/health"));
    expect(apiRes.headers.get("Content-Security-Policy")).toBe(API_CONTENT_SECURITY_POLICY);

    const nextConfigSrc = fs.readFileSync(path.resolve(__dirname, "..", "next.config.ts"), "utf8");
    expect(nextConfigSrc).toContain("Cross-Origin-Opener-Policy");
    expect(nextConfigSrc).toContain("same-origin-allow-popups");
    expect(nextConfigSrc).not.toContain("require-corp");
  });
});
