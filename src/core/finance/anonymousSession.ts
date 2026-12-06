import type { AnonymousDeviceSession } from "./types";

/** Kimlik uretimi entropi enjekte edilir; cekirdek kendi rastgeleligini uretmez. */
export interface EntropySource {
  nextBytes(length: number): Uint8Array;
}

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const RECOVERY_BODY = /^[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{16}$/;
const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH_HEX = /^[0-9a-f]{64}$/;
const HASH_PREFIX = "kendi-rotan/recovery/v1\n";
const DEVICE_ID_HASH_PREFIX = "kendi-rotan/vault-device-id/v1\n";
const VAULT_AUTH_PROOF_PREFIX = "kendi-rotan/vault-auth-proof/v1\n";
const VAULT_AUTH_HASH_PREFIX = "kendi-rotan/vault-auth-hash/v1\n";

const SHA_H = Uint32Array.from([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);
const SHA_K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function fail(message: string): never {
  throw new Error(message);
}

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Hex(text: string): string {
  const data = new TextEncoder().encode(text);
  const mod = (data.length + 1) % 64;
  const zeroCount = mod <= 56 ? 56 - mod : 120 - mod;
  const padded = new Uint8Array(data.length + 1 + zeroCount + 8);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLength = data.length * 8;
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(padded.length - 4, bitLength >>> 0);

  const hash = SHA_H.slice();
  const words = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4);
    }
    for (let index = 16; index < 64; index += 1) {
      const s0 = rotateRight(words[index - 15], 7) ^ rotateRight(words[index - 15], 18) ^ (words[index - 15] >>> 3);
      const s1 = rotateRight(words[index - 2], 17) ^ rotateRight(words[index - 2], 19) ^ (words[index - 2] >>> 10);
      words[index] = (words[index - 16] + s0 + words[index - 7] + s1) >>> 0;
    }
    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + choose + SHA_K[index] + words[index]) >>> 0;
      const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  let hex = "";
  for (const value of hash) {
    hex += value.toString(16).padStart(8, "0");
  }
  return hex;
}

function takeBytes(source: EntropySource, length: number): Uint8Array {
  if (!source || typeof source.nextBytes !== "function") {
    fail("Entropi kaynagi gereklidir.");
  }
  const bytes = source.nextBytes(length);
  if (!(bytes instanceof Uint8Array) || bytes.length !== length) {
    fail("Entropi kaynagi istenen uzunlukta bayt dondurmelidir.");
  }
  return bytes;
}

function deviceIdFromBytes(bytes: Uint8Array): string {
  const copy = new Uint8Array(bytes);
  copy[6] = (copy[6] & 0x0f) | 0x40;
  copy[8] = (copy[8] & 0x3f) | 0x80;
  const hex = Array.from(copy, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function recoveryCodeFromBytes(bytes: Uint8Array): string {
  let chars = "";
  let accumulator = 0;
  let bits = 0;
  for (const value of bytes) {
    accumulator = (accumulator << 8) | value;
    bits += 8;
    while (bits >= 5 && chars.length < 16) {
      bits -= 5;
      chars += ALPHABET[(accumulator >> bits) & 31];
    }
  }
  if (chars.length !== 16) {
    fail("Kurtarma kodu entropisi yetersiz.");
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12)}`;
}

export function normalizeRecoveryCode(raw: string): string {
  if (typeof raw !== "string") {
    fail("Kurtarma kodu metin olmalidir.");
  }
  return raw.trim().toUpperCase().replace(/[\s-]/g, "");
}

export function isValidDeviceId(raw: unknown): boolean {
  return typeof raw === "string" && !raw.includes("@") && DEVICE_ID.test(raw);
}

export function isValidRecoveryCode(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.includes("@")) {
    return false;
  }
  return RECOVERY_BODY.test(normalizeRecoveryCode(raw));
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  if (!RECOVERY_BODY.test(normalized)) {
    fail("Kurtarma kodu gecersiz.");
  }
  return sha256Hex(`${HASH_PREFIX}${normalized}`);
}

export function deriveVaultDeviceId(recoveryCode: string): string {
  const normalized = normalizeRecoveryCode(recoveryCode);
  if (!RECOVERY_BODY.test(normalized)) {
    fail("Kurtarma kodu gecersiz.");
  }
  const digestHex = sha256Hex(`${DEVICE_ID_HASH_PREFIX}${normalized}`);
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) {
    bytes[index] = Number.parseInt(digestHex.slice(index * 2, index * 2 + 2), 16);
  }
  const deviceId = deviceIdFromBytes(bytes);
  if (!isValidDeviceId(deviceId)) {
    fail("Kasa cihaz kimligi turetilemedi.");
  }
  return deviceId;
}

function sameHash(left: string, right: string): boolean {
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

export function verifyRecoveryCode(code: unknown, expectedHash: unknown): boolean {
  if (typeof code !== "string" || typeof expectedHash !== "string") {
    return false;
  }
  if (!isValidRecoveryCode(code) || !HASH_HEX.test(expectedHash)) {
    return false;
  }
  return sameHash(hashRecoveryCode(code), expectedHash);
}

/**
 * Kasa okuma/yazma istekleri icin kurtarma kodundan tek yonlu sahiplik kaniti (X-Vault-Proof) uretir.
 * Sifreleme anahtarindan tamamen bagimsizdir; sunucu yalnizca bunun hash'ini saklar.
 */
export function deriveVaultAuthProof(recoveryCode: string): string {
  const normalized = normalizeRecoveryCode(recoveryCode);
  if (!RECOVERY_BODY.test(normalized)) {
    fail("Kurtarma kodu gecersiz.");
  }
  return sha256Hex(`${VAULT_AUTH_PROOF_PREFIX}${normalized}`);
}

export function isValidVaultAuthProof(raw: unknown): raw is string {
  return typeof raw === "string" && HASH_HEX.test(raw);
}

export function hashVaultAuthProof(proof: string): string {
  if (!isValidVaultAuthProof(proof)) {
    fail("Kasa erisim kaniti gecersiz.");
  }
  return sha256Hex(`${VAULT_AUTH_HASH_PREFIX}${proof}`);
}

export function verifyVaultAuthProof(proof: unknown, storedHash: unknown): boolean {
  if (!isValidVaultAuthProof(proof) || typeof storedHash !== "string") {
    return false;
  }
  const prefix = "proof-v1:";
  const expectedHex = storedHash.startsWith(prefix) ? storedHash.slice(prefix.length) : storedHash;
  if (!HASH_HEX.test(expectedHex)) {
    return false;
  }
  return sameHash(hashVaultAuthProof(proof), expectedHex);
}

export function createAnonymousSession(source: EntropySource): AnonymousDeviceSession {
  const deviceId = deviceIdFromBytes(takeBytes(source, 16));
  const recoveryCode = recoveryCodeFromBytes(takeBytes(source, 10));
  if (!isValidDeviceId(deviceId) || !isValidRecoveryCode(recoveryCode)) {
    fail("Anonim oturum uretilemedi.");
  }
  return { deviceId, recoveryCode, recoveryCodeHash: hashRecoveryCode(recoveryCode) };
}
