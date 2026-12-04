import { BLOCK_UINT32, fillArgon2Block } from "./argon2Block";
import { blake2b, blake2bLong } from "./blake2b";
import { utf8ToBytes, zeroize } from "./encoding";
import { VaultCryptoError } from "./errors";

export interface Argon2idParams {
  /** Bellek maliyeti (KiB). Anayasa/OWASP minimumu: 16384 KiB (16 MiB). */
  memoryKiB: number;
  /** Zaman/iterasyon maliyeti (t). Minimum: 2. */
  iterations: number;
  /** Paralellik (lanes / p). Aralik: 1..4. */
  parallelism: number;
  /** Turetilen anahtar uzunlugu (bayt). AES-256 icin 32 bayt. */
  hashLength: 32;
}

export const MIN_ARGON2ID_MEMORY_KIB = 16_384;
export const MAX_ARGON2ID_MEMORY_KIB = 262_144;
export const MIN_ARGON2ID_ITERATIONS = 2;
export const MAX_ARGON2ID_ITERATIONS = 16;
export const MIN_ARGON2ID_PARALLELISM = 1;
export const MAX_ARGON2ID_PARALLELISM = 4;
export const MIN_ARGON2ID_SALT_BYTES = 16;

/** OWASP 2024+ onerisiyle uyumlu uretim varsayilani: 19 MiB, t=2, p=1, 256-bit. */
export const DEFAULT_ARGON2ID_PARAMS: Readonly<Argon2idParams> = Object.freeze({
  memoryKiB: 19_456,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
});

const ARGON2_TYPE_ID = 2;
const ARGON2_VERSION = 0x13;
const SYNC_POINTS = 4;

export function validateArgon2idParams(params: Argon2idParams): void {
  if (!params || typeof params !== "object") {
    throw new VaultCryptoError("INVALID_KDF_PARAMS", "Argon2id parametreleri eksik.");
  }
  if (
    !Number.isInteger(params.memoryKiB) ||
    params.memoryKiB < MIN_ARGON2ID_MEMORY_KIB ||
    params.memoryKiB > MAX_ARGON2ID_MEMORY_KIB
  ) {
    throw new VaultCryptoError(
      "INVALID_KDF_PARAMS",
      `Argon2id bellek parametresi [${MIN_ARGON2ID_MEMORY_KIB}, ${MAX_ARGON2ID_MEMORY_KIB}] KiB araliginda olmalidir.`,
    );
  }
  if (
    !Number.isInteger(params.iterations) ||
    params.iterations < MIN_ARGON2ID_ITERATIONS ||
    params.iterations > MAX_ARGON2ID_ITERATIONS
  ) {
    throw new VaultCryptoError(
      "INVALID_KDF_PARAMS",
      `Argon2id iterasyon sayisi [${MIN_ARGON2ID_ITERATIONS}, ${MAX_ARGON2ID_ITERATIONS}] araliginda olmalidir.`,
    );
  }
  if (
    !Number.isInteger(params.parallelism) ||
    params.parallelism < MIN_ARGON2ID_PARALLELISM ||
    params.parallelism > MAX_ARGON2ID_PARALLELISM
  ) {
    throw new VaultCryptoError(
      "INVALID_KDF_PARAMS",
      `Argon2id paralellik degeri [${MIN_ARGON2ID_PARALLELISM}, ${MAX_ARGON2ID_PARALLELISM}] araliginda olmalidir.`,
    );
  }
  if (params.hashLength !== 32) {
    throw new VaultCryptoError("INVALID_KDF_PARAMS", "AES-256 icin Argon2id cikti uzunlugu 32 bayt olmalidir.");
  }
}

function writeLe32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
}

function indexAlpha(
  pass: number,
  slice: number,
  index: number,
  laneLength: number,
  segmentLength: number,
  sameLane: boolean,
  pseudoRand: number,
): number {
  let refAreaSize: number;
  if (pass === 0) {
    if (slice === 0) {
      refAreaSize = index - 1;
    } else if (sameLane) {
      refAreaSize = slice * segmentLength + index - 1;
    } else {
      refAreaSize = slice * segmentLength + (index === 0 ? -1 : 0);
    }
  } else if (sameLane) {
    refAreaSize = laneLength - segmentLength + index - 1;
  } else {
    refAreaSize = laneLength - segmentLength + (index === 0 ? -1 : 0);
  }

  const j1 = pseudoRand >>> 0;
  const x = Math.floor((j1 * j1) / 0x100000000);
  const y = Math.floor((refAreaSize * x) / 0x100000000);
  const relPos = refAreaSize - 1 - y;

  let startPos = 0;
  if (pass !== 0) {
    startPos = slice === SYNC_POINTS - 1 ? 0 : (slice + 1) * segmentLength;
  }
  return (startPos + relPos) % laneLength;
}

/**
 * RFC 9106 v0x13 Argon2id cekirdek anahtar turetimi.
 * Parola veya kurtarma anahtari asla ag uzerinden gonderilmez; tamamen cihaz icinde calisir.
 */
export function argon2idRaw(
  password: Uint8Array,
  salt: Uint8Array,
  params: Argon2idParams,
): Uint8Array {
  const { memoryKiB, iterations, parallelism: lanes, hashLength } = params;
  const minBlocks = Math.max(8 * lanes, memoryKiB);
  const segmentLength = Math.floor(minBlocks / (lanes * SYNC_POINTS));
  const laneLength = segmentLength * SYNC_POINTS;
  const memoryBlocks = laneLength * lanes;

  const h0Input = new Uint8Array(40 + password.length + salt.length);
  let p = 0;
  writeLe32(h0Input, p, lanes); p += 4;
  writeLe32(h0Input, p, hashLength); p += 4;
  writeLe32(h0Input, p, memoryKiB); p += 4;
  writeLe32(h0Input, p, iterations); p += 4;
  writeLe32(h0Input, p, ARGON2_VERSION); p += 4;
  writeLe32(h0Input, p, ARGON2_TYPE_ID); p += 4;
  writeLe32(h0Input, p, password.length); p += 4;
  h0Input.set(password, p); p += password.length;
  writeLe32(h0Input, p, salt.length); p += 4;
  h0Input.set(salt, p); p += salt.length;
  writeLe32(h0Input, p, 0); p += 4;
  writeLe32(h0Input, p, 0);

  const h0 = blake2b(h0Input, 64);
  zeroize(h0Input);

  const memory = new Uint32Array(memoryBlocks * BLOCK_UINT32);
  const blockSeed = new Uint8Array(72);
  blockSeed.set(h0, 0);

  for (let lane = 0; lane < lanes; lane += 1) {
    for (let idx = 0; idx < 2; idx += 1) {
      writeLe32(blockSeed, 64, idx);
      writeLe32(blockSeed, 68, lane);
      const rawBlock = blake2bLong(blockSeed, 1024);
      const view = new DataView(rawBlock.buffer, rawBlock.byteOffset, 1024);
      const dstOff = (lane * laneLength + idx) * BLOCK_UINT32;
      for (let w = 0; w < BLOCK_UINT32; w += 1) {
        memory[dstOff + w] = view.getUint32(w * 4, true);
      }
      zeroize(rawBlock);
    }
  }
  zeroize(blockSeed);
  zeroize(h0);

  const tmpR = new Uint32Array(BLOCK_UINT32);
  const tmpQ = new Uint32Array(BLOCK_UINT32);
  const zeroBlock = new Uint32Array(BLOCK_UINT32);
  const inputBlock = new Uint32Array(BLOCK_UINT32);
  const addressBlock = new Uint32Array(BLOCK_UINT32);

  for (let pass = 0; pass < iterations; pass += 1) {
    for (let slice = 0; slice < SYNC_POINTS; slice += 1) {
      const dataIndependent = pass === 0 && slice < 2;
      for (let lane = 0; lane < lanes; lane += 1) {
        let addrCounter = 0;
        if (dataIndependent) {
          inputBlock.fill(0);
          inputBlock[0] = pass;
          inputBlock[2] = lane;
          inputBlock[4] = slice;
          inputBlock[6] = memoryBlocks;
          inputBlock[8] = iterations;
          inputBlock[10] = ARGON2_TYPE_ID;
        }

        const startIdx = pass === 0 && slice === 0 ? 2 : 0;
        for (let idx = startIdx; idx < segmentLength; idx += 1) {
          const currPos = slice * segmentLength + idx;
          const prevPos = currPos === 0 ? laneLength - 1 : currPos - 1;
          const prevOff = (lane * laneLength + prevPos) * BLOCK_UINT32;

          let j1: number;
          let j2: number;
          if (dataIndependent) {
            const addrIdx = idx % 128;
            if (addrIdx === 0 || (idx === startIdx && startIdx === 2)) {
              addrCounter += 1;
              inputBlock[12] = addrCounter;
              fillArgon2Block(zeroBlock, 0, inputBlock, 0, addressBlock, 0, false, tmpR, tmpQ);
              fillArgon2Block(zeroBlock, 0, addressBlock, 0, addressBlock, 0, false, tmpR, tmpQ);
            }
            j1 = addressBlock[addrIdx * 2];
            j2 = addressBlock[addrIdx * 2 + 1];
          } else {
            j1 = memory[prevOff];
            j2 = memory[prevOff + 1];
          }

          let refLane = j2 % lanes;
          if (pass === 0 && slice === 0) {
            refLane = lane;
          }
          const refPos = indexAlpha(pass, slice, idx, laneLength, segmentLength, refLane === lane, j1);
          const refOff = (refLane * laneLength + refPos) * BLOCK_UINT32;
          const currOff = (lane * laneLength + currPos) * BLOCK_UINT32;

          fillArgon2Block(memory, prevOff, memory, refOff, memory, currOff, pass !== 0, tmpR, tmpQ);
        }
      }
    }
  }

  const finalBlock = new Uint32Array(BLOCK_UINT32);
  for (let lane = 0; lane < lanes; lane += 1) {
    const lastOff = (lane * laneLength + laneLength - 1) * BLOCK_UINT32;
    for (let w = 0; w < BLOCK_UINT32; w += 1) {
      finalBlock[w] ^= memory[lastOff + w];
    }
  }

  const finalBytes = new Uint8Array(1024);
  const finalView = new DataView(finalBytes.buffer);
  for (let w = 0; w < BLOCK_UINT32; w += 1) {
    finalView.setUint32(w * 4, finalBlock[w], true);
  }

  const derived = blake2bLong(finalBytes, hashLength);

  zeroize(memory);
  zeroize(tmpR);
  zeroize(tmpQ);
  zeroize(inputBlock);
  zeroize(addressBlock);
  zeroize(finalBlock);
  zeroize(finalBytes);

  return derived;
}

/**
 * Kullanici parolasi veya kurtarma anahtarindan anayasa uyumlu parametrelerle
 * 256-bit (32 bayt) kriptografik anahtar turetir.
 */
export function deriveKeyArgon2id(
  secret: string | Uint8Array,
  salt: Uint8Array,
  params: Argon2idParams = DEFAULT_ARGON2ID_PARAMS,
): Uint8Array {
  validateArgon2idParams(params);

  if (!(salt instanceof Uint8Array) || salt.length < MIN_ARGON2ID_SALT_BYTES) {
    throw new VaultCryptoError(
      "INVALID_SALT",
      `Argon2id salt en az ${MIN_ARGON2ID_SALT_BYTES} bayt (128-bit) olmalidir.`,
    );
  }

  const secretBytes = typeof secret === "string" ? utf8ToBytes(secret) : new Uint8Array(secret);
  if (secretBytes.length === 0) {
    throw new VaultCryptoError("INVALID_PASSPHRASE", "Parola veya kurtarma anahtari bos olamaz.");
  }

  try {
    return argon2idRaw(secretBytes, salt, params);
  } finally {
    zeroize(secretBytes);
  }
}
