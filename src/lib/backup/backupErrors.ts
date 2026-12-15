export type BackupErrorCode =
  | "INVALID_JSON"
  | "INVALID_STRUCTURE"
  | "MISSING_FIELD"
  | "UNSUPPORTED_VERSION"
  | "CHECKSUM_MISMATCH"
  | "PASSPHRASE_REQUIRED"
  | "INVALID_PASSPHRASE"
  | "DECRYPTION_FAILED"
  | "REMOTE_OVERWRITE_BLOCKED"
  | "TOO_LARGE"
  | "CRYPTO_UNAVAILABLE";

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.name = "BackupError";
    this.code = code;
  }
}
