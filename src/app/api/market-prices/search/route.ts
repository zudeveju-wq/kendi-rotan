import { NextResponse } from "next/server";
import { normalizeSearchQuery, searchSymbolDirectory } from "@/core/market/symbolDirectory";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";

export const dynamic = "force-dynamic";

const SEARCH_RATE_LIMIT = 60;
const SEARCH_RATE_WINDOW_MS = 60_000;

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `market:search:${ip}`,
    limit: SEARCH_RATE_LIMIT,
    windowMs: SEARCH_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return buildRateLimitResponse(rate.retryAfterSeconds);
  }

  const { searchParams } = new URL(request.url);
  const query = normalizeSearchQuery(searchParams.get("q"));
  const assetClass = searchParams.get("assetClass");
  const category = searchParams.get("category");

  const results =
    query.length >= 1
      ? await searchSymbolDirectory(query, { assetClass, category })
      : [];

  return NextResponse.json(
    {
      query,
      results,
    },
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    },
  );
}
