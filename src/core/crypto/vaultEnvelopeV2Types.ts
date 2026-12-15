import type { Argon2idParams } from "./argon2id";
import type { PqKemExtension, PqKemMode } from "./envelope";

export const VAULT_ENVELOPE_V2_FORMAT = "kendi-rotan/vault-e2ee/v2" as const;
export const VAULT_ENVELOPE_V2_SCHEMA_VERSION = 2 as const;
export const VAULT_ENVELOPE_V2_MAX_BYTES = 10 * 1024 * 1024;
export const VAULT_ENVELOPE_V2_MAX_SLOTS = 8;
export const MIN_VAULT_PASSPHRASE_LENGTH = 10;
export const VAULT_DEK_BYTES = 32;
export const VAULT_GCM_IV_BYTES = 12;
export const VAULT_GCM_TAG_BYTES = 16;
export const VAULT_MIN_SALT_BYTES = 16;
export const VAULT_SLOT_RECOVERY_CODE_FORMAT = "crockford-base32-160" as const;

export type VaultKeySlotType = "slot_passphrase" | "slot_recovery" | "slot_webauthn_prf";

export interface VaultPassphraseKeySlot {
  slotId: string;
  type: "slot_passphrase";
  kdf: "Argon2id";
  kdfParams: Argon2idParams;
  salt: string;
  wrapAlg: "AES-256-GCM";
  wrapIv: string;
  wrappedDek: string;
  wrapAuthTag: string;
  createdAt: string;
}

export interface VaultRecoveryKeySlot {
  slotId: string;
  type: "slot_recovery";
  recoveryCodeFormat: typeof VAULT_SLOT_RECOVERY_CODE_FORMAT;
  kdf: "Argon2id";
  kdfParams: Argon2idParams;
  salt: string;
  wrapAlg: "AES-256-GCM";
  wrapIv: string;
  wrappedDek: string;
  wrapAuthTag: string;
  createdAt: string;
}

/**
 * Paket 3.2.1-3 (WebAuthn PRF) icin semada ayrilmis genisleme yuvasi.
 * Paket 3.2.1-1 kapsaminda etkin bir acma/yazma ozelligi olarak sunulmaz.
 */
export interface VaultWebAuthnPrfKeySlotReserved {
  slotId: string;
  type: "slot_webauthn_prf";
  status: "reserved";
  credentialId: string;
  hkdfInfo: string;
  salt: string;
  wrapAlg: "AES-256-GCM";
  wrapIv: string;
  wrappedDek: string;
  wrapAuthTag: string;
  createdAt: string;
}

export type VaultKeySlot =
  | VaultPassphraseKeySlot
  | VaultRecoveryKeySlot
  | VaultWebAuthnPrfKeySlotReserved;

/**
 * Birlesik Kasa Zarfi v2 (kendi-rotan/vault-e2ee/v2).
 *
 * AAD (Additional Authenticated Data) kapsam belgesi:
 * 1) Veri sifreleme AAD'si (buildVaultV2PayloadAad):
 *    format, schemaVersion, vaultId, revisionId, parentRevisionId, alg,
 *    pqKem, pqKemMeta.standard, pqKemMeta.keyId ve tum keySlots kayitlarinin
 *    kanonik baglayicisini (slotId, type, kdf/recoveryCodeFormat/status, kdfParams,
 *    salt, wrapAlg, wrapIv, wrappedDek, wrapAuthTag) dogrudan AES-256-GCM etiketine baglar.
 * 2) Anahtar yuvasi sarma AAD'si (buildVaultV2SlotAad):
 *    format, schemaVersion, vaultId, slotId, type, wrapAlg, kdf/kdfParams ve salt
 *    alanlarini ilgili DEK sarma AES-256-GCM etiketine baglar.
 */
export interface UnifiedVaultEnvelopeV2Body {
  format: typeof VAULT_ENVELOPE_V2_FORMAT;
  schemaVersion: typeof VAULT_ENVELOPE_V2_SCHEMA_VERSION;
  vaultId: string;
  revisionId: string;
  parentRevisionId: string | null;
  createdAt: string;
  appVersion: string;
  alg: "AES-256-GCM";
  pqKem: PqKemMode;
  pqKemMeta: PqKemExtension;
  keySlots: VaultKeySlot[];
  iv: string;
  ciphertext: string;
  authTag: string;
}

export interface UnifiedVaultEnvelopeV2 extends UnifiedVaultEnvelopeV2Body {
  integritySha256: string;
}

/**
 * Yalnizca RAM'de yasayan, disa aktarilamaz (extractable: false) DEK oturum tutamaci.
 * Acik parola, kurtarma kodu veya ham DEK baytlari bu nesnede tutulmaz.
 */
export interface VaultSessionKeyHandle {
  readonly vaultId: string;
  readonly dekKey: CryptoKey;
  readonly keySlots: readonly VaultKeySlot[];
  readonly latestRevisionId: string;
  readonly pqKem: PqKemMode;
  readonly pqKemMeta: PqKemExtension;
  readonly appVersion: string;
}
