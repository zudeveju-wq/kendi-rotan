import { NextResponse } from "next/server";
import { buildAssetLinksPayload } from "./assetLinksService";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = buildAssetLinksPayload(
    process.env.TWA_PACKAGE_NAME,
    process.env.TWA_SHA256_FINGERPRINTS,
  );

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300, must-revalidate",
    },
  });
}
