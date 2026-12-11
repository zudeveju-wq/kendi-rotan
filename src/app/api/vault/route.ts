import { NextResponse } from "next/server";
import {
  assertZeroKnowledgeVaultPayload,
  ZeroKnowledgeViolationError,
} from "@/core/crypto";
import {
  VaultUnauthorizedError,
  VaultVersionConflictError,
  assertDeviceVaultAccess,
  createNeonHttpExecutor,
  deleteEncryptedVaultByDevice,
  getDatabaseStatus,
  listEncryptedVaultRecords,
  syncEncryptedVaultRecord,
} from "@/core/db";
import { isValidVaultAuthProof } from "@/core/finance/anonymousSession";
import { assertSameOriginRequest } from "@/core/security/originGuard";
import { checkSlidingWindowRateLimit, extractClientIp } from "@/core/security/rateLimit";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_ERROR_CODE = /^[A-Za-z0-9_]{1,40}$/;
const MAX_VAULT_PAYLOAD_BYTES = 524_288;
const VAULT_RATE_LIMIT = 60;
const VAULT_RATE_WINDOW_MS = 60_000;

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

function parseOptionalVaultProofHeader(request: Request): { valid: true; proof?: string } | { valid: false } {
  const raw = request.headers.get("x-vault-proof");
  if (raw === null || raw.trim() === "") {
    return { valid: true, proof: undefined };
  }
  const trimmed = raw.trim().toLowerCase();
  if (!isValidVaultAuthProof(trimmed)) {
    return { valid: false };
  }
  return { valid: true, proof: trimmed };
}

function parseRequiredVaultProofHeader(request: Request): { valid: true; proof: string } | { valid: false } {
  const parsed = parseOptionalVaultProofHeader(request);
  if (!parsed.valid || !parsed.proof) {
    return { valid: false };
  }
  return { valid: true, proof: parsed.proof };
}

function rateLimitResponse(retryAfterSeconds: number) {
  return NextResponse.json(
    {
      error: "RATE_LIMIT_EXCEEDED",
      message: "Çok fazla kasa isteği gönderildi. Lütfen kısa süre bekleyip tekrar deneyin.",
    },
    {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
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

  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `vault:get:${ip}:${deviceId.toLowerCase()}`,
    limit: VAULT_RATE_LIMIT,
    windowMs: VAULT_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate.retryAfterSeconds);
  }

  const parsedProof = parseOptionalVaultProofHeader(request);
  if (!parsedProof.valid) {
    return NextResponse.json(
      {
        error: "UNAUTHORIZED_VAULT_ACCESS",
        message: "Geçersiz kasa erişim kanıtı biçimi.",
      },
      { status: 401, headers: NO_STORE_HEADERS },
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
    await assertDeviceVaultAccess(executor, deviceId, parsedProof.proof);
    const records = await listEncryptedVaultRecords(executor, deviceId, "full_vault");
    return NextResponse.json({ deviceId, records }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof VaultUnauthorizedError) {
      return NextResponse.json(
        {
          error: error.code,
          message: error.message,
        },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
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
  const originRejection = assertSameOriginRequest(request);
  if (originRejection) {
    return originRejection;
  }

  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `vault:post:${ip}`,
    limit: VAULT_RATE_LIMIT,
    windowMs: VAULT_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate.retryAfterSeconds);
  }

  const parsedProof = parseRequiredVaultProofHeader(request);
  if (!parsedProof.valid) {
    return NextResponse.json(
      {
        error: "UNAUTHORIZED_VAULT_ACCESS",
        message: "Kasa yazma isteği için geçerli X-Vault-Proof erişim kanıtı zorunludur.",
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const declaredContentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredContentLength) && declaredContentLength > MAX_VAULT_PAYLOAD_BYTES) {
    return NextResponse.json(
      {
        error: "PAYLOAD_TOO_LARGE",
        message: "Şifreli kasa zarfı izin verilen azami boyutu (512 KB) aşıyor.",
      },
      { status: 413, headers: NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_VAULT_PAYLOAD_BYTES) {
      return NextResponse.json(
        {
          error: "PAYLOAD_TOO_LARGE",
          message: "Şifreli kasa zarfı izin verilen azami boyutu (512 KB) aşıyor.",
        },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
    body = JSON.parse(rawText);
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

  const deviceRate = checkSlidingWindowRateLimit({
    key: `vault:write:${ip}:${verified.deviceId.toLowerCase()}`,
    limit: VAULT_RATE_LIMIT,
    windowMs: VAULT_RATE_WINDOW_MS,
  });
  if (!deviceRate.allowed) {
    return rateLimitResponse(deviceRate.retryAfterSeconds);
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
    const result = await syncEncryptedVaultRecord(executor, verified, {
      vaultProof: parsedProof.proof,
      enforceAccessCheck: true,
    });
    return NextResponse.json(result, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof VaultUnauthorizedError) {
      return NextResponse.json(
        {
          error: error.code,
          message: error.message,
        },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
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

export async function PUT(request: Request) {
  return POST(request);
}

/**
 * DELETE /api/vault?deviceId=<uuid>
 * Cihaza ait sifreli kasa kayitlarini ve cihaz satirini kalici olarak siler.
 * Gecerli X-Vault-Proof basligi zorunludur (fail-closed HTTP 401).
 */
export async function DELETE(request: Request) {
  const originRejection = assertSameOriginRequest(request);
  if (originRejection) {
    return originRejection;
  }

  const { searchParams } = new URL(request.url);
  const deviceId = searchParams.get("deviceId") ?? "";
  if (!UUID_PATTERN.test(deviceId)) {
    return NextResponse.json(
      {
        error: "INVALID_DEVICE_ID",
        message: "Gecerli bir UUID deviceId sorgu parametresi gereklidir.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const ip = extractClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `vault:delete:${ip}:${deviceId.toLowerCase()}`,
    limit: VAULT_RATE_LIMIT,
    windowMs: VAULT_RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate.retryAfterSeconds);
  }

  const parsedProof = parseRequiredVaultProofHeader(request);
  if (!parsedProof.valid) {
    return NextResponse.json(
      {
        error: "UNAUTHORIZED_VAULT_ACCESS",
        message: "Bulut kasasını silmek için geçerli X-Vault-Proof erişim kanıtı zorunludur.",
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const dbStatus = getDatabaseStatus();
  if (!dbStatus.configured) {
    return NextResponse.json(
      {
        error: "DATABASE_NOT_CONFIGURED",
        message: "Veritabani yapilandirilmadigi icin bulut kasasi silinemedi.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const executor = createNeonHttpExecutor();
    const result = await deleteEncryptedVaultByDevice(executor, deviceId, parsedProof.proof);
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof VaultUnauthorizedError) {
      return NextResponse.json(
        {
          error: error.code,
          message: error.message,
        },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
    logVaultServerFault("VAULT_DELETE_FAILED", error);
    return NextResponse.json(
      {
        error: "VAULT_DELETE_FAILED",
        message: "Sifreli kasa kayitlari veritabanindan silinemedi.",
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
