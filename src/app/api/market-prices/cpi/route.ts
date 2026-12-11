import { NextResponse } from "next/server";
import { buildMacroCpiPayload } from "@/core/market/macroCpiService";
import {
  buildRateLimitResponse,
  checkSlidingWindowRateLimit,
  extractClientIp,
} from "@/core/security/rateLimit";

export const dynamic = "force-dynamic";

const CPI_RATE_LIMIT = 60;
const CPI_RATE_WINDOW_MS = 60_000;
const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
};

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `market:cpi:${ip}`,
    limit: CPI_RATE_LIMIT,
    windowMs: CPI_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return buildRateLimitResponse(rate.retryAfterSeconds);
  }

  const payload = await buildMacroCpiPayload();
  return NextResponse.json(payload, {
    status: 200,
    headers: JSON_HEADERS,
  });
}
