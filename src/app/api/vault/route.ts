import { NextResponse } from "next/server";
import {
  assertZeroKnowledgeVaultPayload,
  ZeroKnowledgeViolationError,
} from "@/core/crypto";
import {
  VaultVersionConflictError,
  createNeonHttpExecutor,
  getDatabaseStatus,
  listEncryptedVaultRecords,
  syncEncryptedVaultRecord,
} from "@/core/db";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_ERROR_CODE = /^[A-Za-z0-9_]{1,40}$/;

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
} as const;

function logVaultServerFault(scope: string, error: unknown): void {
  const name = error instanceof Error ? error.name : "UnknownError";
  const rawCode =
    typeof error === "object" && error !== null && "code" in error
      ? (error as { code: unknown }).code
      : undefined;
  const code = typeof rawCode === "string" && SAFE_ERROR_CODE.test(rawCode) ? rawCode : "NO_CODE";
  console.error("[vault]", scope, name, code);
}

/**
 * GET /api/vault?deviceId=<uuid>
 * Cihaza ait sifreli kasa zarflarini (yalnizca ciphertext ve zarf ust verisi) dondurur.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const deviceId = searchParams.get("deviceId") ?? "";
  if (!UUID_PATTERN.test(deviceId)) {
    return NextResponse.json(
      {
        error: "INVALID_DEVICE_ID",
        message: "Gecerli bir UUID deviceId sorgu parametresi gereklidir.",
      },
      { status: 400 },
    );
  }

  const dbStatus = getDatabaseStatus();
  if (!dbStatus.configured) {
    return NextResponse.json(
      {
        error: "DATABASE_NOT_CONFIGURED",
        message: "Veritabani yapilandirilmadigi icin sifreli kasa kayitlari okunamadi.",
      },
      { status: 503 },
    );
  }

  try {
    const executor = createNeonHttpExecutor();
    const records = await listEncryptedVaultRecords(executor, deviceId, "full_vault");
    return NextResponse.json({ deviceId, records }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    logVaultServerFault("VAULT_READ_FAILED", error);
    return NextResponse.json(
      {
        error: "VAULT_READ_FAILED",
        message: "Sifreli kasa kayitlari veritabanindan okunamadi.",
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/vault
 * Zero-Knowledge E2EE kasa kayit uc noktasi.
 * Duz metin finansal alanlar (costTry, amount, balance vb.) veya parola/anahtar iceren
 * tum istekler Poka-Yoke bekcisi tarafindan HTTP 400 ile reddedilir.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "INVALID_JSON",
        message: "Istek govdesi gecerli bir JSON olmalidir.",
      },
      { status: 400 },
    );
  }

  let verified;
  try {
    verified = assertZeroKnowledgeVaultPayload(body);
  } catch (error) {
    if (error instanceof ZeroKnowledgeViolationError) {
      return NextResponse.json(
        {
          error: error.code,
          message: error.message,
          offendingPaths: error.offendingPaths,
        },
        { status: 400 },
      );
    }
    return NextResponse.json(
      {
        error: "INVALID_VAULT_ENVELOPE",
        message: "Sifreli kasa zarfi dogrulanamadi.",
      },
      { status: 400 },
    );
  }

  const dbStatus = getDatabaseStatus();
  if (!dbStatus.configured) {
    return NextResponse.json(
      {
        error: "DATABASE_NOT_CONFIGURED",
        message: "Veritabani yapilandirilmadigi icin sifreli zarf sunucuya kaydedilemedi.",
        zeroKnowledgeVerified: true,
        recordType: verified.envelope.recordType,
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const executor = createNeonHttpExecutor();
    const result = await syncEncryptedVaultRecord(executor, verified);
    return NextResponse.json(result, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof VaultVersionConflictError) {
      return NextResponse.json(
        {
          error: error.code,
          message:
            "Kasa başka bir cihazda güncellenmiş. Mevcut verileri ezmemek için önce sunucudaki güncel kasayı yenileyin veya birleştirin.",
          currentVersion: error.currentVersion,
          expectedVersion: error.expectedVersion,
        },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }
    logVaultServerFault("VAULT_PERSISTENCE_FAILED", error);
    return NextResponse.json(
      {
        error: "VAULT_PERSISTENCE_FAILED",
        message: "Sifreli kasa kaydi veritabanina yazilamadi.",
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
