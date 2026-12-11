import crypto from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as driveDisconnectPost } from "@/app/api/auth/drive/disconnect/route";
import { POST as driveExchangePost } from "@/app/api/auth/drive/exchange/route";
import { POST as driveRefreshPost } from "@/app/api/auth/drive/refresh/route";
import { POST as statsPost } from "@/app/api/stats/anonymous/route";
import { DELETE as deleteVault, POST as postVault, PUT as putVault } from "@/app/api/vault/route";
import GizlilikPolitikasiPage from "@/app/gizlilik/page";
import KullanimKosullariPage, { metadata as kullanimMetadata } from "@/app/kullanim-kosullari/page";
import VeriSilmePolitikasiPage from "@/app/veri-silme/page";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import { buildHumanOverviewSummary } from "@/components/dashboard/dashboardInsights";
import { THEME_BOOT_SCRIPT } from "@/components/theme/themeTokens";
import type { Argon2idParams } from "@/core/crypto";
import { createAnonymousSession, deriveVaultAuthProof } from "@/core/finance/anonymousSession";
import {
  THEME_BOOT_SCRIPT_CSP_HASH,
  buildContentSecurityPolicy,
} from "@/core/security/csp";
import { assertSameOriginRequest, checkSameOriginMutation } from "@/core/security/originGuard";
import { extractClientIp, resetRateLimitBucketsForTests } from "@/core/security/rateLimit";
import {
  BackupError,
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import {
  createEncryptedDriveBackup,
  decryptEncryptedDriveBackup,
  isEncryptedDriveBackup,
} from "@/lib/backup/encryptedDriveBackup";
import { DRIVE_APPDATA_SCOPE } from "@/lib/backup/googleDriveAuth";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";
import { middleware } from "@/middleware";

const FAST_KDF: Argon2idParams = {
  memoryKiB: 16_384,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

beforeEach(() => {
  resetRateLimitBucketsForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetRateLimitBucketsForTests();
});

describe("1) CSRF / Origin Korumasi (originGuard) ve API Uclari", () => {
  it("capraz kaynakli POST/PUT/DELETE isteklerini HTTP 403 ile reddeder; ayni origin'e izin verir", async () => {
    const crossPost = new Request("https://kendirotan.app/api/vault", {
      method: "POST",
      headers: { Origin: "https://evil-phishing.example" },
    });
    expect(checkSameOriginMutation(crossPost).allowed).toBe(false);
    expect(assertSameOriginRequest(crossPost)?.status).toBe(403);

    const crossPut = new Request("https://kendirotan.app/api/vault", {
      method: "PUT",
      headers: { Origin: "https://attacker.tld" },
    });
    expect((await putVault(crossPut)).status).toBe(403);

    const crossDelete = new Request(
      "https://kendirotan.app/api/vault?deviceId=11111111-1111-4111-8111-111111111111",
      {
        method: "DELETE",
        headers: { "Sec-Fetch-Site": "cross-site" },
      },
    );
    expect((await deleteVault(crossDelete)).status).toBe(403);

    const crossStats = new Request("https://kendirotan.app/api/stats/anonymous", {
      method: "POST",
      headers: { Origin: "null" },
    });
    expect((await statsPost(crossStats)).status).toBe(403);

    const crossDrive = new NextRequest("https://kendirotan.app/api/auth/drive/refresh", {
      method: "POST",
      headers: { Referer: "https://evil.example/steal" },
    });
    expect((await driveRefreshPost(crossDrive)).status).toBe(403);

    const crossDisconnect = new NextRequest("https://kendirotan.app/api/auth/drive/disconnect", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect((await driveDisconnectPost(crossDisconnect)).status).toBe(403);

    const allowedProd = new Request("https://kendirotan.app/api/vault", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app", "Sec-Fetch-Site": "same-origin" },
    });
    expect(checkSameOriginMutation(allowedProd).allowed).toBe(true);

    const allowedLocal = new Request("http://localhost:3000/api/vault", {
      method: "PUT",
      headers: { Origin: "http://localhost:3000" },
    });
    expect(checkSameOriginMutation(allowedLocal).allowed).toBe(true);
  });
});

describe("2) /api/vault 413 DoS, 401 Erisim Kaniti ve IP Spoofing Korumasi", () => {
  it("asiri buyuk govdeyi (Content-Length veya body > 512 KB) 413, hatali kaniti 401 ile reddeder", async () => {
    const owner = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(71) });
    const proof = deriveVaultAuthProof(owner.recoveryCode);

    const hugeHeaderRes = await putVault(
      new Request("https://kendirotan.app/api/vault", {
        method: "PUT",
        headers: {
          Origin: "https://kendirotan.app",
          "Content-Type": "application/json",
          "Content-Length": String(2 * 1024 * 1024),
          "X-Vault-Proof": proof,
        },
        body: "{}",
      }),
    );
    expect(hugeHeaderRes.status).toBe(413);

    const badProofRes = await postVault(
      new Request("https://kendirotan.app/api/vault", {
        method: "POST",
        headers: {
          Origin: "https://kendirotan.app",
          "Content-Type": "application/json",
          "X-Vault-Proof": "not-a-valid-hex-proof",
        },
        body: "{}",
      }),
    );
    expect(badProofRes.status).toBe(401);
  });

  it("extractClientIp X-Forwarded-For basina eklenen sahte IP yerine son guvenilir hop IP'sini secer", () => {
    const req = new Request("https://kendirotan.app/api/vault", {
      headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.55" },
    });
    expect(extractClientIp(req)).toBe("203.0.113.55");
  });
});

describe("3) Drive OAuth Kapsami (Yalnizca drive.appdata) ve CSP SHA-256 Kilidi", () => {
  it("POST /api/auth/drive/exchange genis drive kapsamini 403 ile reddeder", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "test-secret");
    vi.stubEnv("DRIVE_TOKEN_COOKIE_SECRET", crypto.randomBytes(32).toString("hex"));

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "ya29.overbroad",
          expires_in: 3600,
          scope: `${DRIVE_APPDATA_SCOPE} https://www.googleapis.com/auth/drive`,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await driveExchangePost(
      new NextRequest("https://kendirotan.app/api/auth/drive/exchange", {
        method: "POST",
        headers: {
          Origin: "https://kendirotan.app",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code: "4/0AdQt8q_valid_code" }),
      }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "INSUFFICIENT_SCOPE" });
  });

  it("CSP THEME_BOOT_SCRIPT SHA-256 hash'ini, base-uri 'none' kilidini ve guvenlik basliklarini icerir", () => {
    const expectedHash = `'sha256-${crypto.createHash("sha256").update(THEME_BOOT_SCRIPT, "utf8").digest("base64")}'`;
    expect(THEME_BOOT_SCRIPT_CSP_HASH).toBe(expectedHash);

    const csp = buildContentSecurityPolicy({ nonce: "Nonce2026==", isDev: false, isHttps: true });
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain(expectedHash);

    const res = middleware(new NextRequest("https://kendirotan.app/"));
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("Permissions-Policy")).toContain("payment=()");
  });
});

describe("4) Google Drive Yedegi SHA-256 Butunluk, Eski Yedek Uyumu ve Istege Bagli E2EE", () => {
  it("yeni yedek integritySha256 icerir; bozulmus yedegi reddeder; eski v2 ve duz v1 yedekleri geriye donuk acar", async () => {
    const payload = makePayload();
    const env = await createBackupEnvelope(payload, { now: new Date("2026-12-11T12:00:00.000Z") });
    expect(env.integritySha256).toBe(env.checksumSha256);

    // Manipule edilmis integritySha256 reddedilir
    const tamperedIntegrity = { ...env, integritySha256: "0".repeat(64) };
    await expect(parseAndValidateBackupEnvelope(tamperedIntegrity)).rejects.toMatchObject({
      code: "CHECKSUM_MISMATCH",
    });

    // Eski v2 yedek (integritySha256 alani yok) sorunsuz acilir
    const legacyV2 = { ...env };
    delete legacyV2.integritySha256;
    const restoredV2 = await parseAndValidateBackupEnvelope(JSON.stringify(legacyV2));
    expect(restoredV2.payload.deviceId).toBe(payload.deviceId);

    // Eski duz JSON v1 yedek geriye donuk acilir
    const restoredV1 = await parseAndValidateBackupEnvelope(JSON.stringify(payload));
    expect(restoredV1.payload.holdings.length).toBe(payload.holdings.length);
  });

  it("istege bagli E2EE Drive yedegini AES-256-GCM + Argon2id ile sifreler, cozer ve kurcalamayi reddeder", async () => {
    const payload = makePayload();
    const pkg = await createEncryptedDriveBackup(payload, "GucluParola2026!", {
      kdfParams: FAST_KDF,
      now: new Date("2026-12-11T12:00:00.000Z"),
    });
    expect(isEncryptedDriveBackup(pkg)).toBe(true);
    expect(pkg.integritySha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(pkg)).not.toContain("THYAO.IS");

    const restored = await decryptEncryptedDriveBackup(JSON.stringify(pkg), "GucluParola2026!");
    expect(restored.payload.deviceId).toBe(payload.deviceId);

    // Yanlis parola reddi
    await expect(decryptEncryptedDriveBackup(pkg, "YanlisParola!")).rejects.toBeInstanceOf(
      BackupError,
    );

    // Kurcalanmis paket SHA-256 butunluk kontrolunde reddedilir
    const tamperedPkg = {
      ...pkg,
      encryptedEnvelope: { ...pkg.encryptedEnvelope, ciphertext: "AAAA" },
    };
    await expect(
      decryptEncryptedDriveBackup(tamperedPkg, "GucluParola2026!"),
    ).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH" });
  });
});

describe("5) Play Store Ban Korumasi, SPK Notr Dili ve Aralik 2026 Yasal Sayfalari", () => {
  it("Android TWA ortaminda bagis baglantisini gizler; webde gonullu destek aciklamasi ve Kullanim Kosullari sunar", () => {
    const androidHtml = renderToStaticMarkup(
      createElement(SupportFooter, {
        donationUrl: "https://buymeacoffee.com/kendirotan",
        hideSupport: true,
      }),
    );
    expect(androidHtml).not.toContain("buymeacoffee");
    expect(androidHtml).not.toContain('data-testid="support-project-button"');
    expect(androidHtml).toContain('href="/kullanim-kosullari"');
    expect(androidHtml).toContain("Yatırım tavsiyesi değildir · Bilgilendirme amaçlıdır");

    const webHtml = renderToStaticMarkup(
      createElement(SupportFooter, {
        donationUrl: "https://buymeacoffee.com/kendirotan",
        hideSupport: false,
      }),
    );
    expect(webHtml).toContain('href="/kullanim-kosullari"');
    expect(webHtml).toContain("Yatırım tavsiyesi değildir · Bilgilendirme amaçlıdır");
  });

  it("/kullanim-kosullari, /gizlilik ve /veri-silme sayfalari SPK & KVKK Aralik 2026 zorunlu metinlerini icerir", () => {
    expect(String(kullanimMetadata.title)).toContain("Kullanım Koşulları");
    const termsHtml = renderToStaticMarkup(createElement(KullanimKosullariPage));
    expect(termsHtml).toContain("6362 sayılı Sermaye Piyasası Kanunu");
    expect(termsHtml).toContain("yatırım danışmanlığı");
    expect(termsHtml).toContain("15 dakika gecikmeli BIST");
    expect(termsHtml).toContain("Aralık 2026");

    const privacyHtml = renderToStaticMarkup(createElement(GizlilikPolitikasiPage));
    expect(privacyHtml).toContain("6698 sayılı");
    expect(privacyHtml).toContain("drive.appdata");
    expect(privacyHtml).toContain("Vercel");
    expect(privacyHtml).toContain("Aralık 2026");
    expect(privacyHtml).toContain('href="/kullanim-kosullari"');

    const deletionHtml = renderToStaticMarkup(createElement(VeriSilmePolitikasiPage));
    expect(deletionHtml).toContain("6698 sayılı KVKK");
    expect(deletionHtml).toContain("drive.appdata");
    expect(deletionHtml).toContain("Aralık 2026");
    expect(deletionHtml).toContain('href="/kullanim-kosullari"');
  });

  it("dashboardInsights.ts yonlendirici yatirim tavsiyesi ibaresi icermez", () => {
    const negSummary = buildHumanOverviewSummary({
      allocation: {
        totalValueTry: "90000.00",
        totalCostTry: "100000.00",
        totalPnlTry: "-10000.00",
        returnPct: "-10.00",
        holdingCount: 1,
        items: [
          {
            assetClass: "BIST",
            label: "BIST",
            valueTry: "90000.00",
            costTry: "100000.00",
            allocationPct: "100.00",
            holdingCount: 1,
            delayedCount: 0,
            staleCount: 0,
            subBreakdowns: [],
          },
        ],
      },
      netWorthTry: "90000.00",
      totalCostTry: "100000.00",
    }).join(" ");

    expect(negSummary).toContain("negatif seyir izledi");
    expect(negSummary).not.toMatch(/sadık kalabilirsin|gözden geçirebilirsin|alabilirsin|satabilirsin/i);
  });
});
