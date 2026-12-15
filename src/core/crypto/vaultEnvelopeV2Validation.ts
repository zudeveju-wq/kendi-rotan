import { isValidDeviceId } from "@/core/finance/anonymousSession";
import { validateArgon2idParams, type Argon2idParams } from "./argon2id";
import { base64ToBytes, utf8ToBytes } from "./encoding";
import { VaultCryptoError } from "./errors";
import {
  VAULT_DEK_BYTES,
  VAULT_ENVELOPE_V2_FORMAT,
  VAULT_ENVELOPE_V2_MAX_BYTES,
  VAULT_ENVELOPE_V2_MAX_SLOTS,
  VAULT_ENVELOPE_V2_SCHEMA_VERSION,
  VAULT_GCM_IV_BYTES,
  VAULT_GCM_TAG_BYTES,
  VAULT_MIN_SALT_BYTES,
  VAULT_SLOT_RECOVERY_CODE_FORMAT,
  type UnifiedVaultEnvelopeV2,
  type VaultKeySlot,
  type VaultPassphraseKeySlot,
  type VaultRecoveryKeySlot,
  type VaultWebAuthnPrfKeySlotReserved,
} from "./vaultEnvelopeV2Types";

const SAFE_ID_PATTERN = /^[A-Za-z0-9._-]{4,128}$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const MAX_CANONICAL_DEPTH = 32;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ownProp(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function assertIsoDate(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new VaultCryptoError("INVALID_ENVELOPE", `${label} gecerli ISO-8601 tarih olmalidir.`);
  }
  return value;
}

function assertSafeId(value: unknown, label: string): string {
  if (typeof value !== "string" || !SAFE_ID_PATTERN.test(value)) {
    throw new VaultCryptoError("INVALID_ENVELOPE", `${label} gecersiz bicimde.`);
  }
  return value;
}

function assertBase64ExactBytes(value: unknown, expectedBytes: number, code: "INVALID_IV" | "INVALID_ENVELOPE", label: string): string {
  if (typeof value !== "string") {
    throw new VaultCryptoError(code, `${label} gecerli base64 metin olmalidir.`);
  }
  const bytes = base64ToBytes(value);
  if (bytes.length !== expectedBytes) {
    throw new VaultCryptoError(code, `${label} tam olarak ${expectedBytes} bayt olmalidir.`);
  }
  return value;
}

function assertBase64MinBytes(value: unknown, minBytes: number, code: "INVALID_SALT" | "INVALID_ENVELOPE", label: string): string {
  if (typeof value !== "string") {
    throw new VaultCryptoError(code, `${label} gecerli base64 metin olmalidir.`);
  }
  const bytes = base64ToBytes(value);
  if (bytes.length < minBytes) {
    throw new VaultCryptoError(code, `${label} en az ${minBytes} bayt olmalidir.`);
  }
  return value;
}

function validateOwnArgon2idParams(raw: unknown): Argon2idParams {
  if (!isPlainObject(raw)) {
    throw new VaultCryptoError("INVALID_KDF_PARAMS", "Argon2id parametreleri nesne olmalidir.");
  }
  const memoryKiB = ownProp(raw, "memoryKiB");
  const iterations = ownProp(raw, "iterations");
  const parallelism = ownProp(raw, "parallelism");
  const hashLength = ownProp(raw, "hashLength");
  const candidate = {
    memoryKiB: memoryKiB as number,
    iterations: iterations as number,
    parallelism: parallelism as number,
    hashLength: hashLength as 32,
  };
  validateArgon2idParams(candidate);
  return candidate;
}

function validateVaultKeySlot(raw: unknown, index: number): VaultKeySlot {
  if (!isPlainObject(raw)) {
    throw new VaultCryptoError("INVALID_ENVELOPE", `keySlots[${index}] nesne olmalidir.`);
  }
  const slotId = assertSafeId(ownProp(raw, "slotId"), `keySlots[${index}].slotId`);
  const slotType = ownProp(raw, "type");
  const wrapAlg = ownProp(raw, "wrapAlg");
  if (wrapAlg !== "AES-256-GCM") {
    throw new VaultCryptoError("INVALID_ENVELOPE", `keySlots[${index}].wrapAlg AES-256-GCM olmalidir.`);
  }
  const salt = assertBase64MinBytes(ownProp(raw, "salt"), VAULT_MIN_SALT_BYTES, "INVALID_SALT", `keySlots[${index}].salt`);
  const wrapIv = assertBase64ExactBytes(ownProp(raw, "wrapIv"), VAULT_GCM_IV_BYTES, "INVALID_IV", `keySlots[${index}].wrapIv`);
  const wrappedDek = assertBase64ExactBytes(ownProp(raw, "wrappedDek"), VAULT_DEK_BYTES, "INVALID_ENVELOPE", `keySlots[${index}].wrappedDek`);
  const wrapAuthTag = assertBase64ExactBytes(ownProp(raw, "wrapAuthTag"), VAULT_GCM_TAG_BYTES, "INVALID_ENVELOPE", `keySlots[${index}].wrapAuthTag`);
  const createdAt = assertIsoDate(ownProp(raw, "createdAt"), `keySlots[${index}].createdAt`);

  if (slotType === "slot_passphrase") {
    if (ownProp(raw, "kdf") !== "Argon2id") {
      throw new VaultCryptoError("INVALID_KDF_PARAMS", `keySlots[${index}].kdf Argon2id olmalidir.`);
    }
    const kdfParams = validateOwnArgon2idParams(ownProp(raw, "kdfParams"));
    const slot: VaultPassphraseKeySlot = {
      slotId,
      type: "slot_passphrase",
      kdf: "Argon2id",
      kdfParams,
      salt,
      wrapAlg: "AES-256-GCM",
      wrapIv,
      wrappedDek,
      wrapAuthTag,
      createdAt,
    };
    return slot;
  }

  if (slotType === "slot_recovery") {
    if (ownProp(raw, "recoveryCodeFormat") !== VAULT_SLOT_RECOVERY_CODE_FORMAT) {
      throw new VaultCryptoError("UNSUPPORTED_SCHEMA", `keySlots[${index}].recoveryCodeFormat desteklenmiyor.`);
    }
    if (ownProp(raw, "kdf") !== "Argon2id") {
      throw new VaultCryptoError("INVALID_KDF_PARAMS", `keySlots[${index}].kdf Argon2id olmalidir.`);
    }
    const kdfParams = validateOwnArgon2idParams(ownProp(raw, "kdfParams"));
    const slot: VaultRecoveryKeySlot = {
      slotId,
      type: "slot_recovery",
      recoveryCodeFormat: VAULT_SLOT_RECOVERY_CODE_FORMAT,
      kdf: "Argon2id",
      kdfParams,
      salt,
      wrapAlg: "AES-256-GCM",
      wrapIv,
      wrappedDek,
      wrapAuthTag,
      createdAt,
    };
    return slot;
  }

  if (slotType === "slot_webauthn_prf") {
    if (ownProp(raw, "status") !== "reserved") {
      throw new VaultCryptoError("UNSUPPORTED_SCHEMA", "WebAuthn PRF anahtar yuvasi bu surumde etkin degildir.");
    }
    const credentialId = assertSafeId(ownProp(raw, "credentialId"), `keySlots[${index}].credentialId`);
    const hkdfInfo = ownProp(raw, "hkdfInfo");
    if (typeof hkdfInfo !== "string" || hkdfInfo.trim().length === 0 || hkdfInfo.length > 256) {
      throw new VaultCryptoError("INVALID_ENVELOPE", `keySlots[${index}].hkdfInfo gecersiz.`);
    }
    const slot: VaultWebAuthnPrfKeySlotReserved = {
      slotId,
      type: "slot_webauthn_prf",
      status: "reserved",
      credentialId,
      hkdfInfo,
      salt,
      wrapAlg: "AES-256-GCM",
      wrapIv,
      wrappedDek,
      wrapAuthTag,
      createdAt,
    };
    return slot;
  }

  throw new VaultCryptoError("UNSUPPORTED_SCHEMA", `keySlots[${index}].type desteklenmiyor.`);
}

export function canonicalizeVaultJson(value: unknown, depth = 0): string {
  if (depth > MAX_CANONICAL_DEPTH) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Zarf JSON derinligi guvenlik sinirini asiyor.");
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : canonicalizeVaultJson(item, depth + 1))).join(",")}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
      .filter((key) => Object.hasOwn(value, key) && value[key] !== undefined)
      .sort();
    const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalizeVaultJson(value[key], depth + 1)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function parseVaultEnvelopeV2Input(raw: string | unknown): unknown {
  if (typeof raw !== "string") {
    return raw;
  }
  if (utf8ToBytes(raw).length > VAULT_ENVELOPE_V2_MAX_BYTES) {
    throw new VaultCryptoError("SIZE_LIMIT_EXCEEDED", "Birlesik kasa zarfi 10 MB boyut sinirini asiyor.");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Birlesik kasa zarfi gecerli JSON degil.");
  }
}

export function isUnifiedVaultEnvelopeV2(raw: string | unknown): boolean {
  try {
    const parsed = parseVaultEnvelopeV2Input(raw);
    return isPlainObject(parsed) && ownProp(parsed, "format") === VAULT_ENVELOPE_V2_FORMAT;
  } catch {
    return false;
  }
}

/**
 * Birlesik Kasa Zarfi v2'nin tum alanlarini, boyut sinirlarini ve kriptografik
 * parametrelerini herhangi bir KDF/cozme isleminden ONCE siki sekilde dogrular.
 */
export function validateUnifiedVaultEnvelopeV2(raw: string | unknown): UnifiedVaultEnvelopeV2 {
  const parsed = parseVaultEnvelopeV2Input(raw);
  if (!isPlainObject(parsed)) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Birlesik kasa zarfi nesne olmalidir.");
  }

  const format = ownProp(parsed, "format");
  if (format !== VAULT_ENVELOPE_V2_FORMAT) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Desteklenmeyen zarf bicimi.");
  }

  const schemaVersion = ownProp(parsed, "schemaVersion");
  if (schemaVersion !== VAULT_ENVELOPE_V2_SCHEMA_VERSION) {
    throw new VaultCryptoError(
      "UNSUPPORTED_SCHEMA",
      "Desteklenmeyen kasa zarf surumu. Uygulamayi guncelleyip tekrar deneyin.",
    );
  }

  const vaultId = ownProp(parsed, "vaultId");
  if (!isValidDeviceId(vaultId)) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "vaultId gecerli UUID v4 olmalidir.");
  }
  const revisionId = assertSafeId(ownProp(parsed, "revisionId"), "revisionId");
  const rawParent = ownProp(parsed, "parentRevisionId");
  let parentRevisionId: string | null;
  if (rawParent === null) {
    parentRevisionId = null;
  } else {
    parentRevisionId = assertSafeId(rawParent, "parentRevisionId");
    if (parentRevisionId === revisionId) {
      throw new VaultCryptoError("INVALID_ENVELOPE", "parentRevisionId ile revisionId ayni olamaz.");
    }
  }

  const createdAt = assertIsoDate(ownProp(parsed, "createdAt"), "createdAt");
  const appVersion = ownProp(parsed, "appVersion");
  if (typeof appVersion !== "string" || appVersion.trim().length === 0 || appVersion.length > 64) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "appVersion gecersiz.");
  }
  if (ownProp(parsed, "alg") !== "AES-256-GCM") {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Yalnizca AES-256-GCM desteklenir.");
  }
  const pqKem = ownProp(parsed, "pqKem");
  if (pqKem !== "ML-KEM-768-ready" && pqKem !== "ML-KEM-768-hybrid") {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Gecersiz pqKem alani.");
  }
  const rawPqMeta = ownProp(parsed, "pqKemMeta");
  if (!isPlainObject(rawPqMeta) || ownProp(rawPqMeta, "standard") !== "FIPS-203") {
    throw new VaultCryptoError("INVALID_ENVELOPE", "pqKemMeta.standard FIPS-203 olmalidir.");
  }
  const encapKey = ownProp(rawPqMeta, "encapsulatedKey");
  const keyId = ownProp(rawPqMeta, "keyId");
  if ((encapKey !== null && typeof encapKey !== "string") || (keyId !== null && typeof keyId !== "string")) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "pqKemMeta alanlari gecersiz.");
  }

  const rawSlots = ownProp(parsed, "keySlots");
  if (!Array.isArray(rawSlots) || rawSlots.length === 0 || rawSlots.length > VAULT_ENVELOPE_V2_MAX_SLOTS) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "keySlots 1 ile 8 arasinda anahtar yuvasi icermelidir.");
  }
  const seenSlotIds = new Set<string>();
  const keySlots: VaultKeySlot[] = [];
  for (let i = 0; i < rawSlots.length; i += 1) {
    const validatedSlot = validateVaultKeySlot(rawSlots[i], i);
    if (seenSlotIds.has(validatedSlot.slotId)) {
      throw new VaultCryptoError("INVALID_ENVELOPE", `Yinelenen slotId tespit edildi: ${validatedSlot.slotId}`);
    }
    seenSlotIds.add(validatedSlot.slotId);
    keySlots.push(validatedSlot);
  }

  const iv = assertBase64ExactBytes(ownProp(parsed, "iv"), VAULT_GCM_IV_BYTES, "INVALID_IV", "iv");
  const authTag = assertBase64ExactBytes(ownProp(parsed, "authTag"), VAULT_GCM_TAG_BYTES, "INVALID_ENVELOPE", "authTag");
  const ciphertext = ownProp(parsed, "ciphertext");
  if (typeof ciphertext !== "string" || base64ToBytes(ciphertext).length === 0) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "ciphertext bos veya gecersiz.");
  }
  const integritySha256 = ownProp(parsed, "integritySha256");
  if (typeof integritySha256 !== "string" || !SHA256_HEX_PATTERN.test(integritySha256)) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "integritySha256 gecerli SHA-256 ozeti olmalidir.");
  }

  return {
    format: VAULT_ENVELOPE_V2_FORMAT,
    schemaVersion: VAULT_ENVELOPE_V2_SCHEMA_VERSION,
    vaultId: vaultId as string,
    revisionId,
    parentRevisionId,
    createdAt,
    appVersion,
    alg: "AES-256-GCM",
    pqKem,
    pqKemMeta: {
      standard: "FIPS-203",
      encapsulatedKey: encapKey,
      keyId,
    },
    keySlots,
    iv,
    ciphertext,
    authTag,
    integritySha256,
  };
}
