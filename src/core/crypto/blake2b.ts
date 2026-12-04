/**
 * RFC 7693 uyumlu saf TypeScript Blake2b (64-bit kelimeler 32-bit ciftler halinde)
 * ve RFC 9106 Argon2 degisken uzunluklu H' ozet fonksiyonu.
 * Harici paket veya WASM bagimliligi olmadan tarayici ve Node.js'te deterministik calisir.
 */

const BLAKE2B_IV = Uint32Array.from([
  0xf3bcc908, 0x6a09e667,
  0x84caa73b, 0xbb67ae85,
  0xfe94f82b, 0x3c6ef372,
  0x5f1d36f1, 0xa54ff53a,
  0xade682d1, 0x510e527f,
  0x2b3e6c1f, 0x9b05688c,
  0xfb41bd6b, 0x1f83d9ab,
  0x137e2179, 0x5be0cd19,
]);

const SIGMA = Uint8Array.from([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3,
  11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4,
  7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8,
  9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13,
  2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9,
  12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11,
  13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10,
  6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5,
  10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0,
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3,
]);

function add64(v: Uint32Array, a: number, b: number): void {
  const lo = (v[a] + v[b]) >>> 0;
  const carry = lo < v[a] ? 1 : 0;
  v[a] = lo;
  v[a + 1] = (v[a + 1] + v[b + 1] + carry) >>> 0;
}

function add64Const(v: Uint32Array, a: number, loB: number, hiB: number): void {
  const lo = (v[a] + loB) >>> 0;
  const carry = lo < v[a] ? 1 : 0;
  v[a] = lo;
  v[a + 1] = (v[a + 1] + hiB + carry) >>> 0;
}

function gMix(
  v: Uint32Array,
  a: number,
  b: number,
  c: number,
  d: number,
  xLo: number,
  xHi: number,
  yLo: number,
  yHi: number,
): void {
  const ai = a * 2;
  const bi = b * 2;
  const ci = c * 2;
  const di = d * 2;

  add64(v, ai, bi);
  add64Const(v, ai, xLo, xHi);

  // (d ^ a) >>> 32
  let tLo = v[di] ^ v[ai];
  let tHi = v[di + 1] ^ v[ai + 1];
  v[di] = tHi;
  v[di + 1] = tLo;

  add64(v, ci, di);

  // (b ^ c) >>> 24
  tLo = v[bi] ^ v[ci];
  tHi = v[bi + 1] ^ v[ci + 1];
  v[bi] = (tLo >>> 24) | (tHi << 8);
  v[bi + 1] = (tHi >>> 24) | (tLo << 8);

  add64(v, ai, bi);
  add64Const(v, ai, yLo, yHi);

  // (d ^ a) >>> 16
  tLo = v[di] ^ v[ai];
  tHi = v[di + 1] ^ v[ai + 1];
  v[di] = (tLo >>> 16) | (tHi << 16);
  v[di + 1] = (tHi >>> 16) | (tLo << 16);

  add64(v, ci, di);

  // (b ^ c) >>> 63 (=== rotl 1)
  tLo = v[bi] ^ v[ci];
  tHi = v[bi + 1] ^ v[ci + 1];
  v[bi] = (tLo << 1) | (tHi >>> 31);
  v[bi + 1] = (tHi << 1) | (tLo >>> 31);
}

function compress(
  h: Uint32Array,
  block: Uint8Array,
  tLo: number,
  tHi: number,
  isLast: boolean,
): void {
  const m = new Uint32Array(32);
  const view = new DataView(block.buffer, block.byteOffset, 128);
  for (let i = 0; i < 32; i += 1) {
    m[i] = view.getUint32(i * 4, true);
  }

  const v = new Uint32Array(32);
  v.set(h, 0);
  v.set(BLAKE2B_IV, 16);
  v[24] ^= tLo;
  v[25] ^= tHi;
  if (isLast) {
    v[28] = ~v[28];
    v[29] = ~v[29];
  }

  for (let round = 0; round < 12; round += 1) {
    const s = round * 16;
    gMix(v, 0, 4, 8, 12, m[SIGMA[s] * 2], m[SIGMA[s] * 2 + 1], m[SIGMA[s + 1] * 2], m[SIGMA[s + 1] * 2 + 1]);
    gMix(v, 1, 5, 9, 13, m[SIGMA[s + 2] * 2], m[SIGMA[s + 2] * 2 + 1], m[SIGMA[s + 3] * 2], m[SIGMA[s + 3] * 2 + 1]);
    gMix(v, 2, 6, 10, 14, m[SIGMA[s + 4] * 2], m[SIGMA[s + 4] * 2 + 1], m[SIGMA[s + 5] * 2], m[SIGMA[s + 5] * 2 + 1]);
    gMix(v, 3, 7, 11, 15, m[SIGMA[s + 6] * 2], m[SIGMA[s + 6] * 2 + 1], m[SIGMA[s + 7] * 2], m[SIGMA[s + 7] * 2 + 1]);
    gMix(v, 0, 5, 10, 15, m[SIGMA[s + 8] * 2], m[SIGMA[s + 8] * 2 + 1], m[SIGMA[s + 9] * 2], m[SIGMA[s + 9] * 2 + 1]);
    gMix(v, 1, 6, 11, 12, m[SIGMA[s + 10] * 2], m[SIGMA[s + 10] * 2 + 1], m[SIGMA[s + 11] * 2], m[SIGMA[s + 11] * 2 + 1]);
    gMix(v, 2, 7, 8, 13, m[SIGMA[s + 12] * 2], m[SIGMA[s + 12] * 2 + 1], m[SIGMA[s + 13] * 2], m[SIGMA[s + 13] * 2 + 1]);
    gMix(v, 3, 4, 9, 14, m[SIGMA[s + 14] * 2], m[SIGMA[s + 14] * 2 + 1], m[SIGMA[s + 15] * 2], m[SIGMA[s + 15] * 2 + 1]);
  }

  for (let i = 0; i < 16; i += 1) {
    h[i] ^= v[i] ^ v[i + 16];
  }
}

/** RFC 7693 Blake2b ozet fonksiyonu (outLen: 1..64 bayt). */
export function blake2b(input: Uint8Array, outLen = 64): Uint8Array {
  if (!Number.isInteger(outLen) || outLen < 1 || outLen > 64) {
    throw new Error("Blake2b cikti uzunlugu 1..64 bayt araliginda olmalidir.");
  }

  const h = BLAKE2B_IV.slice();
  h[0] ^= 0x01010000 ^ outLen;

  const block = new Uint8Array(128);
  let offset = 0;
  let tLo = 0;
  let tHi = 0;

  while (input.length - offset > 128) {
    block.set(input.subarray(offset, offset + 128));
    offset += 128;
    const nextLo = (tLo + 128) >>> 0;
    if (nextLo < tLo) {
      tHi = (tHi + 1) >>> 0;
    }
    tLo = nextLo;
    compress(h, block, tLo, tHi, false);
  }

  block.fill(0);
  const remaining = input.length - offset;
  if (remaining > 0) {
    block.set(input.subarray(offset));
  }
  const finalLo = (tLo + remaining) >>> 0;
  if (finalLo < tLo) {
    tHi = (tHi + 1) >>> 0;
  }
  compress(h, block, finalLo, tHi, true);

  const out = new Uint8Array(outLen);
  const outView = new DataView(out.buffer);
  const fullWords = Math.floor(outLen / 4);
  for (let i = 0; i < fullWords; i += 1) {
    outView.setUint32(i * 4, h[i], true);
  }
  for (let i = fullWords * 4; i < outLen; i += 1) {
    const word = h[Math.floor(i / 4)];
    out[i] = (word >>> ((i % 4) * 8)) & 0xff;
  }
  return out;
}

/**
 * RFC 9106 Bolum 3.3: Argon2 degisken uzunluklu ozet fonksiyonu H'(T, X).
 */
export function blake2bLong(input: Uint8Array, outLen: number): Uint8Array {
  const prefixed = new Uint8Array(4 + input.length);
  new DataView(prefixed.buffer).setUint32(0, outLen, true);
  prefixed.set(input, 4);

  if (outLen <= 64) {
    return blake2b(prefixed, outLen);
  }

  const out = new Uint8Array(outLen);
  let v = blake2b(prefixed, 64);
  out.set(v.subarray(0, 32), 0);
  let pos = 32;
  let remaining = outLen - 32;

  while (remaining > 64) {
    v = blake2b(v, 64);
    out.set(v.subarray(0, 32), pos);
    pos += 32;
    remaining -= 32;
  }

  const last = blake2b(v, remaining);
  out.set(last, pos);
  return out;
}
