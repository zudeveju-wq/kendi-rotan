import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getAnonymousStats, POST as postAnonymousStats } from "@/app/api/stats/anonymous/route";
import GizlilikPolitikasiPage from "@/app/gizlilik/page";
import {
  buildAndroidNotificationPayload,
  normalizePermissionState,
  publishAndroidNotificationPreferences,
} from "@/components/notifications/androidNotificationBridge";
import { NotificationPreferencesCard } from "@/components/notifications/NotificationPreferencesCard";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isValidClockTime,
  sanitizeNotificationPreferences,
} from "@/components/notifications/notificationPreferences";
import {
  AnonymousStatValidationError,
  listAnonymousDailyStats,
  recordAnonymousStatEvent,
  validateAnonymousStatPayload,
  type SqlExecutor,
} from "@/core/db";
import { resetRateLimitBucketsForTests } from "@/core/security/rateLimit";

const ROOT = path.resolve(__dirname, "..");

afterEach(() => {
  resetRateLimitBucketsForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Neon DB Anonim Istatistik Semasi ve Repository", () => {
  it("schema.sql anonymous_daily_stats tablosunu sifir PII ve sifir FLOAT ile tanimlar", () => {
    const sql = fs.readFileSync(path.join(ROOT, "src", "core", "db", "schema.sql"), "utf8");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS anonymous_daily_stats");
    expect(sql).toContain("PRIMARY KEY (stat_date, event_type, platform)");
    expect(sql).toContain("notification_opt_in");
    expect(sql).toContain("notification_opt_out");

    const tableBlockMatch = sql.match(
      /CREATE TABLE IF NOT EXISTS anonymous_daily_stats[\s\S]*?\);/i,
    );
    expect(tableBlockMatch).not.toBeNull();
    const tableBlock = tableBlockMatch?.[0] ?? "";
    expect(tableBlock).not.toMatch(/\b(device_id|email|ip_address|user_agent|amount)\b/i);
    expect(tableBlock).not.toMatch(/\b(FLOAT|REAL|DOUBLE)\b/i);
  });

  it("validateAnonymousStatPayload yalnizca izin verilen alanlari kabul eder, PII/finansal alanlari reddeder", () => {
    expect(validateAnonymousStatPayload({ eventType: "notification_opt_in", platform: "android" })).toEqual({
      eventType: "notification_opt_in",
      platform: "android",
    });
    expect(validateAnonymousStatPayload({ eventType: "app_open" })).toEqual({
      eventType: "app_open",
      platform: "web",
    });

    expect(() =>
      validateAnonymousStatPayload({
        eventType: "app_open",
        platform: "web",
        deviceId: "123e4567-e89b-12d3-a456-426614174000",
      }),
    ).toThrow(AnonymousStatValidationError);

    expect(() =>
      validateAnonymousStatPayload({
        eventType: "trade_added",
        platform: "web",
        amount: "1000",
      }),
    ).toThrow(AnonymousStatValidationError);

    expect(() =>
      validateAnonymousStatPayload({
        eventType: "unknown_event",
        platform: "web",
      }),
    ).toThrow(AnonymousStatValidationError);

    expect(() =>
      validateAnonymousStatPayload({
        eventType: "app_open",
        platform: "ios_hack",
      }),
    ).toThrow(AnonymousStatValidationError);
  });

  it("recordAnonymousStatEvent ve listAnonymousDailyStats parametreli SQL ile calisir", async () => {
    const calls: Array<{ sql: string; params?: ReadonlyArray<unknown> }> = [];
    const mockExecutor: SqlExecutor = async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes("INSERT INTO anonymous_daily_stats")) {
        return { rows: [{ event_count: 5 } as never], rowCount: 1 };
      }
      return {
        rows: [
          {
            stat_date: "2026-12-07",
            event_type: "notification_opt_in",
            platform: "android",
            event_count: 5,
            updated_at: "2026-12-07T15:00:00Z",
          } as never,
          {
            stat_date: "2026-12-07",
            event_type: "notification_opt_in",
            platform: "web",
            event_count: 2,
            updated_at: "2026-12-07T15:00:00Z",
          } as never,
        ],
        rowCount: 2,
      };
    };

    const recorded = await recordAnonymousStatEvent(
      mockExecutor,
      { eventType: "notification_opt_in", platform: "android" },
      "2026-12-07",
    );
    expect(recorded).toEqual({
      recorded: true,
      statDate: "2026-12-07",
      eventType: "notification_opt_in",
      platform: "android",
      eventCount: 5,
    });
    expect(calls[0]?.params).toEqual(["2026-12-07", "notification_opt_in", "android"]);

    const summary = await listAnonymousDailyStats(mockExecutor, 14);
    expect(summary.days).toBe(14);
    expect(summary.totalsByEvent).toEqual({ notification_opt_in: 7 });
    expect(summary.daily).toHaveLength(2);
  });
});

describe("/api/stats/anonymous HTTP Uc Noktasi", () => {
  it("POST beklenmeyen alanlari 400, asiri buyuk govdeyi 413, DB yokken 503 dondurur", async () => {
    vi.stubEnv("DATABASE_URL", "");

    const badFieldsRes = await postAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous", {
        method: "POST",
        headers: {
          origin: "https://kendirotan.app",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.1",
        },
        body: JSON.stringify({ eventType: "app_open", platform: "web", email: "test@example.com" }),
      }),
    );
    expect(badFieldsRes.status).toBe(400);

    const tooLargeRes = await postAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous", {
        method: "POST",
        headers: {
          origin: "https://kendirotan.app",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.2",
        },
        body: "x".repeat(2_500),
      }),
    );
    expect(tooLargeRes.status).toBe(413);

    const noDbRes = await postAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous", {
        method: "POST",
        headers: {
          origin: "https://kendirotan.app",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.3",
        },
        body: JSON.stringify({ eventType: "notification_opt_in", platform: "android" }),
      }),
    );
    expect(noDbRes.status).toBe(503);
  });

  it("GET yonetici tokeni yoksa veya hataliysa 401 fail-closed dondurur", async () => {
    vi.stubEnv("STATS_ADMIN_TOKEN", "");
    const noEnvRes = await getAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous?days=7", {
        headers: { "x-forwarded-for": "10.0.0.40" },
      }),
    );
    expect(noEnvRes.status).toBe(401);

    vi.stubEnv("STATS_ADMIN_TOKEN", "cok-guclu-ornek-yonetici-anahtari-2026");
    const missingAuthRes = await getAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous?days=7", {
        headers: { "x-forwarded-for": "10.0.0.41" },
      }),
    );
    expect(missingAuthRes.status).toBe(401);

    const wrongAuthRes = await getAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous?days=7", {
        headers: {
          "x-forwarded-for": "10.0.0.42",
          authorization: "Bearer yanlis-anahtar-123456",
        },
      }),
    );
    expect(wrongAuthRes.status).toBe(401);
  });

  it("GET gecerli yonetici tokeni ile gecersiz days parametresinde 400, DB yokken 503 dondurur", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("STATS_ADMIN_TOKEN", "cok-guclu-ornek-yonetici-anahtari-2026");

    const invalidRes = await getAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous?days=999", {
        headers: {
          "x-forwarded-for": "10.0.0.4",
          authorization: "Bearer cok-guclu-ornek-yonetici-anahtari-2026",
        },
      }),
    );
    expect(invalidRes.status).toBe(400);

    const noDbRes = await getAnonymousStats(
      new Request("https://kendirotan.app/api/stats/anonymous?days=7", {
        headers: {
          "x-forwarded-for": "10.0.0.5",
          authorization: "Bearer cok-guclu-ornek-yonetici-anahtari-2026",
        },
      }),
    );
    expect(noDbRes.status).toBe(503);
  });
});

describe("Bildirim Tercihleri, Android Koprusu ve /gizlilik Guncellemesi", () => {
  it("bildirim tercihlerini guvenli bicimde normalize eder ve Android kopru yukunu uretir", () => {
    expect(isValidClockTime("20:30")).toBe(true);
    expect(isValidClockTime("25:99")).toBe(false);

    const sanitized = sanitizeNotificationPreferences({
      enabled: true,
      dailyReminderEnabled: true,
      dailyReminderTime: "99:99",
      quietHoursStart: "23:15",
      quietHoursEnd: "invalid",
      anonymousStatsOptIn: "yes",
    });
    expect(sanitized).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      enabled: true,
      dailyReminderEnabled: true,
      dailyReminderTime: "20:30",
      quietHoursStart: "23:15",
      quietHoursEnd: "08:00",
      anonymousStatsOptIn: false,
    });

    const disabledPayload = buildAndroidNotificationPayload({
      ...sanitized,
      enabled: false,
      monthlySummaryEnabled: true,
      besReminderEnabled: true,
    });
    expect(disabledPayload).toEqual({
      version: 1,
      enabled: false,
      dailyReminderEnabled: false,
      dailyReminderTime: "20:30",
      monthlySummaryEnabled: false,
      besReminderEnabled: false,
      quietHoursEnabled: true,
      quietHoursStart: "23:15",
      quietHoursEnd: "08:00",
    });
    expect(normalizePermissionState("default")).toBe("prompt");
    expect(normalizePermissionState("granted")).toBe("granted");
    expect(normalizePermissionState("denied")).toBe("denied");
  });

  it("publishAndroidNotificationPreferences Android JavascriptInterface koprusune JSON iletir", () => {
    const updateSpy = vi.fn();
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: {
        KendiRotanAndroid: {
          updateNotificationPreferences: updateSpy,
        },
      },
      configurable: true,
    });

    try {
      const sent = publishAndroidNotificationPreferences({
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        enabled: true,
        dailyReminderEnabled: true,
      });
      expect(sent).toBe(true);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(updateSpy.mock.calls[0]?.[0] as string);
      expect(parsed.version).toBe(1);
      expect(parsed.enabled).toBe(true);
      expect(parsed.dailyReminderEnabled).toBe(true);
      expect(parsed).not.toHaveProperty("anonymousStatsOptIn");
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
      });
    }
  });

  it("NotificationPreferencesCard ve /gizlilik sayfasi gerekli kontrolleri ve aciklamalari render eder", () => {
    const cardHtml = renderToStaticMarkup(
      createElement(NotificationPreferencesCard, { isAndroidApp: true }),
    );
    expect(cardHtml).toContain('data-testid="notification-preferences-card"');
    expect(cardHtml).toContain('data-testid="notif-master-toggle"');
    expect(cardHtml).toContain('data-testid="notif-daily-toggle"');
    expect(cardHtml).toContain('data-testid="notif-monthly-toggle"');
    expect(cardHtml).toContain('data-testid="notif-bes-toggle"');
    expect(cardHtml).toContain('data-testid="notif-quiet-toggle"');
    expect(cardHtml).toContain('data-testid="anon-stats-toggle"');
    expect(cardHtml).toContain("Zero-Knowledge");

    const privacyHtml = renderToStaticMarkup(createElement(GizlilikPolitikasiPage));
    expect(privacyHtml).toContain("Yerel Bildirimler ve İsteğe Bağlı Anonim İstatistikler");
    expect(privacyHtml).toContain("WorkManager");
    expect(privacyHtml).toContain("Anonim Günlük Kullanım Sayaçları");
    expect(privacyHtml).toContain("Zero-Knowledge");
  });
});
