import { NextResponse } from "next/server";
import {
  fetchDailyChangesBatch,
  parseDailyChangeItems,
} from "@/core/market/dailyChangesService";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";

export const dynamic = "force-dynamic";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
const DAILY_CHANGES_RATE_LIMIT = 20;
const DAILY_CHANGES_RATE_WINDOW_MS = 60_000;

/**
 * GET /api/market-prices/daily-changes?items=CRYPTO:ARBUSDT,BIST:THYAO.IS,US:VOO,TEFAS:AFT
 * Anonim sembol listesi icin gercek gunluk degisim yuzdelerini (changePct) dondurur.
 * Hicbir kullanici verisi, cihaz kimligi veya tutar almaz.
 */
export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `market:daily-changes:${ip}`,
    limit: DAILY_CHANGES_RATE_LIMIT,
    windowMs: DAILY_CHANGES_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return buildRateLimitResponse(rate.retryAfterSeconds);
  }

  const { searchParams } = new URL(request.url);
  const items = parseDailyChangeItems(searchParams.get("items"));
  if (items.length === 0) {
    return NextResponse.json(
      { assets: [], updatedAt: new Date().toISOString() },
      { status: 200, headers: { ...JSON_HEADERS, "Cache-Control": "no-store" } },
    );
  }

  const assets = await fetchDailyChangesBatch(items);
  return NextResponse.json(
    { assets, updatedAt: new Date().toISOString() },
    {
      status: 200,
      headers: {
        ...JSON_HEADERS,
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}
