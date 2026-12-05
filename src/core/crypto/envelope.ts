import {
  DEFAULT_ARGON2ID_PARAMS,
  deriveKeyArgon2id,
  validateArgon2idParams,
  type Argon2idParams,
} from "./argon2id";
import { blake2b } from "./blake2b";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  concatBytes,
  getWebCrypto,
  NonceRegistry,
  randomBytes,
  utf8ToBytes,
  zeroize,
} from "./encoding";
import { VaultCryptoError } from "./errors";

export type VaultRecordType =
  | "portfolio"
  | "transaction"
  | "cashflow"
  | "fire_settings"
  | "full_vault";

export type PqKemMode = "ML-KEM-768-ready" | "ML-KEM-768-hybrid";

export interface PqKemExtension {
  standard: "FIPS-203";
  encapsulatedKey: string | null;
  keyId: string | null;
}

/**
 * Sürümlü, kuantum hibrit (ML-KEM-768) genişlemeye hazır E2EE veri zarfı.
 * Sunucuda ve yedek dosyasında yalnızca bu zarf saklanır; düz metin tutulmaz.
 */
export interface EncryptedEnvelopeV2 {
  v: 2;
  alg: "AES-256-GCM";
  kdf: "Argon2id";
  kdfParams: Argon2idParams;
  pqKem: PqKemMode;
  pqKemMeta: PqKemExtension;
  keyVersion: number;
  recordType: VaultRecordType;
  iv: string;
  salt: string;
  ciphertext: string;
  authTag: string;
}

/**
 * Gelecekte FIPS 203 ML-KEM-768 hibrit anahtar sarmalamayı veri göçü gerektirmeden
 * takılabilir kılan sağlayıcı arayüzü.
 */
export interface HybridKemProvider {
  readonly algorithm: "ML-KEM-768";
  readonly keyId: string;
  encapsulate(): Promise<{ sharedSecret: Uint8Array; encapsulatedKey: Uint8Array }>;
  decapsulate(encapsulatedKey: Uint8Array): Promise<Uint8Array>;
}

export interface EncryptRecordOptions {
  recordType?: VaultRecordType;
  keyVersion?: number;
  kdfParams?: Argon2idParams;
  salt?: Uint8Array;
  iv?: Uint8Array;
  nonceRegistry?: NonceRegistry;
  hybridKemProvider?: HybridKemProvider;
}

export interface DecryptRecordOptions {
  hybridKemProvider?: HybridKemProvider;
}

export const VALID_RECORD_TYPES = new Set<VaultRecordType>([
  "portfolio",
  "transaction",
  "cashflow",
  "fire_settings",
  "full_vault",
]);

export const AES_GCM_IV_BYTES = 12;
export const AES_GCM_TAG_BYTES = 16;
export const DEFAULT_SALT_BYTES = 16;

export const globalNonceRegistry = new NonceRegistry();

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}

export function buildEnvelopeAad(meta: {
  v: 2;
  alg: "AES-256-GCM";
  kdf: "Argon2id";
  pqKem: PqKemMode;
  keyVersion: number;
  recordType: VaultRecordType;
}): Uint8Array {
  return utf8ToBytes(
    `kendi-rotan/e2ee/v${meta.v}|${meta.alg}|${meta.kdf}|${meta.pqKem}|kv:${meta.keyVersion}|rt:${meta.recordType}`,
  );
}

/**
 * Hibrit modda Argon2id anahtari ile ML-KEM-768 paylasilan sirrini
 * domain-separated Blake2b-256 ile birlestirir.
 */
function combineHybridKey(kdfKey: Uint8Array, pqSharedSecret: Uint8Array): Uint8Array {
  const domain = utf8ToBytes("kendi-rotan/hybrid-kdf/ML-KEM-768/v2");
  const combinedInput = concatBytes(domain, kdfKey, pqSharedSecret);
  try {
    return blake2b(combinedInput, 32);
  } finally {
    zeroize(combinedInput);
  }
}

export function validateEncryptedEnvelope(raw: unknown): EncryptedEnvelopeV2 {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Sifreli zarf nesne olmalidir.");
  }
  const env = raw as Record<string, unknown>;
  if (env.v !== 2) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Desteklenmeyen zarf surumu (v: 2 beklenir).");
  }
  if (env.alg !== "AES-256-GCM") {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Yalnizca AES-256-GCM algoritmasi desteklenir.");
  }
  if (env.kdf !== "Argon2id") {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Yalnizca Argon2id KDF desteklenir.");
  }
  if (env.pqKem !== "ML-KEM-768-ready" && env.pqKem !== "ML-KEM-768-hybrid") {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Gecersiz pqKem alani.");
  }
  if (
    typeof env.recordType !== "string" ||
    !VALID_RECORD_TYPES.has(env.recordType as VaultRecordType)
  ) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Gecersiz recordType alani.");
  }
  if (typeof env.keyVersion !== "number" || !Number.isInteger(env.keyVersion) || env.keyVersion < 1) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "keyVersion pozitif tamsayi olmalidir.");
  }

  validateArgon2idParams(env.kdfParams as Argon2idParams);

  const pqMeta = env.pqKemMeta as Record<string, unknown> | undefined;
  if (!pqMeta || typeof pqMeta !== "object" || pqMeta.standard !== "FIPS-203") {
    throw new VaultCryptoError("INVALID_ENVELOPE", "pqKemMeta.standard FIPS-203 olmalidir.");
  }

  const ivBytes = base64ToBytes(env.iv as string);
  if (ivBytes.length !== AES_GCM_IV_BYTES) {
    throw new VaultCryptoError("INVALID_IV", "Zarf IV uzunlugu 96-bit (12 bayt) olmalidir.");
  }
  const saltBytes = base64ToBytes(env.salt as string);
  if (saltBytes.length < DEFAULT_SALT_BYTES) {
    throw new VaultCryptoError("INVALID_SALT", "Zarf salt uzunlugu en az 16 bayt olmalidir.");
  }
  const tagBytes = base64ToBytes(env.authTag as string);
  if (tagBytes.length !== AES_GCM_TAG_BYTES) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "AES-GCM authTag 128-bit (16 bayt) olmalidir.");
  }
  const cipherBytes = base64ToBytes(env.ciphertext as string);
  if (cipherBytes.length === 0) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Zarf ciphertext bos olamaz.");
  }

  return env as unknown as EncryptedEnvelopeV2;
}

/**
 * Herhangi bir JSON serilestirilebilir kaydi (portfoy, islem, gelir-gider, FIRE)
 * cihazdan cikmadan benzersiz 96-bit IV ile AES-256-GCM sifreler.
 */
export async function encryptVaultRecord<T>(
  payload: T,
  secret: string | Uint8Array,
  options: EncryptRecordOptions = {},
): Promise<EncryptedEnvelopeV2> {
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

  const saltBytes = options.salt ? new Uint8Array(options.salt) : randomBytes(DEFAULT_SALT_BYTES);
  const ivBytes = options.iv ? new Uint8Array(options.iv) : randomBytes(AES_GCM_IV_BYTES);
  registry.registerOrThrow(ivBytes);

  const kdfKey = deriveKeyArgon2id(secret, saltBytes, kdfParams);
  let finalKey = kdfKey;
  let pqKem: PqKemMode = "ML-KEM-768-ready";
  let pqKemMeta: PqKemExtension = {
    standard: "FIPS-203",
    encapsulatedKey: null,
    keyId: null,
  };

  if (options.hybridKemProvider) {
    const { sharedSecret, encapsulatedKey } = await options.hybridKemProvider.encapsulate();
    finalKey = combineHybridKey(kdfKey, sharedSecret);
    zeroize(sharedSecret);
    pqKem = "ML-KEM-768-hybrid";
    pqKemMeta = {
      standard: "FIPS-203",
      encapsulatedKey: bytesToBase64(encapsulatedKey),
      keyId: options.hybridKemProvider.keyId,
    };
  }

  const plaintextBytes = utf8ToBytes(JSON.stringify(payload));
  const aadBytes = buildEnvelopeAad({
    v: 2,
    alg: "AES-256-GCM",
    kdf: "Argon2id",
    pqKem,
    keyVersion,
    recordType,
  });

  try {
    const subtle = getWebCrypto().subtle;
    const cryptoKey = await subtle.importKey(
      "raw",
      toArrayBuffer(finalKey),
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"],
    );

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
      pqKem,
      pqKemMeta,
      keyVersion,
      recordType,
      iv: bytesToBase64(ivBytes),
      salt: bytesToBase64(saltBytes),
      ciphertext: bytesToBase64(ciphertextBytes),
      authTag: bytesToBase64(authTagBytes),
    };
  } finally {
    zeroize(plaintextBytes);
    zeroize(kdfKey);
    if (finalKey !== kdfKey) {
      zeroize(finalKey);
    }
  }
}

/**
 * Sifreli v2 zarfini dogrular, Argon2id (ve varsa ML-KEM-768 hibrit) anahtari turetir
 * ve AES-256-GCM authTag + AAD dogrulamasiyla cozer.
 */
export async function decryptVaultRecord<T>(
  envelopeInput: unknown,
  secret: string | Uint8Array,
  options: DecryptRecordOptions = {},
): Promise<T> {
  const envelope = validateEncryptedEnvelope(envelopeInput);
  const ivBytes = base64ToBytes(envelope.iv);
  const saltBytes = base64ToBytes(envelope.salt);
  const ciphertextBytes = base64ToBytes(envelope.ciphertext);
  const authTagBytes = base64ToBytes(envelope.authTag);
  const sealedInput = concatBytes(ciphertextBytes, authTagBytes);

  const kdfKey = deriveKeyArgon2id(secret, saltBytes, envelope.kdfParams);
  let finalKey = kdfKey;

  if (envelope.pqKem === "ML-KEM-768-hybrid") {
    if (!options.hybridKemProvider || !envelope.pqKemMeta.encapsulatedKey) {
      zeroize(kdfKey);
      throw new VaultCryptoError(
        "DECRYPTION_FAILED",
        "ML-KEM-768 hibrit zarfi cozmek icin uyumlu KEM saglayicisi gereklidir.",
      );
    }
    const encapBytes = base64ToBytes(envelope.pqKemMeta.encapsulatedKey);
    const sharedSecret = await options.hybridKemProvider.decapsulate(encapBytes);
    finalKey = combineHybridKey(kdfKey, sharedSecret);
    zeroize(sharedSecret);
  }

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
    const cryptoKey = await subtle.importKey(
      "raw",
      toArrayBuffer(finalKey),
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );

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
      "Sifre cozme basarisiz: parola/kurtarma kodu yanlis veya veri butunlugu (authTag) bozulmus.",
    );
  } finally {
    zeroize(kdfKey);
    if (finalKey !== kdfKey) {
      zeroize(finalKey);
    }
  }
}

export {
  decryptWithKey,
  deriveNonExtractableVaultKey,
  encryptWithKey,
  type DecryptWithKeyOptions,
  type EncryptWithKeyOptions,
} from "./envelopeKeyOps";
