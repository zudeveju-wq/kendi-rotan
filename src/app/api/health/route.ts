import { NextResponse } from "next/server";
import { buildHealthPayload } from "./healthService";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = await buildHealthPayload();
  const httpStatus = payload.db === "error" ? 503 : 200;

  return NextResponse.json(payload, {
    status: httpStatus,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
