import { NextResponse } from "next/server";
import {
  assertZeroKnowledgeVaultPayload,
  ZeroKnowledgeViolationError,
} from "@/core/crypto";
import {
  createNeonHttpExecutor,
  getDatabaseStatus,
  insertEncryptedVaultRecord,
} from "@/core/db";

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
      { status: 503 },
    );
  }

  try {
    const executor = createNeonHttpExecutor();
    const result = await insertEncryptedVaultRecord(executor, verified);
    return NextResponse.json(result, { status: 201 });
  } catch {
    return NextResponse.json(
      {
        error: "VAULT_PERSISTENCE_FAILED",
        message: "Sifreli kasa kaydi veritabanina yazilamadi.",
      },
      { status: 500 },
    );
  }
}
