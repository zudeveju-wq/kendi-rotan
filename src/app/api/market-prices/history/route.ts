import { NextResponse } from "next/server";
import {
  fetchHistoricalKlines,
  normalizeHistoryParams,
} from "@/core/market/historicalKlinesService";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";

export const dynamic = "force-dynamic";

const HISTORY_RATE_LIMIT = 30;
const HISTORY_RATE_WINDOW_MS = 60_000;

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `market:history:${ip}`,
    limit: HISTORY_RATE_LIMIT,
    windowMs: HISTORY_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return buildRateLimitResponse(rate.retryAfterSeconds);
  }

  const { searchParams } = new URL(request.url);
  const normalized = normalizeHistoryParams(
    searchParams.get("symbol"),
    searchParams.get("market"),
    searchParams.get("timeframe"),
  );

  if (!normalized) {
    return NextResponse.json(
      { found: false, points: [], error: "Gecersiz symbol, market veya timeframe parametresi." },
      {
        status: 400,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  try {
    const result = await fetchHistoricalKlines(
      normalized.symbol,
      normalized.market,
      normalized.timeframe,
    );

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900",
      },
    });
  } catch {
    return NextResponse.json(
      { found: false, points: [] },
      {
        status: 500,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
