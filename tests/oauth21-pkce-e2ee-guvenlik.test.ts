// @vitest-environment happy-dom
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as disconnectPost } from "@/app/api/auth/drive/disconnect/route";
import { POST as exchangePost } from "@/app/api/auth/drive/exchange/route";
import { POST as refreshPost } from "@/app/api/auth/drive/refresh/route";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { Argon2idParams } from "@/core/crypto";
import { assertSameOriginRequest, checkSameOriginMutation } from "@/core/security/originGuard";
import {
  checkSlidingWindowRateLimit,
  getRateLimitBucketCountForTests,
  resetRateLimitBucketsForTests,
} from "@/core/security/rateLimit";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";
import {
  DRIVE_REFRESH_COOKIE_NAME,
  encryptDriveRefreshToken,
  parseDriveCookieSecretKey,
} from "@/lib/backup/driveOAuthCookie";
import {
  MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH,
  createEncryptedDriveBackup,
} from "@/lib/backup/encryptedDriveBackup";
import {
  DRIVE_APPDATA_SCOPE,
  clearGoogleDriveToken,
  derivePkceCodeChallenge,
  generatePkceCodeVerifier,
  getCachedAccessToken,
  handleRedirectAuthCallback,
  startRedirectAuth,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";

const TEST_SECRET_HEX = crypto.randomBytes(32).toString("hex");
const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };

function makeIncomingNextRequest(
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string },
): NextRequest {
  const req = new NextRequest(url, init);
  const raw = new Map<string, string>();
  req.headers.forEach((v, k) => raw.set(k.toLowerCase(), v));
  for (const [k, v] of Object.entries(init.headers ?? {})) {
    raw.set(k.toLowerCase(), v);
  }
  const origGet = req.headers.get.bind(req.headers);
  vi.spyOn(req.headers, "get").mockImplementation((name: string) => {
    const key = name.toLowerCase();
    return raw.has(key) ? raw.get(key)! : origGet(name);
  });
  return req;
}

function setDriveEnv() {
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "test-secret");
  vi.stubEnv("DRIVE_TOKEN_COOKIE_SECRET", TEST_SECRET_HEX);
}

function makeRealState(): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "44444444-4444-4444-8444-444444444444",
    holdings: [
      {
        id: "h-sec-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "50",
        marketValueTry: "16000.00",
        costTry: "12000.00",
        updatedAt: "2026-12-12T10:00:00.000Z",
      },
    ],
    cashflows: [],
  };
}

beforeEach(() => {
  resetRateLimitBucketsForTests();
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  window.localStorage.clear();
  window.sessionStorage.clear();
  setDriveEnv();
  (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(
    "https://kendirotan.app/ayarlar",
  );
});

afterEach(() => {
  resetRateLimitBucketsForTests();
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("1) originGuard Fail-Closed 403 ve Sec-Fetch-Site Korumasi", () => {
  it("Origin ve Referer eksik durum degistiren istekleri HTTP 403 ile reddeder", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      const req = new Request("https://kendirotan.app/api/stats/anonymous", { method });
      const verdict = checkSameOriginMutation(req);
      expect(verdict).toEqual({ allowed: false, reason: "MISSING_ORIGIN_AND_REFERER" });
      const res = assertSameOriginRequest(req);
      expect(res?.status).toBe(403);
    }

    const cookiePost = new NextRequest("https://kendirotan.app/api/auth/drive/refresh", {
      method: "POST",
    });
    expect((await refreshPost(cookiePost)).status).toBe(403);
  });

  it("Sec-Fetch-Site: cross-site basligini same-origin Origin olsa dahi 403 ile reddeder", () => {
    const req = makeIncomingNextRequest("https://kendirotan.app/api/auth/drive/exchange", {
      method: "POST",
      headers: {
        Origin: "https://kendirotan.app",
        "Sec-Fetch-Site": "cross-site",
      },
    });
    expect(checkSameOriginMutation(req)).toEqual({
      allowed: false,
      reason: "SEC_FETCH_SITE_CROSS_SITE",
    });
    expect(assertSameOriginRequest(req)?.status).toBe(403);
  });
});

describe("2) rateLimit Kova Ust Siniri ve Suresi Dolmus Kayit Budamasi", () => {
  it("maxBuckets sinirina ulasildiginda suresi dolmus kovalari budar ve siniri asla asmaz", () => {
    const windowMs = 1_000;
    const maxBuckets = 5;

    for (let i = 0; i < 5; i += 1) {
      const res = checkSlidingWindowRateLimit({
        key: `expired-ip-${i}`,
        limit: 10,
        windowMs,
        nowMs: 1_000,
        maxBuckets,
      });
      expect(res.allowed).toBe(true);
    }
    expect(getRateLimitBucketCountForTests()).toBe(5);

    // Pencere suresi dolduktan sonra yeni IP geldiginde eski 5 kova budanir
    checkSlidingWindowRateLimit({
      key: "fresh-ip-1",
      limit: 10,
      windowMs,
      nowMs: 5_000,
      maxBuckets,
    });
    expect(getRateLimitBucketCountForTests()).toBe(1);

    // Ayni pencere icinde rastgele IP firtinasi maxBuckets ust sinirini asamaz
    for (let i = 0; i < 50; i += 1) {
      checkSlidingWindowRateLimit({
        key: `flood-ip-${i}`,
        limit: 10,
        windowMs,
        nowMs: 5_100 + i,
        maxBuckets,
      });
      expect(getRateLimitBucketCountForTests()).toBeLessThanOrEqual(maxBuckets);
    }
  });
});

describe("3) /api/auth/drive/* Upstream Timeout Korumasi (AbortSignal.timeout)", () => {
  it("exchange ve refresh timeout durumunda 504 UPSTREAM_TIMEOUT doner ve ham stack sizdirmaz", async () => {
    const timeoutErr = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(timeoutErr);

    const exRes = await exchangePost(
      makeIncomingNextRequest("https://kendirotan.app/api/auth/drive/exchange", {
        method: "POST",
        headers: { Origin: "https://kendirotan.app", "Content-Type": "application/json" },
        body: JSON.stringify({ code: "4/0AdQt8q_timeout_code" }),
      }),
    );
    expect(exRes.status).toBe(504);
    const exBody = (await exRes.json()) as { code?: string; message?: string; stack?: unknown };
    expect(exBody.code).toBe("UPSTREAM_TIMEOUT");
    expect(exBody.stack).toBeUndefined();
    expect(JSON.stringify(exBody)).not.toContain("TimeoutError");

    const key = parseDriveCookieSecretKey(TEST_SECRET_HEX)!;
    const cookie = encryptDriveRefreshToken("1//0g_timeout_refresh", key);
    const abortErr = new DOMException("Aborted", "AbortError");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(abortErr);

    const rfReq = makeIncomingNextRequest("https://kendirotan.app/api/auth/drive/refresh", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app" },
    });
    rfReq.cookies.set(DRIVE_REFRESH_COOKIE_NAME, cookie);
    const rfRes = await refreshPost(rfReq);
    expect(rfRes.status).toBe(504);
    const rfBody = (await rfRes.json()) as { code?: string; stack?: unknown };
    expect(rfBody.code).toBe("UPSTREAM_TIMEOUT");
    expect(rfBody.stack).toBeUndefined();

    // disconnect best-effort timeout'ta dahi yerel cerezi temizler
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(timeoutErr);
    const dcReq = makeIncomingNextRequest("https://kendirotan.app/api/auth/drive/disconnect", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app" },
    });
    dcReq.cookies.set(DRIVE_REFRESH_COOKIE_NAME, cookie);
    const dcRes = await disconnectPost(dcReq);
    expect(dcRes.status).toBe(200);
    expect(dcRes.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
  });
});

describe("4) OAuth 2.1 PKCE (S256) ve Genis Scope Reddi (Least Privilege)", () => {
  it("PKCE code_verifier -> S256 code_challenge uretir ve /exchange code_verifier + redirect_uri iletir", async () => {
    const verifier = generatePkceCodeVerifier();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const challenge = await derivePkceCodeChallenge(verifier);
    const expected = crypto.createHash("sha256").update(verifier, "utf8").digest("base64url");
    expect(challenge).toBe(expected);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "ya29.pkce-access",
          expires_in: 3600,
          refresh_token: "1//0g_pkce_refresh",
          scope: DRIVE_APPDATA_SCOPE,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await exchangePost(
      makeIncomingNextRequest("https://kendirotan.app/api/auth/drive/exchange", {
        method: "POST",
        headers: { Origin: "https://kendirotan.app", "Content-Type": "application/json" },
        body: JSON.stringify({
          code: "4/0AdQt8q_pkce_code",
          codeVerifier: verifier,
          redirectUri: "https://kendirotan.app/ayarlar",
        }),
      }),
    );
    expect(res.status).toBe(200);
    const upstreamBody = String(fetchSpy.mock.calls[0]?.[1]?.body ?? "");
    expect(upstreamBody).toContain(`code_verifier=${verifier}`);
    expect(upstreamBody).toContain(
      `redirect_uri=${encodeURIComponent("https://kendirotan.app/ayarlar")}`,
    );
  });

  it("hem istemci redirect donusunde hem sunucu refresh yanitinda genis scope'u reddeder ve oturumu temizler", async () => {
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    await startRedirectAuth(1_000);
    const state = new URL(String(assign.mock.calls[0]?.[0])).searchParams.get("state")!;
    const broadSearch = `?code=oauth21-broad&scope=${encodeURIComponent(
      `${DRIVE_APPDATA_SCOPE} https://www.googleapis.com/auth/drive.file`,
    )}&state=${state}`;

    await expect(handleRedirectAuthCallback(broadSearch, 2_000)).rejects.toMatchObject({
      code: "AUTH_FAILED",
    });
    expect(getCachedAccessToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);

    // Sunucu /refresh yanitinda genis scope gelirse 403 doner ve cerezi siler
    const key = parseDriveCookieSecretKey(TEST_SECRET_HEX)!;
    const cookie = encryptDriveRefreshToken("1//0g_broad_refresh", key);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "ya29.broad-refresh",
          expires_in: 3600,
          scope: `${DRIVE_APPDATA_SCOPE} https://www.googleapis.com/auth/drive.readonly`,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const rfReq = makeIncomingNextRequest("https://kendirotan.app/api/auth/drive/refresh", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app" },
    });
    rfReq.cookies.set(DRIVE_REFRESH_COOKIE_NAME, cookie);
    const rfRes = await refreshPost(rfReq);
    expect(rfRes.status).toBe(403);
    expect(await rfRes.json()).toMatchObject({ code: "INSUFFICIENT_SCOPE" });
    expect(rfRes.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
  });
});

describe("5) E2EE Parola (>=10), Yukleme Oncesi Butunluk ve Oto-Senkron Kilidi", () => {
  it("10 karakterden kisa E2EE parolasini reddeder ve bozuk sifreli zarfi Drive'a yuklemez", async () => {
    expect(MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH).toBe(10);
    const payload = makePayload();
    await expect(
      createEncryptedDriveBackup(payload, "123456789", { kdfParams: FAST_KDF }),
    ).rejects.toMatchObject({ code: "INVALID_PASSPHRASE" });

    const validPkg = await createEncryptedDriveBackup(payload, "GucluParola10!", {
      kdfParams: FAST_KDF,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const tamperedPkg = { ...validPkg, integritySha256: "f".repeat(64) };
    await expect(uploadBackupToDrive("ya29.tok", tamperedPkg, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } })).rejects.toMatchObject({
      code: "CHECKSUM_MISMATCH",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("E2EE aktifken veya uzak Drive yedegi sifreliyken parolasiz oto-senkron asla duz metin yazmaz", async () => {
    writeDriveAutoSyncEnabled(true);
    const state = makeRealState();

    // Durum A: Yerel meta e2eeEnabled=true iken parolasiz oto-senkron duraklatilir
    updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: false });
    const fetchSpyA = vi.spyOn(globalThis, "fetch");
    const resA = await runDriveAutoPush(state, "ya29.auto-tok");
    expect(resA).toEqual({
      pushed: false,
      savedAt: null,
      pausedReason: "e2ee_passphrase_required",
    });
    expect(readDriveSyncMeta().e2eeSyncPaused).toBe(true);
    expect(fetchSpyA).not.toHaveBeenCalled();

    // Durum B: Yerel bayrak sifirli olsa bile uzak Drive yedegi E2EE ise duz metin yazilmaz
    updateDriveSyncMeta({ e2eeEnabled: false, e2eeSyncPaused: false });
    const remoteEncryptedPkg = await createEncryptedDriveBackup(makePayload(), "UzakSifreli10!", {
      kdfParams: FAST_KDF,
    });
    let uploadAttempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/upload/drive/v3/files") && (init?.method === "POST" || init?.method === "PATCH")) {
        uploadAttempts += 1;
        return new Response(JSON.stringify({ id: "bad", modifiedTime: "2026-12-12T12:00:00.000Z" }), {
          status: 200,
        });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(
          JSON.stringify({ files: [{ id: "drive_e2ee_remote", modifiedTime: "2026-12-12T11:00:00.000Z" }] }),
          { status: 200 },
        );
      }
      if (url.includes("alt=media")) {
        return new Response(JSON.stringify(remoteEncryptedPkg), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const resB = await runDriveAutoPush(state, "ya29.auto-tok");
    expect(resB).toEqual({
      pushed: false,
      savedAt: null,
      pausedReason: "e2ee_passphrase_required",
    });
    expect(uploadAttempts).toBe(0);
    expect(readDriveSyncMeta().e2eeEnabled).toBe(true);
    expect(readDriveSyncMeta().e2eeSyncPaused).toBe(true);
  });
});
