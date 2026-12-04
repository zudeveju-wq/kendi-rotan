import { NextResponse } from "next/server";
import { buildMarketPricesPayload } from "@/core/market/marketCacheService";

export const dynamic = "force-dynamic";

export async function GET() {
  const { payload, ok } = await buildMarketPricesPayload();
  return NextResponse.json(payload, {
    status: ok ? 200 : 503,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": ok
        ? "public, s-maxage=60, stale-while-revalidate=300"
        : "no-store",
    },
  });
}
