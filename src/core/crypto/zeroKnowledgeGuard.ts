import { validateEncryptedEnvelope, type EncryptedEnvelopeV2 } from "./envelope";
import { VaultCryptoError, ZeroKnowledgeViolationError } from "./errors";

/**
 * Sunucuya asla duz metin (plaintext) olarak ulasmamasi gereken finansal alan adlari.
 * Tum karsilastirmalar alt cizgisiz kucuk harf (normalize) uzerinden yapilir.
 */
const FORBIDDEN_FINANCIAL_KEYS = new Set<string>([
  "costtry",
  "costusd",
  "costusdhistorical",
  "amount",
  "balance",
  "marketvaluetry",
  "marketvalueusd",
  "quantity",
  "unitprice",
  "feeamount",
  "symbol",
  "holdings",
  "cashflows",
  "transactions",
  "annualexpense",
  "annualexpensetarget",
  "monthlyincome",
  "monthlyexpense",
  "monthlysavings",
  "monthlysavingstarget",
  "networth",
  "portfolio",
  "dividendamount",
  "bescontribution",
  "pnltry",
  "pnlusd",
  "firesettings",
]);

/** Sunucuya asla gonderilmemesi gereken istemci tarafi gizli anahtar / parola alanlari. */
const FORBIDDEN_SECRET_KEYS = new Set<string>([
  "password",
  "passphrase",
  "recoverycode",
  "rawkey",
  "masterkey",
  "privatekey",
  "secretkey",
  "plaintext",
]);

export interface ZeroKnowledgeVaultRequest {
  deviceId: string;
  envelope: EncryptedEnvelopeV2;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeKey(key: string): string {
  return key.replace(/[_-\s]/g, "").toLowerCase();
}

function scanForForbiddenKeys(
  node: unknown,
  currentPath: string,
  financialHits: string[],
  secretHits: string[],
  depth = 0,
): void {
  if (depth > 16 || node === null || node === undefined || typeof node !== "object") {
    return;
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      scanForForbiddenKeys(node[i], `${currentPath}[${i}]`, financialHits, secretHits, depth + 1);
    }
    return;
  }

  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const nextPath = currentPath ? `${currentPath}.${key}` : key;
    const norm = normalizeKey(key);
    if (FORBIDDEN_SECRET_KEYS.has(norm)) {
      secretHits.push(nextPath);
    } else if (FORBIDDEN_FINANCIAL_KEYS.has(norm)) {
      financialHits.push(nextPath);
    }
    scanForForbiddenKeys(value, nextPath, financialHits, secretHits, depth + 1);
  }
}

/**
 * Sunucu/API katmani Zero-Knowledge Poka-Yoke bekcisi:
 * 1. Gelen yukte herhangi bir duz metin finansal alan (costTry, amount, balance vb.)
 *    veya parola/ham anahtar alani varsa istegi aninda reddeder.
 * 2. Yalnizca gecerli cihaz kimligi + dogrulanmis AES-256-GCM / Argon2id v2 zarfi kabul eder.
 */
export function assertZeroKnowledgeVaultPayload(payload: unknown): ZeroKnowledgeVaultRequest {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ZeroKnowledgeViolationError(
      "INVALID_VAULT_ENVELOPE",
      "Zero-Knowledge kasa istegi gecerli bir JSON nesnesi olmalidir.",
    );
  }

  const financialHits: string[] = [];
  const secretHits: string[] = [];
  scanForForbiddenKeys(payload, "", financialHits, secretHits);

  if (secretHits.length > 0) {
    throw new ZeroKnowledgeViolationError(
      "SECRET_MATERIAL_DETECTED",
      `Zero-Knowledge ihlali: parola veya ham anahtar alani sunucuya gonderilemez (${secretHits.join(", ")}).`,
      secretHits,
    );
  }

  if (financialHits.length > 0) {
    throw new ZeroKnowledgeViolationError(
      "PLAINTEXT_FINANCIAL_FIELD",
      `Zero-Knowledge ihlali: duz metin finansal alan tespit edildi (${financialHits.join(", ")}). Veri cihazda sifrelenmelidir.`,
      financialHits,
    );
  }

  const record = payload as Record<string, unknown>;
  const allowedTopKeys = new Set(["deviceId", "envelope"]);
  const extraTopKeys = Object.keys(record).filter((k) => !allowedTopKeys.has(k));
  if (extraTopKeys.length > 0) {
    throw new ZeroKnowledgeViolationError(
      "INVALID_VAULT_ENVELOPE",
      `Izin verilmeyen ust duzey alanlar tespit edildi (${extraTopKeys.join(", ")}).`,
      extraTopKeys,
    );
  }

  if (typeof record.deviceId !== "string" || !UUID_PATTERN.test(record.deviceId)) {
    throw new ZeroKnowledgeViolationError(
      "INVALID_VAULT_ENVELOPE",
      "Gecerli bir UUID deviceId zorunludur.",
      ["deviceId"],
    );
  }

  try {
    const envelope = validateEncryptedEnvelope(record.envelope);
    return {
      deviceId: record.deviceId,
      envelope,
    };
  } catch (error) {
    const msg =
      error instanceof VaultCryptoError
        ? error.message
        : "Sifreli kasa zarfi dogrulanamadi.";
    throw new ZeroKnowledgeViolationError("INVALID_VAULT_ENVELOPE", msg, ["envelope"]);
  }
}

/**
 * Herhangi bir API yukunde duz metin finansal/gizli alan olup olmadigini firlatmadan kontrol eder.
 */
export function inspectPlaintextLeakage(payload: unknown): {
  clean: boolean;
  financialFields: string[];
  secretFields: string[];
} {
  const financialFields: string[] = [];
  const secretFields: string[] = [];
  scanForForbiddenKeys(payload, "", financialFields, secretFields);
  return {
    clean: financialFields.length === 0 && secretFields.length === 0,
    financialFields,
    secretFields,
  };
}
