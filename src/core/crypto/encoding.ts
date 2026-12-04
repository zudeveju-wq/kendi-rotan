import { VaultCryptoError } from "./errors";

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

export function utf8ToBytes(input: string): Uint8Array {
  return textEncoder.encode(input);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array {
  if (
    typeof encoded !== "string" ||
    encoded.length === 0 ||
    encoded.length % 4 !== 0 ||
    !BASE64_PATTERN.test(encoded)
  ) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Gecersiz base64 kodlamasi.");
  }
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(encoded, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function getWebCrypto(): Crypto {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function" || !cryptoApi.subtle) {
    throw new VaultCryptoError(
      "WEBCRYPTO_UNAVAILABLE",
      "WebCrypto API (crypto.subtle / getRandomValues) bu ortamda kullanilamiyor.",
    );
  }
  return cryptoApi;
}

export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length <= 0) {
    throw new VaultCryptoError("INVALID_ENVELOPE", "Rastgele bayt uzunlugu pozitif tamsayi olmalidir.");
  }
  const out = new Uint8Array(length);
  getWebCrypto().getRandomValues(out);
  return out;
}

export function concatBytes(...chunks: ReadonlyArray<Uint8Array>): Uint8Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}

/** Hassas anahtar/parola ara tamponlarini bellekten sifirlar. */
export function zeroize(buffer: Uint8Array | Uint32Array): void {
  buffer.fill(0);
}

/**
 * AES-256-GCM 96-bit IV (nonce) tekrar kullanimini engelleyen Poka-Yoke kayit defteri.
 * Ayni IV ikinci kez kullanilmaya calisilirsa sifreleme islemini reddeder.
 */
export class NonceRegistry {
  private readonly used = new Set<string>();
  private readonly maxEntries: number;

  constructor(maxEntries = 100_000) {
    this.maxEntries = maxEntries;
  }

  public registerOrThrow(ivBytes: Uint8Array): void {
    if (!(ivBytes instanceof Uint8Array) || ivBytes.length !== 12) {
      throw new VaultCryptoError("INVALID_IV", "AES-256-GCM IV tam olarak 12 bayt (96-bit) olmalidir.");
    }
    const key = bytesToBase64(ivBytes);
    if (this.used.has(key)) {
      throw new VaultCryptoError(
        "IV_REUSE_DETECTED",
        "Tekrar kullanilan 96-bit IV (nonce) tespit edildi; AES-256-GCM guvenligi icin reddedildi.",
      );
    }
    if (this.used.size >= this.maxEntries) {
      const oldest = this.used.values().next().value;
      if (oldest !== undefined) {
        this.used.delete(oldest);
      }
    }
    this.used.add(key);
  }

  public has(ivBytes: Uint8Array): boolean {
    return this.used.has(bytesToBase64(ivBytes));
  }

  public size(): number {
    return this.used.size;
  }

  public clear(): void {
    this.used.clear();
  }
}
