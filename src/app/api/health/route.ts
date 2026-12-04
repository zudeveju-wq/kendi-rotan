import { NextResponse } from "next/server";
import { getDatabaseStatus } from "@/core/db";

export async function GET() {
  const db = getDatabaseStatus();

  return NextResponse.json({
    status: "ok",
    service: "kendi-rotan",
    databaseConfigured: db.configured,
    provider: db.provider,
    timestamp: new Date().toISOString(),
  });
}
