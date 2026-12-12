// @vitest-environment happy-dom
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as disconnectPost } from "@/app/api/auth/drive/disconnect/route";
import { POST as exchangePost } from "@/app/api/auth/drive/exchange/route";
import { POST as refreshPost } from "@/app/api/auth/drive/refresh/route";
import {
  DRIVE_REFRESH_COOKIE_NAME,
  decryptDriveRefreshToken,
  encryptDriveRefreshToken,
  getDriveOAuthServerConfig,
  parseDriveCookieSecretKey,
} from "@/lib/backup/driveOAuthCookie";
import {
  DRIVE_APPDATA_SCOPE,
  authorizeGoogleDrive,
  clearGoogleDriveToken,
  disconnectGoogleDrive,
  getCachedAccessToken,
  requestAccessTokenWithPopup,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveAuth";

const TEST_SECRET_HEX = crypto.randomBytes(32).toString("hex");
const TEST_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
const TEST_CLIENT_SECRET = "test-client-secret-value";

function makeSameOriginNextRequest(
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string },
): NextRequest {
  const req = new NextRequest(url, init);
  const rawHeaders = new Map<string, string>();
  req.headers.forEach((v, k) => rawHeaders.set(k.toLowerCase(), v));
  rawHeaders.set("origin", "https://kendirotan.app");
  for (const [k, v] of Object.entries(init.headers ?? {})) {
    rawHeaders.set(k.toLowerCase(), v);
  }
  const origGet = req.headers.get.bind(req.headers);
  vi.spyOn(req.headers, "get").mockImplementation((name: string) => {
    const key = name.toLowerCase();
    return rawHeaders.has(key) ? rawHeaders.get(key)! : origGet(name);
  });
  return req;
}

function setServerOAuthEnv() {
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", TEST_CLIENT_SECRET);
  vi.stubEnv("DRIVE_TOKEN_COOKIE_SECRET", TEST_SECRET_HEX);
}

beforeEach(() => {
  clearGoogleDriveToken();
  setServerOAuthEnv();
  delete (globalThis as { google?: unknown }).google;
  delete (window as unknown as { KendiRotanAndroid?: unknown }).KendiRotanAndroid;
  delete (window as unknown as { __kendiRotanDriveTokenResolve?: unknown }).__kendiRotanDriveTokenResolve;
  delete (window as unknown as { __kendiRotanDriveTokenReject?: unknown }).__kendiRotanDriveTokenReject;
});

afterEach(() => {
  clearGoogleDriveToken();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete (globalThis as { google?: unknown }).google;
  delete (window as unknown as { KendiRotanAndroid?: unknown }).KendiRotanAndroid;
});

describe("driveOAuthCookie — AES-256-GCM durumsuz şifreleme ve koruma", () => {
  it("32-byte hex ve base64 anahtarları doğrular; eksik/kısa anahtarı reddeder", () => {
    const hexKey = parseDriveCookieSecretKey(TEST_SECRET_HEX);
    expect(hexKey?.length).toBe(32);

    const b64Key = parseDriveCookieSecretKey(crypto.randomBytes(32).toString("base64"));
    expect(b64Key?.length).toBe(32);

    expect(parseDriveCookieSecretKey(undefined)).toBeNull();
    expect(parseDriveCookieSecretKey("")).toBeNull();
    expect(parseDriveCookieSecretKey("kisa-anahtar")).toBeNull();

    const missingCfg = getDriveOAuthServerConfig({ NEXT_PUBLIC_GOOGLE_CLIENT_ID: TEST_CLIENT_ID });
    expect(missingCfg.configured).toBe(false);
  });

  it("refresh token'ı şifreler/çözer ve kurcalanmış/yanlış anahtarlı çerezi reddeder", () => {
    const key = parseDriveCookieSecretKey(TEST_SECRET_HEX)!;
    const wrongKey = crypto.randomBytes(32);
    const plain = "1//0g_test_refresh_token_secret";

    const enc1 = encryptDriveRefreshToken(plain, key);
    const enc2 = encryptDriveRefreshToken(plain, key);
    expect(enc1).not.toBe(enc2); // Rastgele IV
    expect(enc1).not.toContain(plain);
    expect(decryptDriveRefreshToken(enc1, key)).toBe(plain);

    // Kurcalanmis ciphertext: son base64url karakteri degil, gercek bir bayt cevrilir.
    const parts = enc1.split(".");
    const cipher = Buffer.from(parts[3]!, "base64url");
    cipher[cipher.length - 1] ^= 0xff;
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${cipher.toString("base64url")}`;
    expect(decryptDriveRefreshToken(tampered, key)).toBeNull();
    expect(decryptDriveRefreshToken("v2.abc.def.ghi", key)).toBeNull();
    expect(decryptDriveRefreshToken("bozuk-cerez", key)).toBeNull();
    expect(decryptDriveRefreshToken(enc1, wrongKey)).toBeNull();
  });
});

describe("/api/auth/drive/* sunucu rotaları (exchange, refresh, disconnect)", () => {
  it("POST /api/auth/drive/exchange code takası yapar ve HttpOnly/Secure/SameSite=Lax çerezi + no-store döner", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "ya29.exchanged-access-1",
          expires_in: 3600,
          refresh_token: "1//0g_refresh_from_google",
          scope: DRIVE_APPDATA_SCOPE,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const req = makeSameOriginNextRequest("https://kendirotan.app/api/auth/drive/exchange", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app", "Content-Type": "application/json" },
      body: JSON.stringify({ code: "4/0AdQt8q_valid_code" }),
    });

    const res = await exchangePost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as {
      accessToken: string;
      expiresIn: number;
      hasRefreshCookie: boolean;
    };
    expect(body).toEqual({
      accessToken: "ya29.exchanged-access-1",
      expiresIn: 3600,
      hasRefreshCookie: true,
    });

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${DRIVE_REFRESH_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toContain("Path=/api/auth/drive");
    expect(setCookie).toContain("Max-Age=15552000");
    expect(setCookie).not.toContain("1//0g_refresh_from_google");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const upstreamBody = String(fetchSpy.mock.calls[0]?.[1]?.body ?? "");
    expect(upstreamBody).toContain("grant_type=authorization_code");
    expect(upstreamBody).toContain("redirect_uri=postmessage");
  });

  it("ortam değişkenleri eksikse /exchange ve /refresh 503 OAUTH_SERVER_NOT_CONFIGURED döner", async () => {
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "");
    vi.stubEnv("DRIVE_TOKEN_COOKIE_SECRET", "");

    const exRes = await exchangePost(
      makeSameOriginNextRequest("https://kendirotan.app/api/auth/drive/exchange", {
        method: "POST",
        headers: { Origin: "https://kendirotan.app", "Content-Type": "application/json" },
        body: JSON.stringify({ code: "4/0AdQt8q_valid_code" }),
      }),
    );
    expect(exRes.status).toBe(503);
    expect(exRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await exRes.json()).toMatchObject({ code: "OAUTH_SERVER_NOT_CONFIGURED" });

    const rfRes = await refreshPost(
      makeSameOriginNextRequest("https://kendirotan.app/api/auth/drive/refresh", {
        method: "POST",
        headers: { Origin: "https://kendirotan.app" },
      }),
    );
    expect(rfRes.status).toBe(503);
    expect(rfRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await rfRes.json()).toMatchObject({ code: "OAUTH_SERVER_NOT_CONFIGURED" });
  });

  it("POST /api/auth/drive/refresh geçerli çerezle yeni access_token döner; invalid_grant'ta çerezi siler ve 401 REAUTH_REQUIRED döner", async () => {
    const key = parseDriveCookieSecretKey(TEST_SECRET_HEX)!;
    const encryptedCookie = encryptDriveRefreshToken("1//0g_saved_refresh", key);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "ya29.refreshed-access-2",
          expires_in: 3599,
          refresh_token: "1//0g_rotated_refresh",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const okReq = makeSameOriginNextRequest("https://kendirotan.app/api/auth/drive/refresh", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app" },
    });
    okReq.cookies.set(DRIVE_REFRESH_COOKIE_NAME, encryptedCookie);
    const okRes = await refreshPost(okReq);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await okRes.json()).toEqual({
      accessToken: "ya29.refreshed-access-2",
      expiresIn: 3599,
      hasRefreshCookie: true,
    });
    expect(okRes.headers.get("set-cookie") ?? "").toContain(`${DRIVE_REFRESH_COOKIE_NAME}=`);

    // invalid_grant senaryosu -> cerez Max-Age=0 ile silinir ve 401 REAUTH_REQUIRED doner
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "invalid_grant" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const failReq = makeSameOriginNextRequest("https://kendirotan.app/api/auth/drive/refresh", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app" },
    });
    failReq.cookies.set(DRIVE_REFRESH_COOKIE_NAME, encryptedCookie);
    const failRes = await refreshPost(failReq);
    expect(failRes.status).toBe(401);
    expect(failRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await failRes.json()).toMatchObject({ code: "REAUTH_REQUIRED" });
    const clearedCookie = failRes.headers.get("set-cookie") ?? "";
    expect(clearedCookie).toContain(`${DRIVE_REFRESH_COOKIE_NAME}=`);
    expect(clearedCookie).toContain("Max-Age=0");
    expect(clearedCookie).toContain("HttpOnly");
    expect(clearedCookie).toContain("Secure");
    expect(clearedCookie).toMatch(/SameSite=lax/i);
  });

  it("POST /api/auth/drive/disconnect Google revoke çağırır, çerezi siler ve Cache-Control: no-store döner", async () => {
    const key = parseDriveCookieSecretKey(TEST_SECRET_HEX)!;
    const encryptedCookie = encryptDriveRefreshToken("1//0g_revoke_me", key);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("", { status: 200 }));

    const req = makeSameOriginNextRequest("https://kendirotan.app/api/auth/drive/disconnect", {
      method: "POST",
      headers: { Origin: "https://kendirotan.app" },
    });
    req.cookies.set(DRIVE_REFRESH_COOKIE_NAME, encryptedCookie);
    const res = await disconnectPost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ disconnected: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("oauth2.googleapis.com/revoke");
    const clearedCookie = res.headers.get("set-cookie") ?? "";
    expect(clearedCookie).toContain(`${DRIVE_REFRESH_COOKIE_NAME}=`);
    expect(clearedCookie).toContain("Max-Age=0");
  });
});

describe("googleDriveAuth — sıfır flaşlı yenileme, 503 bilgisi ve Android native köprü", () => {
  it("trySilentAccessToken GIS popup veya prompt: none ÇAĞIRMAZ; doğrudan /api/auth/drive/refresh kullanır", async () => {
    const initCodeSpy = vi.fn();
    const initTokenSpy = vi.fn();
    (globalThis as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initCodeClient: initCodeSpy,
          initTokenClient: initTokenSpy,
        },
      },
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ accessToken: "ya29.zero-flash-tok", expiresIn: 3600, hasRefreshCookie: true }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const token = await trySilentAccessToken();
    expect(token).toBe("ya29.zero-flash-tok");
    expect(initCodeSpy).not.toHaveBeenCalled();
    expect(initTokenSpy).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/drive/refresh",
      expect.objectContaining({ method: "POST", credentials: "same-origin" }),
    );
  });

  it("sunucu 503 OAUTH_SERVER_NOT_CONFIGURED döndüğünde net Türkçe hata verir ve çökmez", async () => {
    (globalThis as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initCodeClient: (cfg: { callback: (r: { code: string; scope: string }) => void }) => ({
            requestCode: () => cfg.callback({ code: "code-503-test", scope: DRIVE_APPDATA_SCOPE }),
          }),
        },
      },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "OAUTH_SERVER_NOT_CONFIGURED",
          message: "Google Drive sunucu OAuth yapılandırması eksik. Cihaza dosya yedeğini (.json) kullanabilirsiniz.",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(requestAccessTokenWithPopup()).rejects.toMatchObject({
      code: "SERVER_NOT_CONFIGURED",
      message: expect.stringContaining("yapılandırması eksik"),
    });
  });

  it("Android native köprüsü tanımlıysa GIS popup yerine önceliklendirilir ve sessiz yenilemede silent: true ile çağrılır", async () => {
    const gisSpy = vi.fn();
    (globalThis as { google?: unknown }).google = {
      accounts: { oauth2: { initCodeClient: gisSpy } },
    };

    const bridgeCalls: boolean[] = [];
    (window as unknown as { KendiRotanAndroid?: unknown }).KendiRotanAndroid = {
      requestDriveAccessToken: (silent?: boolean) => {
        bridgeCalls.push(Boolean(silent));
        queueMicrotask(() => {
          const resolve = (
            window as unknown as {
              __kendiRotanDriveTokenResolve?: (p: { accessToken: string; expiresIn: number }) => void;
            }
          ).__kendiRotanDriveTokenResolve;
          resolve?.({
            accessToken: silent ? "android-silent-tok" : "android-interactive-tok",
            expiresIn: 3600,
          });
        });
      },
    };

    const interactive = await authorizeGoogleDrive();
    expect(interactive).toEqual({ status: "authorized", accessToken: "android-interactive-tok" });
    expect(bridgeCalls).toEqual([false]);
    expect(gisSpy).not.toHaveBeenCalled();

    clearGoogleDriveToken();
    const silentTok = await trySilentAccessToken();
    expect(silentTok).toBe("android-silent-tok");
    expect(bridgeCalls).toEqual([false, true]);
    expect(gisSpy).not.toHaveBeenCalled();
  });

  it("disconnectGoogleDrive bellek token'ını temizler ve /api/auth/drive/disconnect çağırır", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url) === "/api/auth/drive/refresh") {
        return new Response(
          JSON.stringify({ accessToken: "ya29.to-disconnect", expiresIn: 3600, hasRefreshCookie: true }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ disconnected: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    await trySilentAccessToken();
    expect(getCachedAccessToken()).toBe("ya29.to-disconnect");

    await disconnectGoogleDrive();
    expect(getCachedAccessToken()).toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/drive/disconnect",
      expect.objectContaining({ method: "POST", credentials: "same-origin" }),
    );
  });
});
