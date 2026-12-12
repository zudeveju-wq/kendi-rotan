// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as disconnectPost } from "@/app/api/auth/drive/disconnect/route";
import { POST as exchangePost } from "@/app/api/auth/drive/exchange/route";
import { POST as refreshPost } from "@/app/api/auth/drive/refresh/route";
import { POST as statsPost } from "@/app/api/stats/anonymous/route";
import type { Argon2idParams } from "@/core/crypto";
import {
  BLACK_BOX_STORAGE_KEY,
  buildMaskedDiagnosticSummary,
  readBlackBoxEvents,
  recordBlackBoxEvent,
} from "@/core/observability/blackBox";
import { API_CONTENT_SECURITY_POLICY, buildContentSecurityPolicy } from "@/core/security/csp";
import { resetRateLimitBucketsForTests } from "@/core/security/rateLimit";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";
import {
  createEncryptedDriveBackup,
  decryptEncryptedDriveBackup,
} from "@/lib/backup/encryptedDriveBackup";

const ROOT = path.resolve(__dirname, "..");
const FAST_KDF: Argon2idParams = {
  memoryKiB: 16_384,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

const NODE24_ACTION_SHAS: Record<string, string> = {
  "actions/checkout": "3d3c42e5aac5ba805825da76410c181273ba90b1",
  "actions/setup-node": "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce",
  "actions/setup-python": "6d4fd22b20465ccc0f7354476588e8df7c9ca0e0",
};

const DANGEROUS_UNICODE_PATTERN = /[\u202A-\u202E\u2066-\u2069\u200B-\u200D]/;

function makeNextPost(url: string, headers: Record<string, string>, body?: string): NextRequest {
  const req = new NextRequest(url, { method: "POST", headers, body });
  const raw = new Map<string, string>();
  req.headers.forEach((v, k) => raw.set(k.toLowerCase(), v));
  for (const [k, v] of Object.entries(headers)) {
    raw.set(k.toLowerCase(), v);
  }
  const origGet = req.headers.get.bind(req.headers);
  vi.spyOn(req.headers, "get").mockImplementation((name: string) => {
    const key = name.toLowerCase();
    return raw.has(key) ? raw.get(key)! : origGet(name);
  });
  return req;
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
}

function collectSourceFiles(targetDir: string, out: string[]): void {
  if (!fs.existsSync(targetDir)) return;
  for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "__pycache__" ||
      entry.name === ".git"
    ) {
      continue;
    }
    const full = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, out);
      continue;
    }
    if (/\.(ts|tsx|js|mjs|cjs|py|yml|yaml|ps1|sql|css)$/i.test(entry.name)) {
      out.push(full);
    }
  }
}

afterEach(() => {
  resetRateLimitBucketsForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Yayın Öncesi Güvenlik Regresyon Kapısı (Paket 11 / Madde 22)", () => {
  it("Origin + Referer eksik veya farklı origin'den gelen tüm mutation istekleri HTTP 403 döner", async () => {
    const routes = [
      {
        name: "exchange",
        url: "https://kendirotan.app/api/auth/drive/exchange",
        handler: exchangePost,
      },
      {
        name: "refresh",
        url: "https://kendirotan.app/api/auth/drive/refresh",
        handler: refreshPost,
      },
      {
        name: "disconnect",
        url: "https://kendirotan.app/api/auth/drive/disconnect",
        handler: disconnectPost,
      },
    ] as const;

    for (const route of routes) {
      const missingRes = await route.handler(
        makeNextPost(route.url, { "Content-Type": "application/json" }, "{}"),
      );
      expect(missingRes.status, `${route.name} missing origin`).toBe(403);

      const evilOriginRes = await route.handler(
        makeNextPost(
          route.url,
          { Origin: "https://attacker.example", "Content-Type": "application/json" },
          "{}",
        ),
      );
      expect(evilOriginRes.status, `${route.name} cross-origin`).toBe(403);

      const crossSiteRes = await route.handler(
        makeNextPost(
          route.url,
          {
            Origin: "https://kendirotan.app",
            "Sec-Fetch-Site": "cross-site",
            "Content-Type": "application/json",
          },
          "{}",
        ),
      );
      expect(crossSiteRes.status, `${route.name} sec-fetch-site`).toBe(403);
    }

    const statsMissing = await statsPost(
      new Request("https://kendirotan.app/api/stats/anonymous", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType: "app_open", platform: "web" }),
      }),
    );
    expect(statsMissing.status).toBe(403);

    const statsEvil = await statsPost(
      new Request("https://kendirotan.app/api/stats/anonymous", {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.10",
        },
        body: JSON.stringify({ eventType: "app_open", platform: "web" }),
      }),
    );
    expect(statsEvil.status).toBe(403);
  });

  it("aşırı büyük çok baytlı UTF-8 gövdeler HTTP 413, bilinmeyen enum/serbest metinli stats istekleri HTTP 400 döner", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "test-secret");
    vi.stubEnv("DRIVE_TOKEN_COOKIE_SECRET", "a".repeat(64));

    // UTF-8 byte uzunlugu > 2 KB (karakter sayisi < 2048 olsa bile)
    const multiByteStatsBody = JSON.stringify({
      eventType: "app_open",
      platform: "web",
      pad: "ğ".repeat(1200),
    });
    expect(multiByteStatsBody.length).toBeLessThan(2048);
    expect(Buffer.byteLength(multiByteStatsBody, "utf8")).toBeGreaterThan(2048);

    const stats413 = await statsPost(
      makeNextPost(
        "https://kendirotan.app/api/stats/anonymous",
        {
          Origin: "https://kendirotan.app",
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.20",
        },
        multiByteStatsBody,
      ),
    );
    expect(stats413.status).toBe(413);

    const exchangeBody = JSON.stringify({ code: "4/0A", pad: "ş".repeat(4500) });
    expect(Buffer.byteLength(exchangeBody, "utf8")).toBeGreaterThan(8192);
    const exchange413 = await exchangePost(
      makeNextPost(
        "https://kendirotan.app/api/auth/drive/exchange",
        {
          Origin: "https://kendirotan.app",
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.21",
        },
        exchangeBody,
      ),
    );
    expect(exchange413.status).toBe(413);

    const badEnumBodies = [
      { eventType: "arbitrary_free_text", platform: "web" },
      { errorCode: "DROP TABLE users", platform: "web" },
      { eventType: "app_open", platform: "web", note: "100000 TRY" },
      { eventType: "app_open", platform: "ios" },
    ];
    for (const [idx, badBody] of badEnumBodies.entries()) {
      const res = await statsPost(
        makeNextPost(
          "https://kendirotan.app/api/stats/anonymous",
          {
            Origin: "https://kendirotan.app",
            "Content-Type": "application/json",
            "x-forwarded-for": `198.51.100.${30 + idx}`,
          },
          JSON.stringify(badBody),
        ),
      );
      expect(res.status).toBe(400);
    }
  });

  it("bozuk SHA-256 checksum'lu veya yanlış parolalı E2EE yedek paketi reddedilir ve yerel veri bozulmaz", async () => {
    const localSnapshot = JSON.stringify({ holding: "THYAO.IS", quantity: "100" });
    const storage = createMemoryStorage();
    storage.setItem("kr_local_vault_guard", localSnapshot);

    const validPkg = await createEncryptedDriveBackup(makePayload(), "GucluParola12!", {
      kdfParams: FAST_KDF,
    });

    const corruptedPkg = {
      ...validPkg,
      integritySha256: "0".repeat(64),
    };

    await expect(
      decryptEncryptedDriveBackup(corruptedPkg, "GucluParola12!"),
    ).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH" });

    await expect(
      decryptEncryptedDriveBackup(validPkg, "YanlisParola12!"),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });

    expect(storage.getItem("kr_local_vault_guard")).toBe(localSnapshot);
  });

  it("Kara Kutu kayıt fonksiyonuna hassas/serbest metin ve \\r\\n verilse dahi allowlist dışında veri yazmaz", () => {
    const storage = createMemoryStorage();
    const maliciousInput = {
      code: "KR-DRV-01\r\nFAKE_ADMIN=true",
      module: "drive\r\ninjected",
      severity: "error\r\n",
      httpStatus: 401,
      note: "123456 TRY THYAO.IS",
      email: "gizli@example.com",
      token: "ya29.secret",
      amount: "999999",
    };

    recordBlackBoxEvent(maliciousInput as never, storage);

    const rawStored = storage.getItem(BLACK_BOX_STORAGE_KEY) ?? "";
    expect(rawStored).not.toContain("FAKE_ADMIN");
    expect(rawStored).not.toContain("123456 TRY");
    expect(rawStored).not.toContain("THYAO.IS");
    expect(rawStored).not.toContain("gizli@example.com");
    expect(rawStored).not.toContain("ya29.secret");
    expect(rawStored).not.toContain("999999");
    expect(rawStored).not.toMatch(/\\r|\\n/);

    const events = readBlackBoxEvents(storage);
    expect(events).toHaveLength(1);
    expect(events[0]?.code).toBe("KR-UNK-01");
    expect(events[0]?.httpStatus).toBe(401);
    expect(Object.keys(events[0]!).sort()).toEqual([
      "appVersion",
      "code",
      "httpStatus",
      "module",
      "platform",
      "severity",
      "ts",
    ]);

    const summary = buildMaskedDiagnosticSummary(10, storage);
    expect(summary).not.toContain("THYAO.IS");
    expect(summary).not.toContain("gizli@example.com");
  });

  it("tüm .github/workflows/*.yml dosyaları Node 24 40-karakter SHA ve permissions: contents: read kilidine sahiptir", () => {
    const wfDir = path.join(ROOT, ".github", "workflows");
    const files = fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/i.test(f));
    expect(files.length).toBeGreaterThanOrEqual(3);

    for (const file of files) {
      const content = fs.readFileSync(path.join(wfDir, file), "utf8");
      expect(content, `${file} permissions`).toMatch(/permissions:\s*\r?\n\s+contents:\s*read\b/);
      expect(content, `${file} no write perm`).not.toMatch(/:\s*write\b/i);

      const usesLines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^(?:-\s*)?uses:\s*/.test(line));
      expect(usesLines.length, `${file} uses count`).toBeGreaterThanOrEqual(2);

      for (const line of usesLines) {
        const match = line.match(/uses:\s*([\w.-]+\/[\w.-]+)@([0-9a-f]{40})(?:\s+#.*)?$/);
        expect(match, `${file} pinned SHA: ${line}`).not.toBeNull();
        const [, actionName, sha] = match!;
        if (NODE24_ACTION_SHAS[actionName]) {
          expect(sha, `${file} Node 24 SHA for ${actionName}`).toBe(NODE24_ACTION_SHAS[actionName]);
        }
      }
    }
  });

  it("CSP ve sw.js/manifest.webmanifest önbellek kilitleri aktif kalır", () => {
    const csp = buildContentSecurityPolicy({ nonce: "testnonce123", isDev: false, isHttps: true });
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("base-uri 'none'");

    const nextConfig = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    expect(nextConfig).toContain('source: "/sw.js"');
    expect(nextConfig).toContain('source: "/manifest.webmanifest"');
    expect(nextConfig).toContain("no-cache, no-store, must-revalidate");
  });

  it("kaynak kodda tehlikeli BiDi veya gizli kontrol Unicode karakteri bulunmaz", () => {
    const targets: string[] = [];
    for (const dir of ["src", "scripts", "cron", "tests", ".github"]) {
      collectSourceFiles(path.join(ROOT, dir), targets);
    }
    targets.push(path.join(ROOT, "public", "sw.js"));
    targets.push(path.join(ROOT, "next.config.ts"));

    const findings: string[] = [];
    for (const file of targets) {
      const content = fs.readFileSync(file, "utf8");
      if (DANGEROUS_UNICODE_PATTERN.test(content)) {
        findings.push(path.relative(ROOT, file));
      }
    }
    expect(findings).toEqual([]);
  });
});
