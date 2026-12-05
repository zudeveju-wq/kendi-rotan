export {
  VaultCryptoError,
  ZeroKnowledgeViolationError,
  type VaultCryptoErrorCode,
  type ZeroKnowledgeViolationCode,
} from "./errors";

export {
  NonceRegistry,
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  concatBytes,
  constantTimeEqual,
  randomBytes,
  utf8ToBytes,
  zeroize,
} from "./encoding";

export { blake2b, blake2bLong } from "./blake2b";

export {
  DEFAULT_ARGON2ID_PARAMS,
  MAX_ARGON2ID_ITERATIONS,
  MAX_ARGON2ID_MEMORY_KIB,
  MAX_ARGON2ID_PARALLELISM,
  MIN_ARGON2ID_ITERATIONS,
  MIN_ARGON2ID_MEMORY_KIB,
  MIN_ARGON2ID_PARALLELISM,
  MIN_ARGON2ID_SALT_BYTES,
  argon2idRaw,
  deriveKeyArgon2id,
  validateArgon2idParams,
  type Argon2idParams,
} from "./argon2id";

export {
  decryptVaultRecord,
  decryptWithKey,
  deriveNonExtractableVaultKey,
  encryptVaultRecord,
  encryptWithKey,
  validateEncryptedEnvelope,
  type DecryptRecordOptions,
  type DecryptWithKeyOptions,
  type EncryptRecordOptions,
  type EncryptWithKeyOptions,
  type EncryptedEnvelopeV2,
  type HybridKemProvider,
  type PqKemExtension,
  type PqKemMode,
  type VaultRecordType,
} from "./envelope";

export {
  assertZeroKnowledgeVaultPayload,
  inspectPlaintextLeakage,
  type ZeroKnowledgeVaultRequest,
} from "./zeroKnowledgeGuard";

export {
  RECOVERY_SCHEMA_V1,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  type EncryptedRecoveryBackup,
  type ExportEncryptedBackupInput,
  type ImportEncryptedBackupOptions,
  type ImportEncryptedBackupResult,
} from "./recoveryBackup";
