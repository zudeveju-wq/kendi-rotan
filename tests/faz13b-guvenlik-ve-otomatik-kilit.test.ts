import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_VAULT_AUTOLOCK_MINUTES,
  VAULT_AUTOLOCK_STORAGE_KEY,
  getRemainingAutoLockMs,
  getVaultAutoLockDurationMs,
  isAutoLockExpired,
  readVaultAutoLockMinutes,
  shouldLockOnVisibilityReturn,
  writeVaultAutoLockMinutes,
} from "@/components/privacy/vaultAutoLock";
import {
  API_CONTENT_SECURITY_POLICY,
  buildContentSecurityPolicy,
  isHttpsOrigin,
} from "@/core/security/csp";

const ROOT = path.resolve(__dirname, "..");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Faz 13B — CSP, Güvenlik Başlıkları ve Otomatik Kasa Kilidi", () => {
  it("buildContentSecurityPolicy üretim, geliştirme, HTTPS ve localhost çıktıları doğrudur", () => {
    const prodHttps = buildContentSecurityPolicy({
      nonce: "abc123XYZ+==",
      isDev: false,
      isHttps: true,
    });
    expect(prodHttps).toContain("default-src 'self'");
    expect(prodHttps).toContain("base-uri 'self'");
    expect(prodHttps).toContain("form-action 'self'");
    expect(prodHttps).toContain("frame-ancestors 'none'");
    expect(prodHttps).toContain("object-src 'none'");
    expect(prodHttps).toContain("script-src 'self' 'nonce-abc123XYZ+==' 'strict-dynamic'");
    expect(prodHttps).not.toContain("'unsafe-eval'");
    expect(prodHttps).toContain("style-src 'self' 'unsafe-inline'");
    expect(prodHttps).toContain("img-src 'self' data: blob:");
    expect(prodHttps).toContain("font-src 'self' data:");
    expect(prodHttps).toContain("connect-src 'self' wss://stream.binance.com:9443");
    expect(prodHttps).toContain("worker-src 'self'");
    expect(prodHttps).toContain("manifest-src 'self'");
    expect(prodHttps).toContain("upgrade-insecure-requests");

    const prodLocalhost = buildContentSecurityPolicy({
      nonce: "localNonce1",
      isDev: false,
      isHttps: false,
    });
    expect(prodLocalhost).not.toContain("upgrade-insecure-requests");
    expect(prodLocalhost).not.toContain("'unsafe-eval'");

    const devPolicy = buildContentSecurityPolicy({
      nonce: "devNonce1",
      isDev: true,
      isHttps: false,
    });
    expect(devPolicy).toContain("'unsafe-eval'");
    expect(devPolicy).not.toContain("upgrade-insecure-requests");

    expect(API_CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
  });

  it("isHttpsOrigin yerel sunucularda false, gerçek HTTPS üretim ortamında true döner", () => {
    expect(isHttpsOrigin("http://127.0.0.1:3100/")).toBe(false);
    expect(isHttpsOrigin("https://127.0.0.1:3100/", "https")).toBe(false);
    expect(isHttpsOrigin("http://localhost:3000/", "https")).toBe(false);
    expect(isHttpsOrigin("https://localhost:3000/")).toBe(false);
    expect(isHttpsOrigin("https://kendirotan.app/")).toBe(true);
    expect(isHttpsOrigin("http://kendirotan.app/", "https")).toBe(true);
    expect(isHttpsOrigin("http://kendirotan.app/", "http")).toBe(false);
  });

  it("next.config.ts tüm zorunlu güvenlik başlıklarını barındırır", () => {
    const nextConfig = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    expect(nextConfig).toContain("X-Content-Type-Options");
    expect(nextConfig).toContain("nosniff");
    expect(nextConfig).toContain("Referrer-Policy");
    expect(nextConfig).toContain("strict-origin-when-cross-origin");
    expect(nextConfig).toContain("Permissions-Policy");
    expect(nextConfig).toContain("camera=(), microphone=(), geolocation=()");
    expect(nextConfig).toContain("Strict-Transport-Security");
    expect(nextConfig).toContain("max-age=63072000; includeSubDomains; preload");
    expect(nextConfig).toContain("X-Frame-Options");
    expect(nextConfig).toContain("DENY");
    expect(nextConfig).toContain("Cross-Origin-Opener-Policy");
    expect(nextConfig).toContain("same-origin");
  });

  it("otomatik kasa kilidi tercihi okuma/yazma ve geçersiz değer güvenliği doğru çalışır", () => {
    const mem = new Map<string, string>();
    const getItem = (k: string) => mem.get(k) ?? null;
    const setItem = (k: string, v: string) => {
      mem.set(k, v);
    };

    expect(readVaultAutoLockMinutes(getItem)).toBe(DEFAULT_VAULT_AUTOLOCK_MINUTES);

    writeVaultAutoLockMinutes(5, setItem);
    expect(mem.get(VAULT_AUTOLOCK_STORAGE_KEY)).toBe("5");
    expect(readVaultAutoLockMinutes(getItem)).toBe(5);

    writeVaultAutoLockMinutes(0, setItem);
    expect(readVaultAutoLockMinutes(getItem)).toBe(0);
    expect(getVaultAutoLockDurationMs(0)).toBeNull();

    mem.set(VAULT_AUTOLOCK_STORAGE_KEY, "999");
    expect(readVaultAutoLockMinutes(getItem)).toBe(15);

    mem.set(VAULT_AUTOLOCK_STORAGE_KEY, "gecersiz");
    expect(readVaultAutoLockMinutes(getItem)).toBe(15);
  });

  it("hareketsizlik süresi aşımı ve arka plan (hidden -> visible) geçişi fake timers ile doğru hesaplanır", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T10:00:00.000Z"));

    const startMs = Date.now();
    expect(isAutoLockExpired(startMs, Date.now(), 5)).toBe(false);

    vi.advanceTimersByTime(4 * 60 * 1000 + 59 * 1000);
    expect(isAutoLockExpired(startMs, Date.now(), 5)).toBe(false);
    expect(getRemainingAutoLockMs(startMs, Date.now(), 5)).toBe(1000);

    vi.advanceTimersByTime(1000);
    expect(isAutoLockExpired(startMs, Date.now(), 5)).toBe(true);
    expect(isAutoLockExpired(startMs, Date.now(), 0)).toBe(false);

    // Arka plan (hidden -> visible) tolerans penceresi testi
    const hiddenAt = Date.now();
    const recentActivity = hiddenAt;
    vi.advanceTimersByTime(14 * 60 * 1000);
    expect(shouldLockOnVisibilityReturn(hiddenAt, recentActivity, Date.now(), 15)).toBe(false);

    vi.advanceTimersByTime(60 * 1000);
    expect(shouldLockOnVisibilityReturn(hiddenAt, recentActivity, Date.now(), 15)).toBe(true);
    expect(shouldLockOnVisibilityReturn(hiddenAt, recentActivity, Date.now(), 0)).toBe(false);
  });
});
