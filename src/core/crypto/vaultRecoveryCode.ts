import { randomBytes } from "./encoding";
import { VaultCryptoError } from "./errors";

/**
 * Birlesik Kasa Zarfi v2 bagimsiz kurtarma kodu uretimi ve dogrulamasi.
 *
 * Entropi degerlendirmesi:
 * - Eski kendi-rotan/recovery/v1 kodu: 10 bayt = 80 bit entropi (16 Crockford Base32 karakteri).
 *   NIST SP 800-57 ve OWASP Cryptographic Storage / Key Management rehberlerinin
 *   simetrik/kurtarma anahtarlari icin istedigi >= 128 bit guvenlik gucunun altindadir.
 * - Yeni v2 kurtarma kodu: Web Crypto CSPRNG ile 20 bayt = 160 bit entropi
 *   (32 Crockford Base32 karakteri, 8x4 grup, tam 8-bit -> 5-bit hizalama: 20*8 = 32*5 = 160 bit).
 * - Eski v1 kurtarma kodlari recoveryBackup.ts icinde salt-okunur uyumluluk icin korunur.
 */

export const CROCKFORD_BASE32_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const LEGACY_RECOVERY_V1_ENTROPY_BITS = 80 as const;
export const VAULT_RECOVERY_V2_ENTROPY_BYTES = 20 as const;
export const VAULT_RECOVERY_V2_ENTROPY_BITS = 160 as const;
export const VAULT_RECOVERY_V2_CHAR_LENGTH = 32 as const;

const VAULT_RECOVERY_V2_BODY_PATTERN = /^[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{32}$/;

/**
 * Ham v2 kurtarma kodunu buyuk harfe cevirir, bosluk ve tireleri kaldirir.
 * Kullanici girisinde kucuk/buyuk harf ve grup ayraci toleransi saglar.
 */
export function normalizeVaultRecoveryCodeV2(raw: string): string {
  if (typeof raw !== "string") {
    throw new VaultCryptoError("INVALID_PASSPHRASE", "Kurtarma kodu metin olmalidir.");
  }
  return raw.trim().toUpperCase().replace(/[\s-]/g, "");
}

/**
 * 32 karakterlik Crockford Base32 kodunu 8 adet 4'lu gruba bicimlendirir.
 */
export function formatVaultRecoveryCodeV2(raw: string): string {
  const normalized = normalizeVaultRecoveryCodeV2(raw);
  if (!VAULT_RECOVERY_V2_BODY_PATTERN.test(normalized)) {
    throw new VaultCryptoError(
      "INVALID_PASSPHRASE",
      "v2 kurtarma kodu 32 karakterlik (160-bit) gecerli bir kurtarma kodu olmalidir.",
    );
  }
  const groups: string[] = [];
  for (let offset = 0; offset < normalized.length; offset += 4) {
    groups.push(normalized.slice(offset, offset + 4));
  }
  return groups.join("-");
}

/**
 * Verilen degerin 160-bit v2 kurtarma kodu bicimine uyup uymadigini dogrular.
 */
export function isValidVaultRecoveryCodeV2(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.includes("@")) {
    return false;
  }
  const normalized = raw.trim().toUpperCase().replace(/[\s-]/g, "");
  return VAULT_RECOVERY_V2_BODY_PATTERN.test(normalized);
}

/**
 * 20 baytlik (160-bit) CSPRNG entropisinden 32 karakterlik Crockford Base32
 * bagimsiz kurtarma kodu uretir (XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX).
 */
export function encodeVaultRecoveryCodeV2FromBytes(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array) || bytes.length !== VAULT_RECOVERY_V2_ENTROPY_BYTES) {
    throw new VaultCryptoError(
      "INVALID_ENVELOPE",
      `v2 kurtarma kodu icin tam olarak ${VAULT_RECOVERY_V2_ENTROPY_BYTES} bayt (160-bit) entropi gereklidir.`,
    );
  }
  let chars = "";
  let accumulator = 0;
  let bits = 0;
  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      chars += CROCKFORD_BASE32_ALPHABET[(accumulator >>> bits) & 31];
    }
  }
  if (chars.length !== VAULT_RECOVERY_V2_CHAR_LENGTH || bits !== 0) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Kurtarma kodu kodlamasi basarisiz oldu.");
  }
  return formatVaultRecoveryCodeV2(chars);
}

/**
 * Web Crypto CSPRNG (crypto.getRandomValues) ile 160-bit bagimsiz v2 kurtarma kodu uretir.
 */
export function generateVaultRecoveryCodeV2(entropyBytes?: Uint8Array): string {
  const bytes = entropyBytes ? new Uint8Array(entropyBytes) : randomBytes(VAULT_RECOVERY_V2_ENTROPY_BYTES);
  try {
    return encodeVaultRecoveryCodeV2FromBytes(bytes);
  } finally {
    bytes.fill(0);
  }
}
