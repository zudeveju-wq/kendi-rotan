import type { Argon2idParams } from "./argon2id";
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
import { toArrayBuffer, type PqKemExtension, type PqKemMode } from "./envelope";
import { VaultCryptoError } from "./errors";
import {
  VAULT_DEK_BYTES,
  VAULT_ENVELOPE_V2_FORMAT,
  VAULT_ENVELOPE_V2_SCHEMA_VERSION,
  VAULT_GCM_TAG_BYTES,
  type UnifiedVaultEnvelopeV2,
  type UnifiedVaultEnvelopeV2Body,
  type VaultKeySlot,
  type VaultPassphraseKeySlot,
  type VaultRecoveryKeySlot,
} from "./vaultEnvelopeV2Types";
import { canonicalizeVaultJson } from "./vaultEnvelopeV2Validation";

const dekNonceRegistries = new WeakMap<CryptoKey, NonceRegistry>();

export function getDekNonceRegistry(dekKey: CryptoKey): NonceRegistry {
  let reg = dekNonceRegistries.get(dekKey);
  if (!reg) {
    reg = new NonceRegistry();
    dekNonceRegistries.set(dekKey, reg);
  }
  return reg;
}

export function generateVaultUuidV4(): string {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function buildVaultV2SlotAad(meta: {
  vaultId: string;
  slotId: string;
  type: "slot_passphrase" | "slot_recovery";
  kdfParams: Argon2idParams;
  salt: string;
}): Uint8Array {
  return utf8ToBytes(
    canonicalizeVaultJson({
      domain: `${VAULT_ENVELOPE_V2_FORMAT}|slot-aad`,
      schemaVersion: VAULT_ENVELOPE_V2_SCHEMA_VERSION,
      vaultId: meta.vaultId,
      slotId: meta.slotId,
      type: meta.type,
      wrapAlg: "AES-256-GCM",
      kdf: "Argon2id",
      kdfParams: meta.kdfParams,
      salt: meta.salt,
    }),
  );
}

export function buildVaultV2PayloadAad(meta: {
  vaultId: string;
  revisionId: string;
  parentRevisionId: string | null;
  pqKem: PqKemMode;
  pqKemMeta: PqKemExtension;
  keySlots: readonly VaultKeySlot[];
}): Uint8Array {
  return utf8ToBytes(
    canonicalizeVaultJson({
      domain: `${VAULT_ENVELOPE_V2_FORMAT}|payload-aad`,
      format: VAULT_ENVELOPE_V2_FORMAT,
      schemaVersion: VAULT_ENVELOPE_V2_SCHEMA_VERSION,
      vaultId: meta.vaultId,
      revisionId: meta.revisionId,
      parentRevisionId: meta.parentRevisionId,
      alg: "AES-256-GCM",
      pqKem: meta.pqKem,
      pqKemMeta: { standard: meta.pqKemMeta.standard, keyId: meta.pqKemMeta.keyId },
      keySlots: meta.keySlots,
    }),
  );
}

export async function computeVaultEnvelopeV2Integrity(body: UnifiedVaultEnvelopeV2Body): Promise<string> {
  const subtle = getWebCrypto().subtle;
  const digest = await subtle.digest("SHA-256", toArrayBuffer(utf8ToBytes(canonicalizeVaultJson(body))));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyVaultEnvelopeV2Integrity(envelope: UnifiedVaultEnvelopeV2): Promise<void> {
  const { integritySha256, ...body } = envelope;
  const actual = await computeVaultEnvelopeV2Integrity(body);
  if (!constantTimeEqual(utf8ToBytes(actual), utf8ToBytes(integritySha256))) {
    throw new VaultCryptoError(
      "INTEGRITY_MISMATCH",
      "Kasa zarfi butunluk dogrulamasi (SHA-256) basarisiz oldu; mevcut verileriniz korundu.",
    );
  }
}

export async function importAesGcmKey(rawKey: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> {
  return getWebCrypto().subtle.importKey(
    "raw",
    toArrayBuffer(rawKey),
    { name: "AES-GCM", length: 256 },
    false,
    usages,
  );
}

export async function wrapDekWithKek(
  rawDek: Uint8Array,
  kekBytes: Uint8Array,
  wrapIv: Uint8Array,
  slotAad: Uint8Array,
): Promise<{ wrappedDek: string; wrapAuthTag: string }> {
  const kekKey = await importAesGcmKey(kekBytes, ["encrypt"]);
  const sealed = new Uint8Array(
    await getWebCrypto().subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(wrapIv),
        additionalData: toArrayBuffer(slotAad),
        tagLength: VAULT_GCM_TAG_BYTES * 8,
      },
      kekKey,
      toArrayBuffer(rawDek),
    ),
  );
  const cipherLen = sealed.length - VAULT_GCM_TAG_BYTES;
  return {
    wrappedDek: bytesToBase64(sealed.subarray(0, cipherLen)),
    wrapAuthTag: bytesToBase64(sealed.subarray(cipherLen)),
  };
}

export async function unwrapDekWithKek(
  slot: VaultPassphraseKeySlot | VaultRecoveryKeySlot,
  kekBytes: Uint8Array,
  vaultId: string,
): Promise<Uint8Array> {
  const wrapIv = base64ToBytes(slot.wrapIv);
  const wrappedBytes = concatBytes(base64ToBytes(slot.wrappedDek), base64ToBytes(slot.wrapAuthTag));
  const slotAad = buildVaultV2SlotAad({
    vaultId,
    slotId: slot.slotId,
    type: slot.type,
    kdfParams: slot.kdfParams,
    salt: slot.salt,
  });
  try {
    const kekKey = await importAesGcmKey(kekBytes, ["decrypt"]);
    const plainBuffer = await getWebCrypto().subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(wrapIv),
        additionalData: toArrayBuffer(slotAad),
        tagLength: VAULT_GCM_TAG_BYTES * 8,
      },
      kekKey,
      toArrayBuffer(wrappedBytes),
    );
    const dekBytes = new Uint8Array(plainBuffer);
    if (dekBytes.length !== VAULT_DEK_BYTES) {
      zeroize(dekBytes);
      throw new VaultCryptoError("DECRYPTION_FAILED", "Cozulen veri anahtari uzunlugu gecersiz.");
    }
    return dekBytes;
  } catch (error) {
    if (error instanceof VaultCryptoError) throw error;
    throw new VaultCryptoError(
      "DECRYPTION_FAILED",
      "Kasa acilamadi: parola/kurtarma kodu yanlis veya anahtar yuvasi bozulmus.",
    );
  }
}

export async function decryptPayloadWithDek<T>(envelope: UnifiedVaultEnvelopeV2, dekKey: CryptoKey): Promise<T> {
  const ivBytes = base64ToBytes(envelope.iv);
  const sealedInput = concatBytes(base64ToBytes(envelope.ciphertext), base64ToBytes(envelope.authTag));
  const aadBytes = buildVaultV2PayloadAad({
    vaultId: envelope.vaultId,
    revisionId: envelope.revisionId,
    parentRevisionId: envelope.parentRevisionId,
    pqKem: envelope.pqKem,
    pqKemMeta: envelope.pqKemMeta,
    keySlots: envelope.keySlots,
  });
  try {
    const plainBuffer = await getWebCrypto().subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(ivBytes),
        additionalData: toArrayBuffer(aadBytes),
        tagLength: VAULT_GCM_TAG_BYTES * 8,
      },
      dekKey,
      toArrayBuffer(sealedInput),
    );
    const plainBytes = new Uint8Array(plainBuffer);
    try {
      return JSON.parse(bytesToUtf8(plainBytes)) as T;
    } finally {
      zeroize(plainBytes);
    }
  } catch (error) {
    if (error instanceof VaultCryptoError) throw error;
    throw new VaultCryptoError(
      "DECRYPTION_FAILED",
      "Kasa icerigi cozulemedi: butunluk etiketi veya ek dogrulama verisi (AAD) uyusmuyor.",
    );
  }
}
