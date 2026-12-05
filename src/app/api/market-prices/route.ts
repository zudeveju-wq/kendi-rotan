import { NextResponse } from "next/server";
import { lookupAndCacheAssetQuote, normalizeLookupInput } from "@/core/market/liveQuoteFetcher";
import { buildMarketPricesPayload } from "@/core/market/marketCacheService";

export const dynamic = "force-dynamic";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol");
  const market = searchParams.get("market");
  if (symbol || market) {
    const normalized = normalizeLookupInput(symbol, market);
    if (!normalized) {
      return NextResponse.json(
        { found: false, error: "Gecersiz symbol veya market parametresi." },
        { status: 400, headers: { ...JSON_HEADERS, "Cache-Control": "no-store" } },
      );
    }
    const result = await lookupAndCacheAssetQuote(normalized.symbol, normalized.market);
    const found = Boolean(result.found && result.asset);
    return NextResponse.json(result, {
      status: found ? 200 : 404,
      headers: {
        ...JSON_HEADERS,
        "Cache-Control": found ? "public, s-maxage=60, stale-while-revalidate=300" : "no-store",
      },
    });
  }

  const { payload, ok } = await buildMarketPricesPayload();
  return NextResponse.json(payload, {
    status: ok ? 200 : 503,
    headers: {
      ...JSON_HEADERS,
      "Cache-Control": ok ? "public, s-maxage=60, stale-while-revalidate=300" : "no-store",
    },
  });
}
