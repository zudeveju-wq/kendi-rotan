import { NextResponse } from "next/server";
import {
  fetchDailyChangesBatch,
  parseDailyChangeItems,
} from "@/core/market/dailyChangesService";

export const dynamic = "force-dynamic";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

/**
 * GET /api/market-prices/daily-changes?items=CRYPTO:ARBUSDT,BIST:THYAO.IS,US:VOO,TEFAS:AFT
 * Anonim sembol listesi icin gercek gunluk degisim yuzdelerini (changePct) dondurur.
 * Hicbir kullanici verisi, cihaz kimligi veya tutar almaz.
 */
export async function GET(request: Request) {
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
