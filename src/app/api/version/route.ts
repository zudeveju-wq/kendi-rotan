import { NextResponse } from "next/server";
import { resolvePwaBuildId } from "@/components/pwa/swLifecycle";

export const dynamic = "force-dynamic";

function methodNotAllowed(): NextResponse {
  return new NextResponse(null, {
    status: 405,
    headers: {
      Allow: "GET",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET() {
  const buildId = resolvePwaBuildId();
  return new NextResponse(JSON.stringify({ buildId }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function POST() {
  return methodNotAllowed();
}

export async function PUT() {
  return methodNotAllowed();
}

export async function PATCH() {
  return methodNotAllowed();
}

export async function DELETE() {
  return methodNotAllowed();
}
