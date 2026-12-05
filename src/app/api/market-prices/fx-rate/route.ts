import { NextResponse } from "next/server";
import { isValidIsoDate } from "@/core/finance";
import {
  lookupHistoricalUsdTryRate,
  USD_TRY_FALLBACK_RATE,
  type HistoricalFxLookupResult,
} from "@/core/market/historicalFxService";
import { fetchTcmbFxQuote } from "@/core/market/providerQuotes";

export const dynamic = "force-dynamic";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

function fxPayload(result: HistoricalFxLookupResult, rate: string, effectiveDate: string, isFallback: boolean) {
  return {
    found: true,
    requestedDate: result.requestedDate,
    rateDate: effectiveDate,
    usdTry: rate,
    source: isFallback ? "latest_fallback" : result.source,
    rate,
    effectiveDate,
    isFallback,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const dateParam = searchParams.get("date")?.trim() ?? "";

  if (!isValidIsoDate(dateParam)) {
    return NextResponse.json(
      { found: false, error: "Geçersiz tarih parametresi (YYYY-MM-DD beklenir)." },
      { status: 400, headers: { ...JSON_HEADERS, "Cache-Control": "no-store" } },
    );
  }

  const result = await lookupHistoricalUsdTryRate(dateParam);
  if (result.found && result.usdTry) {
    const isFallback = result.source === "latest_fallback";
    return NextResponse.json(
      fxPayload(result, result.usdTry, result.rateDate ?? dateParam, isFallback),
      {
        status: 200,
        headers: {
          ...JSON_HEADERS,
          "Cache-Control": isFallback
            ? "no-store"
            : "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      },
    );
  }

  let liveRate: string | null = null;
  try {
    liveRate = (await fetchTcmbFxQuote("USD", fetch))?.price ?? null;
  } catch {
    liveRate = null;
  }
  const rate = liveRate ?? USD_TRY_FALLBACK_RATE;
  return NextResponse.json(fxPayload(result, rate, dateParam, true), {
    status: 200,
    headers: { ...JSON_HEADERS, "Cache-Control": "no-store" },
  });
}
