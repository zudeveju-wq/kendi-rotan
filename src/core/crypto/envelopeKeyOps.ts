import {
  DEFAULT_ARGON2ID_PARAMS,
  deriveKeyArgon2id,
  validateArgon2idParams,
  type Argon2idParams,
} from "./argon2id";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  concatBytes,
  constantTimeEqual,
  getWebCrypto,
  NonceRegistry,
  randomBytes,
  utf8ToBytes,
  zeroize,
} from "./encoding";
import { VaultCryptoError } from "./errors";
import {
  AES_GCM_IV_BYTES,
  AES_GCM_TAG_BYTES,
  DEFAULT_SALT_BYTES,
  VALID_RECORD_TYPES,
  buildEnvelopeAad,
  globalNonceRegistry,
  toArrayBuffer,
  validateEncryptedEnvelope,
  type EncryptedEnvelopeV2,
  type VaultRecordType,
} from "./envelope";

export interface EncryptWithKeyOptions {
  /** Kasa duzeyinde sabit Argon2id salt (en az 16 bayt veya base64). */
  salt: Uint8Array | string;
  kdfParams?: Argon2idParams;
  recordType?: VaultRecordType;
  keyVersion?: number;
  iv?: Uint8Array;
  nonceRegistry?: NonceRegistry;
}

export interface DecryptWithKeyOptions {
  /** Cihazda sakli kdfSalt verilirse gelen zarfin salt'iyla eslesmesi dogrulanir. */
  expectedSalt?: Uint8Array | string;
}

function normalizeSaltBytes(salt: Uint8Array | string): Uint8Array {
  const bytes = typeof salt === "string" ? base64ToBytes(salt) : new Uint8Array(salt);
  if (bytes.length < DEFAULT_SALT_BYTES) {
    throw new VaultCryptoError(
      "INVALID_SALT",
      `Zarf salt uzunlugu en az ${DEFAULT_SALT_BYTES} bayt olmalidir.`,
    );
  }
  return bytes;
}

function assertAesGcmKey(cryptoKey: CryptoKey, requiredUsage: "encrypt" | "decrypt"): void {
  if (
    !cryptoKey ||
    typeof cryptoKey !== "object" ||
    cryptoKey.type !== "secret" ||
    cryptoKey.algorithm?.name !== "AES-GCM" ||
    !Array.isArray(cryptoKey.usages) ||
    !cryptoKey.usages.includes(requiredUsage)
  ) {
    throw new VaultCryptoError(
      "INVALID_KEY",
      `Gecerli bir AES-256-GCM CryptoKey (${requiredUsage}) gereklidir.`,
    );
  }
}

/**
 * Kullanici sirrindan Argon2id ile 256-bit anahtar turetir ve
 * yalnizca cihaz icinde kullanilabilir, disa aktarilamaz (extractable: false) CryptoKey dondurur.
 */
export async function deriveNonExtractableVaultKey(
  secret: string | Uint8Array,
  salt: Uint8Array | string,
  kdfParams: Argon2idParams = DEFAULT_ARGON2ID_PARAMS,
): Promise<CryptoKey> {
  const saltBytes = normalizeSaltBytes(salt);
  validateArgon2idParams(kdfParams);
  const kdfKey = deriveKeyArgon2id(secret, saltBytes, kdfParams);
  try {
    const subtle = getWebCrypto().subtle;
    return await subtle.importKey(
      "raw",
      toArrayBuffer(kdfKey),
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    zeroize(kdfKey);
  }
}

/**
 * Cihazda sakli disa aktarilamaz CryptoKey + sabit kasa kdfSalt + her gonderimde
 * taze rastgele 96-bit AES-GCM IV ile v2 zarfi uretir.
 * Uretilen zarf standart decryptVaultRecord (parola ile) ve decryptWithKey ile %100 uyumludur.
 */
export async function encryptWithKey<T>(
  payload: T,
  cryptoKey: CryptoKey,
  options: EncryptWithKeyOptions,
): Promise<EncryptedEnvelopeV2> {
  assertAesGcmKey(cryptoKey, "encrypt");

  const recordType = options.recordType ?? "full_vault";
  const keyVersion = options.keyVersion ?? 1;
  const kdfParams = options.kdfParams ?? DEFAULT_ARGON2ID_PARAMS;
  const registry = options.nonceRegistry ?? globalNonceRegistry;

  if (!VALID_RECORD_TYPES.has(recordType)) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Gecersiz kayit turu.");
  }
  if (!Number.isInteger(keyVersion) || keyVersion < 1) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "keyVersion en az 1 olmalidir.");
  }
  validateArgon2idParams(kdfParams);

  const saltBytes = normalizeSaltBytes(options.salt);
  const ivBytes = options.iv ? new Uint8Array(options.iv) : randomBytes(AES_GCM_IV_BYTES);
  registry.registerOrThrow(ivBytes);

  const plaintextBytes = utf8ToBytes(JSON.stringify(payload));
  const aadBytes = buildEnvelopeAad({
    v: 2,
    alg: "AES-256-GCM",
    kdf: "Argon2id",
    pqKem: "ML-KEM-768-ready",
    keyVersion,
    recordType,
  });

  try {
    const subtle = getWebCrypto().subtle;
    const sealedBuffer = await subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(ivBytes),
        additionalData: toArrayBuffer(aadBytes),
        tagLength: AES_GCM_TAG_BYTES * 8,
      },
      cryptoKey,
      toArrayBuffer(plaintextBytes),
    );

    const sealedBytes = new Uint8Array(sealedBuffer);
    const cipherLen = sealedBytes.length - AES_GCM_TAG_BYTES;
    const ciphertextBytes = sealedBytes.subarray(0, cipherLen);
    const authTagBytes = sealedBytes.subarray(cipherLen);

    return {
      v: 2,
      alg: "AES-256-GCM",
      kdf: "Argon2id",
      kdfParams: { ...kdfParams },
      pqKem: "ML-KEM-768-ready",
      pqKemMeta: {
        standard: "FIPS-203",
        encapsulatedKey: null,
        keyId: null,
      },
      keyVersion,
      recordType,
      iv: bytesToBase64(ivBytes),
      salt: bytesToBase64(saltBytes),
      ciphertext: bytesToBase64(ciphertextBytes),
      authTag: bytesToBase64(authTagBytes),
    };
  } finally {
    zeroize(plaintextBytes);
  }
}

/**
 * Cihazda sakli CryptoKey ile v2 zarfini parola sormadan dogrular ve cozer.
 * Sunucudan farkli/eski salt'li zarf gelirse SALT_MISMATCH firlatir.
 */
export async function decryptWithKey<T>(
  envelopeInput: unknown,
  cryptoKey: CryptoKey,
  options: DecryptWithKeyOptions = {},
): Promise<T> {
  assertAesGcmKey(cryptoKey, "decrypt");
  const envelope = validateEncryptedEnvelope(envelopeInput);

  if (envelope.pqKem === "ML-KEM-768-hybrid") {
    throw new VaultCryptoError(
      "DECRYPTION_FAILED",
      "ML-KEM-768 hibrit zarfi cozmek icin parola ve KEM saglayicisi gereklidir.",
    );
  }

  if (options.expectedSalt !== undefined) {
    const expectedSaltBytes = normalizeSaltBytes(options.expectedSalt);
    const envelopeSaltBytes = base64ToBytes(envelope.salt);
    if (!constantTimeEqual(expectedSaltBytes, envelopeSaltBytes)) {
      throw new VaultCryptoError(
        "SALT_MISMATCH",
        "Sunucudaki zarf farkli bir KDF salt ile sifrelenmis; kasa anahtariyla tek seferlik dogrulama gereklidir.",
      );
    }
  }

  const ivBytes = base64ToBytes(envelope.iv);
  const ciphertextBytes = base64ToBytes(envelope.ciphertext);
  const authTagBytes = base64ToBytes(envelope.authTag);
  const sealedInput = concatBytes(ciphertextBytes, authTagBytes);
  const aadBytes = buildEnvelopeAad({
    v: envelope.v,
    alg: envelope.alg,
    kdf: envelope.kdf,
    pqKem: envelope.pqKem,
    keyVersion: envelope.keyVersion,
    recordType: envelope.recordType,
  });

  try {
    const subtle = getWebCrypto().subtle;
    const plainBuffer = await subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(ivBytes),
        additionalData: toArrayBuffer(aadBytes),
        tagLength: AES_GCM_TAG_BYTES * 8,
      },
      cryptoKey,
      toArrayBuffer(sealedInput),
    );
    const plainBytes = new Uint8Array(plainBuffer);
    try {
      return JSON.parse(bytesToUtf8(plainBytes)) as T;
    } finally {
      zeroize(plainBytes);
    }
  } catch (error) {
    if (error instanceof VaultCryptoError) {
      throw error;
    }
    throw new VaultCryptoError(
      "DECRYPTION_FAILED",
      "Cihaz anahtari ile sifre cozme basarisiz; kasa anahtari degismis veya veri butunlugu bozulmus.",
    );
  }
}
