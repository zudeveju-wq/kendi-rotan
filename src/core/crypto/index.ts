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

export {
  CROCKFORD_BASE32_ALPHABET,
  LEGACY_RECOVERY_V1_ENTROPY_BITS,
  VAULT_RECOVERY_V2_CHAR_LENGTH,
  VAULT_RECOVERY_V2_ENTROPY_BITS,
  VAULT_RECOVERY_V2_ENTROPY_BYTES,
  encodeVaultRecoveryCodeV2FromBytes,
  formatVaultRecoveryCodeV2,
  generateVaultRecoveryCodeV2,
  isValidVaultRecoveryCodeV2,
  normalizeVaultRecoveryCodeV2,
} from "./vaultRecoveryCode";

export {
  MIN_VAULT_PASSPHRASE_LENGTH,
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
  type UnifiedVaultEnvelopeV2Body,
  type VaultKeySlot,
  type VaultKeySlotType,
  type VaultPassphraseKeySlot,
  type VaultRecoveryKeySlot,
  type VaultSessionKeyHandle,
  type VaultWebAuthnPrfKeySlotReserved,
} from "./vaultEnvelopeV2Types";

export {
  canonicalizeVaultJson,
  isUnifiedVaultEnvelopeV2,
  parseVaultEnvelopeV2Input,
  validateUnifiedVaultEnvelopeV2,
} from "./vaultEnvelopeV2Validation";

export {
  buildVaultV2PayloadAad,
  buildVaultV2SlotAad,
  computeVaultEnvelopeV2Integrity,
  createVaultV2,
  decryptVaultV2WithSessionKey,
  generateVaultUuidV4,
  sealVaultV2Revision,
  unlockVaultV2WithPassphrase,
  unlockVaultV2WithRecoveryCode,
  verifyVaultEnvelopeV2Integrity,
  type CreateVaultV2Input,
  type CreateVaultV2Result,
  type SealVaultV2RevisionInput,
  type UnlockVaultV2Result,
} from "./vaultEnvelopeV2";

export {
  DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS,
  RamVaultSession,
  type VaultSessionListener,
  type VaultSessionOptions,
} from "./vaultSession";
