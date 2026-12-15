export type VaultCryptoErrorCode =
  | "INVALID_PASSPHRASE"
  | "INVALID_KDF_PARAMS"
  | "INVALID_SALT"
  | "SALT_MISMATCH"
  | "INVALID_KEY"
  | "INVALID_IV"
  | "IV_REUSE_DETECTED"
  | "INVALID_ENVELOPE"
  | "INTEGRITY_MISMATCH"
  | "SLOT_NOT_FOUND"
  | "SESSION_LOCKED"
  | "SIZE_LIMIT_EXCEEDED"
  | "DECRYPTION_FAILED"
  | "INVALID_BACKUP_FORMAT"
  | "UNSUPPORTED_SCHEMA"
  | "RECOVERY_CODE_MISMATCH"
  | "WEBCRYPTO_UNAVAILABLE";

/**
 * E2EE kriptografi ve sifreli yedekleme islemlerinde acik, tipli ve guvenli hata sinifi.
 * Hata mesajlari asla parola, ham anahtar veya duz metin icermez.
 */
export class VaultCryptoError extends Error {
  public readonly code: VaultCryptoErrorCode;

  constructor(code: VaultCryptoErrorCode, message: string) {
    super(message);
    this.name = "VaultCryptoError";
    this.code = code;
  }
}

export type ZeroKnowledgeViolationCode =
  | "PLAINTEXT_FINANCIAL_FIELD"
  | "SECRET_MATERIAL_DETECTED"
  | "INVALID_VAULT_ENVELOPE";

/**
 * Sunucu/API sinirinda duz metin finansal veri veya ham sifre/anahtar tespit edildiginde
 * istegi aninda reddeden Zero-Knowledge Poka-Yoke hata sinifi.
 */
export class ZeroKnowledgeViolationError extends Error {
  public readonly code: ZeroKnowledgeViolationCode;
  public readonly offendingPaths: readonly string[];

  constructor(
    code: ZeroKnowledgeViolationCode,
    message: string,
    offendingPaths: readonly string[] = [],
  ) {
    super(message);
    this.name = "ZeroKnowledgeViolationError";
    this.code = code;
    this.offendingPaths = offendingPaths;
  }
}
