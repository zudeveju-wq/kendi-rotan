import { NextResponse } from "next/server";
import { lookupAndCacheAssetQuote, normalizeLookupInput } from "@/core/market/liveQuoteFetcher";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";

export const dynamic = "force-dynamic";

const LOOKUP_RATE_LIMIT = 30;
const LOOKUP_RATE_WINDOW_MS = 60_000;

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `market:lookup:${ip}`,
    limit: LOOKUP_RATE_LIMIT,
    windowMs: LOOKUP_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return buildRateLimitResponse(rate.retryAfterSeconds);
  }

  const { searchParams } = new URL(request.url);
  const normalized = normalizeLookupInput(
    searchParams.get("symbol"),
    searchParams.get("market"),
  );

  if (!normalized) {
    return NextResponse.json(
      { found: false, error: "Gecersiz symbol veya market parametresi." },
      {
        status: 400,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const result = await lookupAndCacheAssetQuote(normalized.symbol, normalized.market);
  if (!result.found || !result.asset) {
    return NextResponse.json(
      { found: false },
      {
        status: 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  return NextResponse.json(result, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
