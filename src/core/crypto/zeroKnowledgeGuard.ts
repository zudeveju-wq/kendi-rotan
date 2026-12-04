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
  "tutar",
  "balance",
  "bakiye",
  "marketvaluetry",
  "marketvalueusd",
  "quantity",
  "adet",
  "unitprice",
  "unitcost",
  "price",
  "fiyat",
  "cost",
  "maliyet",
  "feeamount",
  "symbol",
  "sembol",
  "ticker",
  "assetname",
  "txname",
  "transactionname",
  "islemadi",
  "holdings",
  "cashflows",
  "transactions",
  "snapshots",
  "snapshot",
  "networthsnapshots",
  "annualexpense",
  "annualexpensetarget",
  "monthlyincome",
  "monthlyexpense",
  "monthlysavings",
  "monthlysavingstarget",
  "income",
  "expense",
  "salary",
  "networth",
  "portfolio",
  "dividendamount",
  "bescontribution",
  "pnltry",
  "pnlusd",
  "firesettings",
  "category",
  "note",
  "notes",
  "description",
  "memo",
]);

/** Sunucuya asla gonderilmemesi gereken istemci tarafi gizli anahtar / parola alanlari. */
const FORBIDDEN_SECRET_KEYS = new Set<string>([
  "password",
  "passphrase",
  "parola",
  "sifre",
  "recoverycode",
  "kurtarmakodu",
  "rawkey",
  "masterkey",
  "privatekey",
  "secretkey",
  "encryptionkey",
  "decryptionkey",
  "kdfsecret",
  "secret",
  "key",
  "token",
  "seed",
  "mnemonic",
  "plaintext",
]);

const ALLOWED_ENVELOPE_KEYS = new Set<string>([
  "v",
  "alg",
  "kdf",
  "kdfParams",
  "pqKem",
  "pqKemMeta",
  "keyVersion",
  "recordType",
  "iv",
  "salt",
  "ciphertext",
  "authTag",
]);

const RECOVERY_CODE_VALUE_PATTERN = /\b[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}\b/;
const PLAINTEXT_SECRET_VALUE_PATTERN = /BEGIN\s+(?:RSA\s+|EC\s+)?PRIVATE\s+KEY|kendi-rotan\/recovery\/v1/i;
const PLAINTEXT_FINANCIAL_JSON_PATTERN = /"(?:costTry|marketValueTry|holdings|cashflows|netWorthSnapshots|annualExpense|symbol)"\s*:/i;

export interface ZeroKnowledgeVaultRequest {
  deviceId: string;
  envelope: EncryptedEnvelopeV2;
  expectedVersion?: number;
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
    if (typeof value === "string") {
      if (RECOVERY_CODE_VALUE_PATTERN.test(value) || PLAINTEXT_SECRET_VALUE_PATTERN.test(value)) {
        secretHits.push(nextPath);
      } else if (PLAINTEXT_FINANCIAL_JSON_PATTERN.test(value)) {
        financialHits.push(nextPath);
      }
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
  const allowedTopKeys = new Set(["deviceId", "envelope", "expectedVersion"]);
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

  let expectedVersion: number | undefined;
  if (record.expectedVersion !== undefined) {
    if (
      typeof record.expectedVersion !== "number" ||
      !Number.isInteger(record.expectedVersion) ||
      record.expectedVersion < 0
    ) {
      throw new ZeroKnowledgeViolationError(
        "INVALID_VAULT_ENVELOPE",
        "expectedVersion 0 veya pozitif tamsayi olmalidir.",
        ["expectedVersion"],
      );
    }
    expectedVersion = record.expectedVersion;
  }

  if (
    record.envelope &&
    typeof record.envelope === "object" &&
    !Array.isArray(record.envelope)
  ) {
    const extraEnvelopeKeys = Object.keys(record.envelope as Record<string, unknown>).filter(
      (k) => !ALLOWED_ENVELOPE_KEYS.has(k),
    );
    if (extraEnvelopeKeys.length > 0) {
      throw new ZeroKnowledgeViolationError(
        "INVALID_VAULT_ENVELOPE",
        `Sifreli zarfta izin verilmeyen alanlar tespit edildi (${extraEnvelopeKeys.join(", ")}).`,
        extraEnvelopeKeys.map((k) => `envelope.${k}`),
      );
    }
  }

  try {
    const envelope = validateEncryptedEnvelope(record.envelope);
    return {
      deviceId: record.deviceId,
      envelope,
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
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
