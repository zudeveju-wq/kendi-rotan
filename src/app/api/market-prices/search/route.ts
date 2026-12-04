import { NextResponse } from "next/server";
import { normalizeSearchQuery, searchSymbolDirectory } from "@/core/market/symbolDirectory";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = normalizeSearchQuery(searchParams.get("q"));
  const assetClass = searchParams.get("assetClass");

  const results =
    query.length >= 1
      ? await searchSymbolDirectory(query, { assetClass })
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
