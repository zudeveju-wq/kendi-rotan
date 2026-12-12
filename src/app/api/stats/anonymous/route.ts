import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  AnonymousStatValidationError,
  createNeonHttpExecutor,
  getDatabaseStatus,
  listAnonymousDailyStats,
  recordAnonymousErrorEvent,
  recordAnonymousStatEvent,
  validateAnonymousStatPayload,
} from "@/core/db";
import { assertSameOriginRequest } from "@/core/security/originGuard";
import { checkSlidingWindowRateLimit, extractClientIp } from "@/core/security/rateLimit";

const MAX_STATS_PAYLOAD_BYTES = 2_048;
const STATS_RATE_LIMIT = 30;
const STATS_RATE_WINDOW_MS = 60_000;
const SAFE_ERROR_CODE = /^[A-Za-z0-9_]{1,40}$/;

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
} as const;

const MIN_ADMIN_TOKEN_LENGTH = 16;

function isAuthorizedStatsAdmin(request: Request): boolean {
  const configuredToken = (process.env.STATS_ADMIN_TOKEN ?? "").trim();
  if (configuredToken.length < MIN_ADMIN_TOKEN_LENGTH) {
    return false;
  }
  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return false;
  }
  const providedToken = authHeader.slice("Bearer ".length).trim();
  const expectedBuf = Buffer.from(configuredToken, "utf8");
  const providedBuf = Buffer.from(providedToken, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, providedBuf);
}

function logStatsServerFault(scope: string, error: unknown): void {
  const name = error instanceof Error ? error.name : "UnknownError";
  const rawCode =
    typeof error === "object" && error !== null && "code" in error
      ? (error as { code: unknown }).code
      : undefined;
  const code = typeof rawCode === "string" && SAFE_ERROR_CODE.test(rawCode) ? rawCode : "NO_CODE";
  console.error("[anonymous-stats]", scope, name, code);
}

function rateLimitResponse(retryAfterSeconds: number) {
  return NextResponse.json(
    {
      error: "RATE_LIMIT_EXCEEDED",
      message: "Çok fazla istatistik isteği gönderildi. Lütfen kısa süre sonra tekrar deneyin.",
    },
    {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
}

/**
 * GET /api/stats/anonymous?days=30
 * Yalnızca geçerli STATS_ADMIN_TOKEN Bearer yetkilendirmesiyle toplu günlük anonim sayaç özetini döndürür.
 */
export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `anon-stats:get:${ip}`,
    limit: STATS_RATE_LIMIT,
    windowMs: STATS_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate.retryAfterSeconds);
  }

  if (!isAuthorizedStatsAdmin(request)) {
    return NextResponse.json(
      {
        error: "UNAUTHORIZED",
        message: "Bu istatistik özetini görüntülemek için geçerli yönetici anahtarı gereklidir.",
      },
      {
        status: 401,
        headers: {
          ...NO_STORE_HEADERS,
          "WWW-Authenticate": 'Bearer realm="kendi-rotan-stats"',
        },
      },
    );
  }

  const { searchParams } = new URL(request.url);
  const daysRaw = searchParams.get("days");
  const parsedDays = daysRaw === null ? 30 : Number(daysRaw);
  if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 90) {
    return NextResponse.json(
      {
        error: "INVALID_DAYS_PARAM",
        message: "days parametresi 1 ile 90 arasında bir tam sayı olmalıdır.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const dbStatus = getDatabaseStatus();
  if (!dbStatus.configured) {
    return NextResponse.json(
      {
        error: "DATABASE_NOT_CONFIGURED",
        message: "Veritabanı yapılandırılmadığı için anonim istatistikler okunamadı.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const executor = createNeonHttpExecutor();
    const summary = await listAnonymousDailyStats(executor, Math.trunc(parsedDays));
    return NextResponse.json(summary, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    logStatsServerFault("STATS_READ_FAILED", error);
    return NextResponse.json(
      {
        error: "STATS_READ_FAILED",
        message: "Anonim istatistik özeti veritabanından okunamadı.",
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

/**
 * POST /api/stats/anonymous
 * Yalnızca izin verilen anonim olay türünü (eventType) ve platformu (web|android|pwa) kaydeder.
 * Kimlik bilgisi, cihaz ID veya finansal alan içeren tüm istekler HTTP 400 ile reddedilir.
 */
export async function POST(request: Request) {
  const originRejection = assertSameOriginRequest(request);
  if (originRejection) {
    return originRejection;
  }

  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `anon-stats:post:${ip}`,
    limit: STATS_RATE_LIMIT,
    windowMs: STATS_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate.retryAfterSeconds);
  }

  let body: unknown;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_STATS_PAYLOAD_BYTES) {
      return NextResponse.json(
        {
          error: "PAYLOAD_TOO_LARGE",
          message: "Anonim istatistik isteği izin verilen azami boyutu (2 KB) aşıyor.",
        },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        error: "INVALID_JSON",
        message: "İstek gövdesi geçerli bir JSON olmalıdır.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let validated;
  try {
    validated = validateAnonymousStatPayload(body);
  } catch (error) {
    if (error instanceof AnonymousStatValidationError) {
      return NextResponse.json(
        {
          error: error.code,
          message: error.message,
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json(
      {
        error: "INVALID_PAYLOAD",
        message: "Anonim istatistik isteği doğrulanamadı.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const dbStatus = getDatabaseStatus();
  if (!dbStatus.configured) {
    return NextResponse.json(
      {
        error: "DATABASE_NOT_CONFIGURED",
        message: "Veritabanı yapılandırılmadığı için anonim istatistik kaydedilemedi.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const executor = createNeonHttpExecutor();
    const result =
      "errorCode" in validated
        ? await recordAnonymousErrorEvent(executor, validated)
        : await recordAnonymousStatEvent(executor, validated);
    return NextResponse.json(result, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    logStatsServerFault("STATS_WRITE_FAILED", error);
    return NextResponse.json(
      {
        error: "STATS_WRITE_FAILED",
        message: "Anonim istatistik veritabanına yazılamadı.",
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
