import { NextResponse } from "next/server";
import { isValidIsoDate } from "@/core/finance";
import { lookupHistoricalUsdTryRate } from "@/core/market/historicalFxService";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const dateParam = searchParams.get("date")?.trim() ?? "";

  if (!isValidIsoDate(dateParam)) {
    return NextResponse.json(
      { found: false, error: "Geçersiz tarih parametresi (YYYY-MM-DD beklenir)." },
      {
        status: 400,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const result = await lookupHistoricalUsdTryRate(dateParam);
  if (!result.found || !result.usdTry) {
    return NextResponse.json(
      { found: false, requestedDate: dateParam },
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
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
