// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBackupEnvelope, serializeBackupEnvelope, type BackupEnvelope } from "../backupEnvelope";
import { createEncryptedDriveBackup, type EncryptedDriveBackupPackage } from "../encryptedDriveBackup";
import {
  DRIVE_APPDATA_SCOPE,
  authorizeGoogleDrive,
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  getCachedAccessToken,
  getDriveBackupMetadata,
  handleRedirectAuthCallback,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  requestAccessTokenWithPopup,
  requireGoogleClientId,
  shouldUseRedirectAuth,
  startRedirectAuth,
  uploadBackupToDrive,
} from "../googleDriveBackup";
import { makePayload, uploadedMedia } from "./backupFixtures";

const NOW = new Date("2026-12-08T15:00:00.000Z");
const TOKEN = "ya29.test-token-secret";
const FILE_ID = "file_id_12345";
type Call = { url: string; init: RequestInit };

let calls: Call[];
let fetchMock: ReturnType<typeof vi.fn>;
let envelope: BackupEnvelope;
let encryptedPkg: EncryptedDriveBackupPackage;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function mockFetch(handler: (call: Call) => Response): void {
  fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    return handler(call);
  });
  vi.stubGlobal("fetch", fetchMock);
}

beforeEach(async () => {
  calls = [];
  clearGoogleDriveToken();
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "client-id.apps.googleusercontent.com");
  envelope = await createBackupEnvelope(makePayload(), { now: NOW });
  encryptedPkg = await createEncryptedDriveBackup(makePayload(), "DriveTestParola10!", {
    now: NOW,
    kdfParams: { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  delete (globalThis as { google?: unknown }).google;
});

describe("Drive yapilandirma ve scope kilidi", () => {
  it("scope tek ve sabit: yalnizca drive.appdata", () => {
    expect(DRIVE_APPDATA_SCOPE).toBe("https://www.googleapis.com/auth/drive.appdata");
  });

  it("Client ID yoksa false doner, net Turkce hata firlatir, cokmez", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "");
    expect(isGoogleDriveConfigured()).toBe(false);
    expect(() => requireGoogleClientId()).toThrow(/Google Client ID eksik/);
    await expect(authorizeGoogleDrive()).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
    await expect(requestAccessTokenWithPopup()).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
  });

  it("Client ID varsa true doner", () => {
    expect(isGoogleDriveConfigured()).toBe(true);
  });
});

describe("GIS Code Flow popup akisi ve token guvenligi", () => {
  function installGis(response: Record<string, unknown>, exchangeToken = TOKEN) {
    const initCodeClient = vi.fn((config: { callback: (r: Record<string, unknown>) => void }) => ({
      requestCode: () => config.callback(response),
    }));
    (globalThis as { google?: unknown }).google = { accounts: { oauth2: { initCodeClient } } };
    mockFetch(({ url }) =>
      url === "/api/auth/drive/exchange"
        ? json({ accessToken: exchangeToken, expiresIn: 3600, hasRefreshCookie: true })
        : json({}, 404),
    );
    return initCodeClient;
  }

  it("yalnizca drive.appdata scope'u, access_type: offline, include_granted_scopes: false ve select_account: true ile initCodeClient cagrilir", async () => {
    const init = installGis({ code: "auth-code-123", scope: DRIVE_APPDATA_SCOPE });
    await expect(requestAccessTokenWithPopup()).resolves.toBe(TOKEN);
    expect(init).toHaveBeenCalledTimes(1);
    const cfg = (
      init.mock.calls[0] as unknown as [
        {
          scope: string;
          include_granted_scopes?: boolean;
          ux_mode?: string;
          access_type?: string;
          select_account?: boolean;
        },
      ]
    )[0];
    expect(cfg.scope).toBe(DRIVE_APPDATA_SCOPE);
    expect(cfg.include_granted_scopes).toBe(false);
    expect(cfg.ux_mode).toBe("popup");
    expect(cfg.access_type).toBe("offline");
    expect(cfg.select_account).toBe(true);
  });

  it("access token localStorage/sessionStorage'a yazilmaz, yalnizca bellekte durur", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    installGis({ code: "auth-code-123", scope: DRIVE_APPDATA_SCOPE });
    await requestAccessTokenWithPopup({ now: 1_000 });
    expect(setItem).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN);
    expect(getCachedAccessToken(2_000)).toBe(TOKEN);
  });

  it("suresi dolan token bellekten dusurulur (yenileme gerekir)", async () => {
    installGis({ code: "auth-code-123", scope: DRIVE_APPDATA_SCOPE });
    await requestAccessTokenWithPopup({ now: 0 });
    expect(getCachedAccessToken(3_600_000 - 61_000)).toBe(TOKEN);
    expect(getCachedAccessToken(3_600_000 - 30_000)).toBeNull();
    expect(getCachedAccessToken(0)).toBeNull();
  });

  it("eksik scope veya hata yanitini reddeder ve token saklamaz", async () => {
    installGis({ code: "auth-code-123", scope: "https://www.googleapis.com/auth/drive" });
    await expect(requestAccessTokenWithPopup()).rejects.toMatchObject({ code: "AUTH_FAILED" });
    installGis({ error: "access_denied" });
    await expect(requestAccessTokenWithPopup()).rejects.toMatchObject({ code: "AUTH_FAILED" });
    expect(getCachedAccessToken()).toBeNull();
  });
});

describe("platform tespiti", () => {
  const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
  const IOS_WEBVIEW = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300";
  const ANDROID_WV = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36";
  const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
  const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

  it("iOS standalone PWA yonlendirmeli akisi secer; tarayici sekmesi ve masaustu secmez", () => {
    expect(shouldUseRedirectAuth({ userAgent: IOS, standalone: true })).toBe(true);
    expect(shouldUseRedirectAuth({ userAgent: IOS, displayModeStandalone: true })).toBe(true);
    expect(shouldUseRedirectAuth({ userAgent: IOS, standalone: false })).toBe(false);
    expect(shouldUseRedirectAuth({ userAgent: DESKTOP, displayModeStandalone: true })).toBe(false);
  });

  it("Android WebView ve uygulama ici tarayicilari tespit eder", () => {
    expect(isEmbeddedWebView({ userAgent: ANDROID_WV })).toBe(true);
    expect(isEmbeddedWebView({ userAgent: IOS_WEBVIEW })).toBe(true);
    expect(isEmbeddedWebView({ userAgent: ANDROID_CHROME })).toBe(false);
    expect(isEmbeddedWebView({ userAgent: IOS })).toBe(false);
    expect(isEmbeddedWebView({ userAgent: DESKTOP })).toBe(false);
  });
});

describe("redirect akisi (OAuth 2.1 Code + PKCE S256) ve CSRF state korumasi", () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL("https://rotan.test/ayarlar");
  });

  async function begin(now = 1_000): Promise<{ state: string; url: URL }> {
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    await startRedirectAuth(now);
    const url = new URL(String(assign.mock.calls[0][0]));
    return { state: url.searchParams.get("state") as string, url };
  }

  it("ayni origin /ayarlar donusu, response_type=code, PKCE S256, tek scope ve rastgele state ile yonlendirir", async () => {
    const first = await begin();
    expect(first.url.origin + first.url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(first.url.searchParams.get("redirect_uri")).toBe("https://rotan.test/ayarlar");
    expect(first.url.searchParams.get("response_type")).toBe("code");
    expect(first.url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(first.url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.url.searchParams.get("scope")).toBe(DRIVE_APPDATA_SCOPE);
    expect(first.state).toMatch(/^[0-9a-f]{64}$/);
    expect((await begin()).state).not.toBe(first.state);
  });

  it("dogru state + code ile /api/auth/drive/exchange PKCE takasi yapar, token bellege alinir, state/verifier silinir", async () => {
    const { state } = await begin(1_000);
    mockFetch(({ url }) =>
      url === "/api/auth/drive/exchange"
        ? json({ accessToken: TOKEN, expiresIn: 3600, hasRefreshCookie: true })
        : json({}, 404),
    );
    const search = `?code=oauth21-pkce-code&scope=${encodeURIComponent(DRIVE_APPDATA_SCOPE)}&state=${state}`;
    await expect(handleRedirectAuthCallback(search, 2_000)).resolves.toBe(TOKEN);
    expect(sessionStorage.length).toBe(0);
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(getCachedAccessToken(3_000)).toBe(TOKEN);
    const exchangeBody = JSON.parse(String(calls[0]?.init.body ?? "{}")) as {
      code?: string;
      codeVerifier?: string;
      redirectUri?: string;
    };
    expect(exchangeBody.code).toBe("oauth21-pkce-code");
    expect(exchangeBody.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(exchangeBody.redirectUri).toBe("https://rotan.test/ayarlar");
  });

  it("state uyusmazligini reddeder, token saklamaz ve state'i yine de siler", async () => {
    await begin(1_000);
    const search = `?code=oauth21-code&scope=${encodeURIComponent(DRIVE_APPDATA_SCOPE)}&state=${"0".repeat(64)}`;
    await expect(handleRedirectAuthCallback(search, 2_000)).rejects.toThrow(/Güvenlik doğrulaması başarısız/);
    expect(getCachedAccessToken()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it("kayitli state yokken veya suresi dolmusken gelen donusu reddeder; state tekrar kullanilamaz", async () => {
    const { state } = await begin(1_000);
    const search = `?code=oauth21-code&scope=${encodeURIComponent(DRIVE_APPDATA_SCOPE)}&state=${state}`;
    await expect(handleRedirectAuthCallback(search, 1_000 + 10 * 60 * 1000 + 1)).rejects.toThrow(/Güvenlik/);
    await expect(handleRedirectAuthCallback(search, 2_000)).rejects.toThrow(/Güvenlik/);
    expect(getCachedAccessToken()).toBeNull();
  });

  it("OAuth donusu olmayan query'yi yok sayar; state'siz ?error donusunde URL'i temizler", async () => {
    await expect(handleRedirectAuthCallback("")).resolves.toBeNull();
    await expect(handleRedirectAuthCallback("?tab=araclar")).resolves.toBeNull();

    window.history.replaceState(null, "", "/ayarlar?error=access_denied");
    await expect(handleRedirectAuthCallback(window.location.search)).rejects.toThrow(/reddedildi/);
    expect(window.location.search).toBe("");
  });

  it("authorizeGoogleDrive({ preferRedirect: true }) dogrudan ayni sekmede redirect akisini baslatir", async () => {
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    await expect(authorizeGoogleDrive({ preferRedirect: true })).resolves.toEqual({ status: "redirecting" });
    expect(assign).toHaveBeenCalledTimes(1);
    const url = new URL(String(assign.mock.calls[0][0]));
    expect(url.searchParams.get("redirect_uri")).toBe("https://rotan.test/ayarlar");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("include_granted_scopes")).toBe("false");
  });
});

describe("Drive API v3 islemleri", () => {
  it.each(["different", "short", "offline", "partial"])("geri okuma başarısızsa yüklemeyi onaylamaz: %s", async (reason) => {
    const original = serializeBackupEnvelope(envelope);
    const other = await createBackupEnvelope({ ...makePayload(), usdTryRate: "41.72" });
    mockFetch(({ url, init }) => {
      if (init.method === "POST") return json({ id: FILE_ID, modifiedTime: NOW.toISOString() });
      if (!url.includes("alt=media")) return json({ files: [] });
      if (reason === "offline") throw new TypeError("offline");
      if (reason === "partial") return new Response(original, { status: 206 });
      return new Response(reason === "short" ? original.slice(0, -1) : serializeBackupEnvelope(other));
    });
    await expect(uploadBackupToDrive(TOKEN, envelope, { writeGate: { startedEpoch: 0, intent: "manual_standard" } })).rejects.toMatchObject({
      code: reason === "offline" ? "NETWORK" : "CHECKSUM_MISMATCH",
    });
    expect(calls[2].init.cache).toBe("no-store");
    expect(calls).toHaveLength(3);
  });

  it("yedek yoksa metadata null doner ve yalnizca appDataFolder'da arar", async () => {
    mockFetch(() => json({ files: [] }));
    await expect(getDriveBackupMetadata(TOKEN)).resolves.toBeNull();
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe("/drive/v3/files");
    expect(url.searchParams.get("spaces")).toBe("appDataFolder");
    expect(url.searchParams.get("q")).toContain("kendi-rotan-yedek.json");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("bos hedefte Standart veya E2EE paketi POST ile olusturur; uzakta E2EE varken Standart yuklemeyi reddeder", async () => {
    mockFetch(({ url, init }) => {
      if (url.endsWith(`/${FILE_ID}?alt=media`)) return new Response(uploadedMedia(calls[1].init));
      return init.method === "POST"
        ? json({ id: FILE_ID, modifiedTime: "2026-12-08T15:00:00.000Z" })
        : json({ files: [] });
    });
    const stdMeta = await uploadBackupToDrive(TOKEN, envelope, { writeGate: { startedEpoch: 0, intent: "manual_standard" } });
    expect(stdMeta).toEqual({ id: FILE_ID, modifiedTime: "2026-12-08T15:00:00.000Z" });
    const stdPost = calls[1];
    expect(stdPost.init.method).toBe("POST");
    expect(String(stdPost.init.body)).toContain(serializeBackupEnvelope(envelope));

    calls = [];
    const meta = await uploadBackupToDrive(TOKEN, encryptedPkg, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } });
    expect(meta).toEqual({ id: FILE_ID, modifiedTime: "2026-12-08T15:00:00.000Z" });
    const post = calls[1];
    const url = new URL(post.url);
    expect(post.init.method).toBe("POST");
    expect(url.pathname).toBe("/upload/drive/v3/files");
    expect(url.searchParams.get("uploadType")).toBe("multipart");
    const body = String(post.init.body);
    expect(body).toContain('"parents":["appDataFolder"]');
    expect(body).toContain('"name":"kendi-rotan-yedek.json"');
    expect(body).toContain(JSON.stringify(encryptedPkg));

    // Uzakta mevcut dosya varken tek dosya uzerine kosulsuz PATCH durdurulur (REMOTE_OVERWRITE_BLOCKED)
    let patchOrPostCount = 0;
    mockFetch(({ url: reqUrl, init }) => {
      if (reqUrl.includes("/upload/drive/v3/files") && (init.method === "POST" || init.method === "PATCH")) {
        patchOrPostCount += 1;
      }
      if (reqUrl.includes("alt=media")) {
        return new Response(JSON.stringify(encryptedPkg), { status: 200 });
      }
      return json({ files: [{ id: FILE_ID, modifiedTime: "2026-12-08T15:00:00.000Z" }] });
    });
    await expect(uploadBackupToDrive(TOKEN, envelope, { writeGate: { startedEpoch: 0, intent: "manual_standard" } })).rejects.toMatchObject({ code: "REMOTE_OVERWRITE_BLOCKED" });
    await expect(uploadBackupToDrive(TOKEN, encryptedPkg, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } })).rejects.toMatchObject({ code: "REMOTE_OVERWRITE_BLOCKED" });
    expect(patchOrPostCount).toBe(0);
  });

  it("mevcut dosya varken kosulsuz PATCH gondermez ve REMOTE_OVERWRITE_BLOCKED ile korur", async () => {
    let patchCalls = 0;
    mockFetch(({ init }) => {
      if (init.method === "PATCH") {
        patchCalls += 1;
        return json({ id: FILE_ID, modifiedTime: "2026-12-09T10:00:00.000Z" });
      }
      return json({ files: [{ id: FILE_ID, modifiedTime: "2026-12-08T15:00:00.000Z" }] });
    });
    await expect(uploadBackupToDrive(TOKEN, encryptedPkg, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } })).rejects.toMatchObject({ code: "REMOTE_OVERWRITE_BLOCKED" });
    expect(patchCalls).toBe(0);
  });

  it("bozulmus zarfi Drive'a yuklemeden once reddeder", async () => {
    mockFetch(() => json({ files: [] }));
    const broken = { ...encryptedPkg, integritySha256: "0".repeat(64) };
    await expect(uploadBackupToDrive(TOKEN, broken, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } })).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("alt=media ile indirir ve zarfi dogrular", async () => {
    mockFetch(({ url }) =>
      url.includes("alt=media")
        ? new Response(serializeBackupEnvelope(envelope), { status: 200 })
        : json({ files: [{ id: FILE_ID, modifiedTime: "2026-12-08T15:00:00.000Z" }] }),
    );
    await expect(downloadBackupFromDrive(TOKEN)).resolves.toEqual(envelope);
    const download = new URL(calls[1].url);
    expect(download.pathname).toBe(`/drive/v3/files/${FILE_ID}`);
    expect(download.searchParams.get("alt")).toBe("media");
  });

  it("bozuk checksum'li Drive yedegini reddeder", async () => {
    const tampered = JSON.parse(serializeBackupEnvelope(envelope));
    tampered.payload.holdings[0].costTry = "42";
    mockFetch(({ url }) =>
      url.includes("alt=media")
        ? new Response(JSON.stringify(tampered), { status: 200 })
        : json({ files: [{ id: FILE_ID, modifiedTime: "2026-12-08T15:00:00.000Z" }] }),
    );
    await expect(downloadBackupFromDrive(TOKEN)).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH" });
  });

  it("yedek yoksa indirmede anlasilir hata verir; 401'de bellek token'i temizlenir", async () => {
    mockFetch(() => json({ files: [] }));
    await expect(downloadBackupFromDrive(TOKEN)).rejects.toThrow(/bulunamadı/);

    (globalThis as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initCodeClient: (c: { callback: (r: unknown) => void }) => ({
            requestCode: () => c.callback({ code: "code-401-test", scope: DRIVE_APPDATA_SCOPE }),
          }),
        },
      },
    };
    mockFetch(({ url }) =>
      url === "/api/auth/drive/exchange"
        ? json({ accessToken: TOKEN, expiresIn: 3600, hasRefreshCookie: true })
        : json({}, 401),
    );
    await requestAccessTokenWithPopup();
    mockFetch(() => json({}, 401));
    await expect(getDriveBackupMetadata(TOKEN)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getCachedAccessToken()).toBeNull();
  });

  it("ag hatasini ve gecersiz dosya kimligini Turkce hata ile yansitir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    await expect(getDriveBackupMetadata(TOKEN)).rejects.toMatchObject({ code: "NETWORK" });
    mockFetch(() => json({ files: [{ id: "../x", modifiedTime: "t" }] }));
    await expect(getDriveBackupMetadata(TOKEN)).rejects.toMatchObject({ code: "BAD_RESPONSE" });
    await expect(getDriveBackupMetadata("")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
