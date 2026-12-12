import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildHealthPayload } from "@/app/api/health/healthService";
import { GET as getHealth } from "@/app/api/health/route";
import { POST as postAnonymousStats } from "@/app/api/stats/anonymous/route";
import AppRouteError from "@/app/error";
import { ToolsAppSupportGroup } from "@/components/dashboard/ToolsTabSections";
import { FeedbackDrawer } from "@/components/help/FeedbackDrawer";
import {
  MAX_MAILTO_LENGTH,
  buildFeedbackText,
  buildSafeMailtoUrl,
  resolveSupportEmail,
  sanitizeUserNote,
} from "@/components/help/feedbackHelpers";
import { AppErrorBoundary } from "@/components/ui/AppErrorBoundary";
import {
  AnonymousStatValidationError,
  listAnonymousDailyStats,
  recordAnonymousErrorEvent,
  validateAnonymousStatPayload,
  type SqlExecutor,
} from "@/core/db";
import {
  reportAnonymousErrorCode,
  resetReportedErrorsForTests,
} from "@/core/observability/anonymousErrorReporter";
import {
  BLACK_BOX_MAX_EVENTS,
  BLACK_BOX_STORAGE_KEY,
  buildMaskedDiagnosticSummary,
  clearBlackBoxEvents,
  readBlackBoxEvents,
  recordBlackBoxEvent,
  stripControlCharacters,
} from "@/core/observability/blackBox";
import {
  KR_ERROR_CODES,
  formatSafeErrorSummary,
  isKrErrorCode,
  resolveSafeError,
} from "@/core/observability/errorCatalog";
import { resetRateLimitBucketsForTests } from "@/core/security/rateLimit";

const ROOT = path.resolve(__dirname, "..");

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear() { data.clear(); },
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, String(value)); },
  };
}

function makeStatsPost(body: unknown, origin: string, ip: string): Request {
  return new Request("https://kendirotan.app/api/stats/anonymous", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  resetReportedErrorsForTests();
});

afterEach(() => {
  resetRateLimitBucketsForTests();
  resetReportedErrorsForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Katman 1 — Opak Hata Kataloğu (OWASP CWE-209)", () => {
  it("ham veritabani, stack trace, SQL veya URL mesajlarini asla disari sizdirmaz", () => {
    const secretErr = new Error(
      "INTERNAL_DB_ENDPOINT db.internal:5432/prod\nSELECT * FROM private_ledger\n    at C:/src/secret.ts:12:4",
    );
    const resolved = resolveSafeError(secretErr, "KR-DRV-02");
    expect(resolved.code).toBe("KR-DRV-02");
    expect(resolved.module).toBe("drive");

    const rendered = JSON.stringify(resolved) + " " + formatSafeErrorSummary(resolved);
    expect(rendered).not.toContain("INTERNAL_DB_ENDPOINT");
    expect(rendered).not.toContain("db.internal");
    expect(rendered).not.toContain("SELECT *");
    expect(rendered).not.toContain("C:/src/secret.ts");
    expect(rendered).toContain("KR-DRV-02");
  });

  it("bilinen hata tiplerini sabit KR-* kodlarina esler ve bilinmeyeni guvenli fallback yapar", () => {
    expect(resolveSafeError(Object.assign(new Error("chunk"), { name: "ChunkLoadError" }), "KR-UNK-01").code).toBe("KR-PWA-01");
    expect(resolveSafeError(Object.assign(new Error("key"), { code: "DECRYPTION_FAILED" }), "KR-DRV-02").code).toBe("KR-E2EE-01");
    expect(resolveSafeError(Object.assign(new Error("auth"), { code: "UNAUTHORIZED" }), "KR-DRV-02").code).toBe("KR-DRV-01");
    expect(resolveSafeError(Object.assign(new Error("aborted"), { name: "AbortError" }), "KR-MKT-01").code).toBe("KR-NET-01");
    expect(isKrErrorCode("KR-UI-01")).toBe(true);
    expect(isKrErrorCode("CUSTOM_SECRET_ERR")).toBe(false);
    expect(resolveSafeError("random", "INVALID" as never).code).toBe("KR-UNK-01");
  });
});

describe("Katman 2 — Cihaz İçi Allowlist Kara Kutu ve Log Injection Koruması", () => {
  it("200 olay halka tampon sinirini korur ve en eski kaydi dusurur", () => {
    const storage = createMemoryStorage();
    for (let i = 0; i < BLACK_BOX_MAX_EVENTS + 35; i += 1) {
      recordBlackBoxEvent(
        {
          code: i === 0 ? "KR-IMP-01" : "KR-MKT-01",
          httpStatus: i === 0 ? 418 : 503,
        },
        storage,
      );
    }

    const events = readBlackBoxEvents(storage);
    expect(events).toHaveLength(BLACK_BOX_MAX_EVENTS);
    expect(events.some((ev) => ev.httpStatus === 418)).toBe(false);
    expect(events[0]?.code).toBe("KR-MKT-01");
  });

  it("allowlist disi alanlari (tutar, sembol, email, token, serbest metin) yapisal olarak atar", () => {
    const storage = createMemoryStorage();
    storage.setItem(
      BLACK_BOX_STORAGE_KEY,
      JSON.stringify([
        {
          ts: "2026-12-12T10:00:00.000Z\r\nFAKE_LOG_LINE",
          appVersion: "v1.0\r\nINJECT\t\u0007",
          platform: "web",
          module: "market",
          code: "KR-MKT-01",
          severity: "warn",
          httpStatus: 502,
          amount: "999999.99",
          symbol: "THYAO",
          email: "user@example.com",
          token: "ya29.secret-oauth-token",
          note: "gizli kullanici notu",
        },
      ]),
    );

    const events = readBlackBoxEvents(storage);
    expect(events).toHaveLength(1);
    const ev = events[0]!;
    expect(ev).not.toHaveProperty("amount");
    expect(ev).not.toHaveProperty("symbol");
    expect(ev).not.toHaveProperty("email");
    expect(ev).not.toHaveProperty("token");
    expect(ev).not.toHaveProperty("note");
    expect(ev.appVersion).not.toMatch(/[\r\n\t]/);
    expect(stripControlCharacters("a\r\nb\tc\u0000\u001fd\u007fe")).toBe("abcde");

    const summary = buildMaskedDiagnosticSummary(15, storage);
    expect(summary).toContain("KR-MKT-01");
    expect(summary).toContain("HTTP 502");
    expect(summary).not.toContain("999999.99");
    expect(summary).not.toContain("THYAO");
    expect(summary).not.toContain("user@example.com");
    expect(summary).not.toContain("ya29.secret-oauth-token");
    expect(summary).not.toContain("gizli kullanici notu");
    expect(summary).not.toContain("FAKE_LOG_LINE");

    clearBlackBoxEvents(storage);
    expect(readBlackBoxEvents(storage)).toEqual([]);
  });
});

describe("Katman 3 — Anonim Hata Sayaçları, Opt-in İstemci ve Sağlık Özeti", () => {
  it("schema.sql anonymous_daily_error_counts tablosunu sifir PII ve sifir FLOAT ile tanimlar", () => {
    const sql = fs.readFileSync(path.join(ROOT, "src", "core", "db", "schema.sql"), "utf8");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS anonymous_daily_error_counts");
    const blockMatch = sql.match(
      /CREATE TABLE IF NOT EXISTS anonymous_daily_error_counts[\s\S]*?\);/i,
    );
    expect(blockMatch).not.toBeNull();
    const block = blockMatch?.[0] ?? "";
    for (const code of KR_ERROR_CODES) {
      expect(block).toContain(code);
    }
    expect(block).not.toMatch(/\b(device_id|email|ip_address|user_agent|amount|message|stack)\b/i);
    expect(block).not.toMatch(/\b(FLOAT|REAL|DOUBLE)\b/i);
  });

  it("validateAnonymousStatPayload allowlist disi KR kodu, karisik alan ve serbest metni reddeder", () => {
    expect(validateAnonymousStatPayload({ errorCode: "KR-MKT-01", platform: "pwa" })).toEqual({
      errorCode: "KR-MKT-01",
      platform: "pwa",
    });

    expect(() =>
      validateAnonymousStatPayload({ errorCode: "FREE_TEXT_ERROR", platform: "web" }),
    ).toThrow(AnonymousStatValidationError);

    expect(() =>
      validateAnonymousStatPayload({
        eventType: "app_open",
        errorCode: "KR-MKT-01",
        platform: "web",
      }),
    ).toThrow(AnonymousStatValidationError);

    expect(() =>
      validateAnonymousStatPayload({
        errorCode: "KR-MKT-01",
        platform: "web",
        message: "stack trace",
      }),
    ).toThrow(AnonymousStatValidationError);
  });

  it("POST /api/stats/anonymous bilinmeyen kodu 400, capraz origin 403, DB yokken 503 dondurur", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const crossOriginRes = await postAnonymousStats(
      makeStatsPost({ errorCode: "KR-UI-01", platform: "web" }, "https://evil.example", "10.0.1.1"),
    );
    expect(crossOriginRes.status).toBe(403);

    const badCodeRes = await postAnonymousStats(
      makeStatsPost({ errorCode: "SQL_INJECTION", platform: "web" }, "https://kendirotan.app", "10.0.1.2"),
    );
    expect(badCodeRes.status).toBe(400);

    const validNoDbRes = await postAnonymousStats(
      makeStatsPost({ errorCode: "KR-UI-01", platform: "android" }, "https://kendirotan.app", "10.0.1.3"),
    );
    expect(validNoDbRes.status).toBe(503);
  });

  it("recordAnonymousErrorEvent ve listAnonymousDailyStats parametreli SQL kullanir", async () => {
    const calls: Array<{ sql: string; params?: ReadonlyArray<unknown> }> = [];
    const mockExecutor: SqlExecutor = async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes("INSERT INTO anonymous_daily_error_counts")) {
        return { rows: [{ error_count: 3 } as never], rowCount: 1 };
      }
      if (sql.includes("FROM anonymous_daily_error_counts")) {
        return {
          rows: [
            {
              stat_date: "2026-12-12",
              error_code: "KR-UI-01",
              platform: "web",
              error_count: 3,
              updated_at: "2026-12-12T10:00:00Z",
            } as never,
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    };

    const recorded = await recordAnonymousErrorEvent(
      mockExecutor,
      { errorCode: "KR-UI-01", platform: "web" },
      "2026-12-12",
    );
    expect(recorded.errorCount).toBe(3);
    expect(calls[0]?.params).toEqual(["2026-12-12", "KR-UI-01", "web"]);

    const summary = await listAnonymousDailyStats(mockExecutor, 7);
    expect(summary.totalsByErrorCode).toEqual({ "KR-UI-01": 3 });
    expect(summary.dailyErrors).toHaveLength(1);
  });

  it("reportAnonymousErrorCode opt-in kapaliyken hic istek atmaz ve oturum ici dedupe uygular", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 201 }));

    const skipped = await reportAnonymousErrorCode("KR-UI-01", {
      optInOverride: false,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      platform: "web",
    });
    expect(skipped).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    const sentFirst = await reportAnonymousErrorCode("KR-UI-01", {
      optInOverride: true,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      platform: "web",
    });
    const sentSecond = await reportAnonymousErrorCode("KR-UI-01", {
      optInOverride: true,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      platform: "web",
    });
    expect(sentFirst).toBe(true);
    expect(sentSecond).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("/api/health ic hata durumunda stack trace veya DB detayi sizdirmaz", async () => {
    const errPayload = await buildHealthPayload(async () => {
      throw new Error("FATAL INTERNAL_DB_HOST secret-host/db\nSTACK TRACE");
    });
    expect(errPayload.status).toBe("degraded");
    expect(errPayload.db).toBe("error");
    expect(errPayload.errorCode).toBe("KR-NET-01");
    const serialized = JSON.stringify(errPayload);
    expect(serialized).not.toContain("secret-host");
    expect(serialized).not.toContain("STACK TRACE");
    expect(serialized).not.toContain("INTERNAL_DB_HOST");

    delete process.env.DATABASE_URL;
    const res = await getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("Madde 21 — Sıfır-PII Geri Bildirim Çekmecesi ve Hata Sınırları", () => {
  it("mailto URL guvenli kodlanir ve uzunluk sinirini (~1800) asmaz", () => {
    expect(resolveSupportEmail("bad\r\n@evil.com")).toBe("destek@kendirotan.app");
    expect(sanitizeUserNote("merhaba\u0007\r\ndunya")).toBe("merhaba\ndunya");

    const mailto = buildSafeMailtoUrl({
      topic: "bug",
      note: "A".repeat(450),
      includeDiagnostics: true,
      initialErrorCode: "KR-UI-01",
      diagnosticSummary: "Kendi Rotan Teknik Tanı Özeti\n" + "X".repeat(2500),
      supportEmail: "destek@kendirotan.app",
    });
    expect(mailto.startsWith("mailto:destek@kendirotan.app?subject=")).toBe(true);
    expect(mailto.length).toBeLessThanOrEqual(MAX_MAILTO_LENGTH);
    expect(mailto).toContain("KR-UI-01");

    const plainText = buildFeedbackText({
      topic: "market",
      note: "Fiyat gecikti",
      includeDiagnostics: false,
    });
    expect(plainText).toContain("Fiyat / Veri Sorunu");
    expect(plainText).toContain("Fiyat gecikti");
    expect(plainText).not.toContain("Teknik Tanı Özeti");
  });

  it("FeedbackDrawer, ToolsAppSupportGroup, AppRouteError ve AppErrorBoundary dogru baglantilari render eder", () => {
    const drawerHtml = renderToStaticMarkup(
      createElement(FeedbackDrawer, {
        open: true,
        onClose: () => undefined,
        initialErrorCode: "KR-UI-01",
      }),
    );
    expect(drawerHtml).toContain('data-testid="feedback-drawer"');
    expect(drawerHtml).toContain('data-testid="feedback-privacy-strip"');
    expect(drawerHtml).toContain('data-testid="feedback-mailto-link"');
    expect(drawerHtml).toContain('data-testid="feedback-copy-btn"');
    expect(drawerHtml).toContain('data-testid="feedback-clear-blackbox"');
    expect(drawerHtml).toContain("KR-UI-01");
    expect(drawerHtml).toContain("Bu metin sunucuya gönderilmez");

    const toolsHtml = renderToStaticMarkup(
      createElement(ToolsAppSupportGroup, { isAndroidApp: false }),
    );
    expect(toolsHtml).toContain('data-testid="tools-feedback-open-btn"');

    const routeErrHtml = renderToStaticMarkup(
      createElement(AppRouteError, {
        error: new Error("TOP_SECRET_SQL_ERROR"),
        reset: () => undefined,
      }),
    );
    expect(routeErrHtml).toContain('data-testid="app-route-error-fallback"');
    expect(routeErrHtml).toContain('data-testid="route-error-report-btn"');
    expect(routeErrHtml).toContain("KR-UI-01");
    expect(routeErrHtml).not.toContain("TOP_SECRET_SQL_ERROR");

    const okChildHtml = renderToStaticMarkup(
      createElement(AppErrorBoundary, null, createElement("span", null, "Guvenli Icerik")),
    );
    expect(okChildHtml).toContain("Guvenli Icerik");
  });
});
