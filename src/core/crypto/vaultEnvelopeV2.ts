import {
  DEFAULT_ARGON2ID_PARAMS,
  deriveKeyArgon2id,
  validateArgon2idParams,
  type Argon2idParams,
} from "./argon2id";
import {
  base64ToBytes,
  bytesToBase64,
  getWebCrypto,
  NonceRegistry,
  randomBytes,
  utf8ToBytes,
  zeroize,
} from "./encoding";
import { toArrayBuffer, type PqKemExtension, type PqKemMode } from "./envelope";
import { VaultCryptoError } from "./errors";
import {
  buildVaultV2PayloadAad,
  buildVaultV2SlotAad,
  computeVaultEnvelopeV2Integrity,
  decryptPayloadWithDek,
  generateVaultUuidV4,
  getDekNonceRegistry,
  importAesGcmKey,
  unwrapDekWithKek,
  verifyVaultEnvelopeV2Integrity,
  wrapDekWithKek,
} from "./vaultEnvelopeV2Primitives";
import {
  MIN_VAULT_PASSPHRASE_LENGTH,
  VAULT_DEK_BYTES,
  VAULT_ENVELOPE_V2_FORMAT,
  VAULT_ENVELOPE_V2_SCHEMA_VERSION,
  VAULT_GCM_IV_BYTES,
  VAULT_GCM_TAG_BYTES,
  VAULT_MIN_SALT_BYTES,
  VAULT_SLOT_RECOVERY_CODE_FORMAT,
  type UnifiedVaultEnvelopeV2,
  type UnifiedVaultEnvelopeV2Body,
  type VaultKeySlot,
  type VaultPassphraseKeySlot,
  type VaultRecoveryKeySlot,
  type VaultSessionKeyHandle,
} from "./vaultEnvelopeV2Types";
import { validateUnifiedVaultEnvelopeV2 } from "./vaultEnvelopeV2Validation";
import {
  formatVaultRecoveryCodeV2,
  generateVaultRecoveryCodeV2,
  isValidVaultRecoveryCodeV2,
  normalizeVaultRecoveryCodeV2,
} from "./vaultRecoveryCode";

export {
  buildVaultV2PayloadAad,
  buildVaultV2SlotAad,
  computeVaultEnvelopeV2Integrity,
  generateVaultUuidV4,
  verifyVaultEnvelopeV2Integrity,
};

export interface CreateVaultV2Input<T> {
  payload: T;
  passphrase: string;
  recoveryCode?: string;
  vaultId?: string;
  revisionId?: string;
  createdAt?: string;
  appVersion?: string;
  kdfParams?: Argon2idParams;
  iv?: Uint8Array;
  nonceRegistry?: NonceRegistry;
}

export interface CreateVaultV2Result {
  envelope: UnifiedVaultEnvelopeV2;
  recoveryCode: string;
  sessionKey: VaultSessionKeyHandle;
}

export async function createVaultV2<T>(input: CreateVaultV2Input<T>): Promise<CreateVaultV2Result> {
  const trimmedPassphrase = typeof input.passphrase === "string" ? input.passphrase.trim() : "";
  if (trimmedPassphrase.length < MIN_VAULT_PASSPHRASE_LENGTH) {
    throw new VaultCryptoError(
      "INVALID_PASSPHRASE",
      `Kasa parolasi en az ${MIN_VAULT_PASSPHRASE_LENGTH} karakter olmalidir.`,
    );
  }
  const kdfParams = input.kdfParams ?? DEFAULT_ARGON2ID_PARAMS;
  validateArgon2idParams(kdfParams);

  const recoveryCode = input.recoveryCode
    ? formatVaultRecoveryCodeV2(input.recoveryCode)
    : generateVaultRecoveryCodeV2();
  const normalizedRecovery = normalizeVaultRecoveryCodeV2(recoveryCode);

  const vaultId = input.vaultId ?? generateVaultUuidV4();
  const revisionId = input.revisionId ?? `rev-${generateVaultUuidV4()}`;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const appVersion = input.appVersion ?? process.env.NEXT_PUBLIC_APP_VERSION ?? "0.1.0";

  const rawDek = randomBytes(VAULT_DEK_BYTES);
  const passSalt = randomBytes(VAULT_MIN_SALT_BYTES);
  const recSalt = randomBytes(VAULT_MIN_SALT_BYTES);
  const passWrapIv = randomBytes(VAULT_GCM_IV_BYTES);
  const recWrapIv = randomBytes(VAULT_GCM_IV_BYTES);

  const passKek = deriveKeyArgon2id(`${VAULT_ENVELOPE_V2_FORMAT}|slot_passphrase|${trimmedPassphrase}`, passSalt, kdfParams);
  const recKek = deriveKeyArgon2id(`${VAULT_ENVELOPE_V2_FORMAT}|slot_recovery|${normalizedRecovery}`, recSalt, kdfParams);

  try {
    const passSaltB64 = bytesToBase64(passSalt);
    const recSaltB64 = bytesToBase64(recSalt);
    const passWrap = await wrapDekWithKek(
      rawDek,
      passKek,
      passWrapIv,
      buildVaultV2SlotAad({ vaultId, slotId: "passphrase-primary", type: "slot_passphrase", kdfParams, salt: passSaltB64 }),
    );
    const recWrap = await wrapDekWithKek(
      rawDek,
      recKek,
      recWrapIv,
      buildVaultV2SlotAad({ vaultId, slotId: "recovery-primary", type: "slot_recovery", kdfParams, salt: recSaltB64 }),
    );

    const keySlots: VaultKeySlot[] = [
      {
        slotId: "passphrase-primary",
        type: "slot_passphrase",
        kdf: "Argon2id",
        kdfParams: { ...kdfParams },
        salt: passSaltB64,
        wrapAlg: "AES-256-GCM",
        wrapIv: bytesToBase64(passWrapIv),
        wrappedDek: passWrap.wrappedDek,
        wrapAuthTag: passWrap.wrapAuthTag,
        createdAt,
      },
      {
        slotId: "recovery-primary",
        type: "slot_recovery",
        recoveryCodeFormat: VAULT_SLOT_RECOVERY_CODE_FORMAT,
        kdf: "Argon2id",
        kdfParams: { ...kdfParams },
        salt: recSaltB64,
        wrapAlg: "AES-256-GCM",
        wrapIv: bytesToBase64(recWrapIv),
        wrappedDek: recWrap.wrappedDek,
        wrapAuthTag: recWrap.wrapAuthTag,
        createdAt,
      },
    ];

    const dekKey = await importAesGcmKey(rawDek, ["encrypt", "decrypt"]);
    const pqKem: PqKemMode = "ML-KEM-768-ready";
    const pqKemMeta: PqKemExtension = { standard: "FIPS-203", encapsulatedKey: null, keyId: null };

    const handle: VaultSessionKeyHandle = {
      vaultId,
      dekKey,
      keySlots,
      latestRevisionId: revisionId,
      pqKem,
      pqKemMeta,
      appVersion,
    };

    const envelope = await sealVaultV2Revision({
      payload: input.payload,
      sessionKey: handle,
      revisionId,
      parentRevisionId: null,
      createdAt,
      iv: input.iv,
      nonceRegistry: input.nonceRegistry,
    });

    return { envelope, recoveryCode, sessionKey: handle };
  } finally {
    // Best-effort ara tampon temizligi; JS GC kopyalari icin garanti iddia edilmez.
    zeroize(rawDek);
    zeroize(passKek);
    zeroize(recKek);
  }
}

export interface SealVaultV2RevisionInput<T> {
  payload: T;
  sessionKey: VaultSessionKeyHandle;
  revisionId?: string;
  parentRevisionId?: string | null;
  createdAt?: string;
  iv?: Uint8Array;
  nonceRegistry?: NonceRegistry;
}

export async function sealVaultV2Revision<T>(input: SealVaultV2RevisionInput<T>): Promise<UnifiedVaultEnvelopeV2> {
  const { sessionKey } = input;
  if (!sessionKey?.dekKey || sessionKey.dekKey.type !== "secret" || sessionKey.dekKey.algorithm?.name !== "AES-GCM") {
    throw new VaultCryptoError("INVALID_KEY", "Gecerli bir RAM kasa oturum anahtari gereklidir.");
  }
  const revisionId = input.revisionId ?? `rev-${generateVaultUuidV4()}`;
  const parentRevisionId =
    input.parentRevisionId !== undefined ? input.parentRevisionId : sessionKey.latestRevisionId;
  const createdAt = input.createdAt ?? new Date().toISOString();

  const ivBytes = input.iv ? new Uint8Array(input.iv) : randomBytes(VAULT_GCM_IV_BYTES);
  const perKeyRegistry = getDekNonceRegistry(sessionKey.dekKey);
  perKeyRegistry.registerOrThrow(ivBytes);
  if (input.nonceRegistry && input.nonceRegistry !== perKeyRegistry) {
    input.nonceRegistry.registerOrThrow(ivBytes);
  }

  const aadBytes = buildVaultV2PayloadAad({
    vaultId: sessionKey.vaultId,
    revisionId,
    parentRevisionId,
    pqKem: sessionKey.pqKem,
    pqKemMeta: sessionKey.pqKemMeta,
    keySlots: sessionKey.keySlots,
  });
  const plaintextBytes = utf8ToBytes(JSON.stringify(input.payload));
  try {
    const sealed = new Uint8Array(
      await getWebCrypto().subtle.encrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(ivBytes),
          additionalData: toArrayBuffer(aadBytes),
          tagLength: VAULT_GCM_TAG_BYTES * 8,
        },
        sessionKey.dekKey,
        toArrayBuffer(plaintextBytes),
      ),
    );
    const cipherLen = sealed.length - VAULT_GCM_TAG_BYTES;
    const body: UnifiedVaultEnvelopeV2Body = {
      format: VAULT_ENVELOPE_V2_FORMAT,
      schemaVersion: VAULT_ENVELOPE_V2_SCHEMA_VERSION,
      vaultId: sessionKey.vaultId,
      revisionId,
      parentRevisionId,
      createdAt,
      appVersion: sessionKey.appVersion,
      alg: "AES-256-GCM",
      pqKem: sessionKey.pqKem,
      pqKemMeta: { ...sessionKey.pqKemMeta },
      keySlots: sessionKey.keySlots.map((slot) => ({ ...slot })),
      iv: bytesToBase64(ivBytes),
      ciphertext: bytesToBase64(sealed.subarray(0, cipherLen)),
      authTag: bytesToBase64(sealed.subarray(cipherLen)),
    };
    const integritySha256 = await computeVaultEnvelopeV2Integrity(body);
    return { ...body, integritySha256 };
  } finally {
    zeroize(plaintextBytes);
  }
}

export interface UnlockVaultV2Result<T> {
  payload: T;
  envelope: UnifiedVaultEnvelopeV2;
  sessionKey: VaultSessionKeyHandle;
}

async function unlockWithSlots<T>(
  envelope: UnifiedVaultEnvelopeV2,
  slots: ReadonlyArray<VaultPassphraseKeySlot | VaultRecoveryKeySlot>,
  secretPrefix: string,
  secretValue: string,
  fallbackMessage: string,
): Promise<UnlockVaultV2Result<T>> {
  let lastError: unknown = null;
  for (const slot of slots) {
    const kek = deriveKeyArgon2id(`${secretPrefix}${secretValue}`, base64ToBytes(slot.salt), slot.kdfParams);
    let rawDek: Uint8Array | null = null;
    try {
      rawDek = await unwrapDekWithKek(slot, kek, envelope.vaultId);
      const dekKey = await importAesGcmKey(rawDek, ["encrypt", "decrypt"]);
      const payload = await decryptPayloadWithDek<T>(envelope, dekKey);
      return {
        payload,
        envelope,
        sessionKey: {
          vaultId: envelope.vaultId,
          dekKey,
          keySlots: envelope.keySlots,
          latestRevisionId: envelope.revisionId,
          pqKem: envelope.pqKem,
          pqKemMeta: envelope.pqKemMeta,
          appVersion: envelope.appVersion,
        },
      };
    } catch (error) {
      lastError = error;
    } finally {
      zeroize(kek);
      if (rawDek) zeroize(rawDek);
    }
  }
  throw lastError instanceof VaultCryptoError
    ? lastError
    : new VaultCryptoError("DECRYPTION_FAILED", fallbackMessage);
}

export async function unlockVaultV2WithPassphrase<T>(
  rawEnvelope: string | unknown,
  passphrase: string,
): Promise<UnlockVaultV2Result<T>> {
  const trimmed = typeof passphrase === "string" ? passphrase.trim() : "";
  if (trimmed.length === 0) {
    throw new VaultCryptoError("INVALID_PASSPHRASE", "Kasa parolasi bos olamaz.");
  }
  const envelope = validateUnifiedVaultEnvelopeV2(rawEnvelope);
  await verifyVaultEnvelopeV2Integrity(envelope);

  const slots = envelope.keySlots.filter((s): s is VaultPassphraseKeySlot => s.type === "slot_passphrase");
  if (slots.length === 0) {
    throw new VaultCryptoError("SLOT_NOT_FOUND", "Bu kasa zarfinda etkin parola yuvasi bulunamadi.");
  }
  return unlockWithSlots<T>(
    envelope,
    slots,
    `${VAULT_ENVELOPE_V2_FORMAT}|slot_passphrase|`,
    trimmed,
    "Kasa parolasi dogrulanamadi.",
  );
}

export async function unlockVaultV2WithRecoveryCode<T>(
  rawEnvelope: string | unknown,
  recoveryCode: string,
): Promise<UnlockVaultV2Result<T>> {
  if (!isValidVaultRecoveryCodeV2(recoveryCode)) {
    throw new VaultCryptoError(
      "RECOVERY_CODE_MISMATCH",
      "Kurtarma kodu gecersiz bicimde. Lutfen 32 karakterlik kurtarma kodunu kontrol edin.",
    );
  }
  const normalized = normalizeVaultRecoveryCodeV2(recoveryCode);
  const envelope = validateUnifiedVaultEnvelopeV2(rawEnvelope);
  await verifyVaultEnvelopeV2Integrity(envelope);

  const slots = envelope.keySlots.filter((s): s is VaultRecoveryKeySlot => s.type === "slot_recovery");
  if (slots.length === 0) {
    throw new VaultCryptoError("SLOT_NOT_FOUND", "Bu kasa zarfinda bagimsiz kurtarma yuvasi bulunamadi.");
  }
  return unlockWithSlots<T>(
    envelope,
    slots,
    `${VAULT_ENVELOPE_V2_FORMAT}|slot_recovery|`,
    normalized,
    "Kurtarma kodu ile kasa acilamadi.",
  );
}

export async function decryptVaultV2WithSessionKey<T>(
  rawEnvelope: string | unknown,
  sessionKey: VaultSessionKeyHandle,
): Promise<{ payload: T; envelope: UnifiedVaultEnvelopeV2 }> {
  const envelope = validateUnifiedVaultEnvelopeV2(rawEnvelope);
  await verifyVaultEnvelopeV2Integrity(envelope);
  if (envelope.vaultId !== sessionKey.vaultId) {
    throw new VaultCryptoError("DECRYPTION_FAILED", "Oturum anahtari bu kasa kimligiyle eslesmiyor.");
  }
  const payload = await decryptPayloadWithDek<T>(envelope, sessionKey.dekKey);
  return { payload, envelope };
}
