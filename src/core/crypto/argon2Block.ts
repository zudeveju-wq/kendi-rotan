/**
 * RFC 9106 Argon2 1024-bayt blok sikistirma fonksiyonu G(X, Y).
 * 64-bit aritmetik 32-bit ciftler uzerinde kayipsiz (BigInt olmadan) calisir.
 */

export const BLOCK_UINT32 = 256; // 1024 bayt = 256 x uint32 (128 x uint64)

/** 32-bit ciftler uzerinde kayipsiz 64-bit: a = (a + b + 2 * lo32(a) * lo32(b)) mod 2^64 */
function fBlaMka(v: Uint32Array, a: number, b: number): void {
  const aLo = v[a];
  const bLo = v[b];

  const a0 = aLo & 0xffff;
  const a1 = aLo >>> 16;
  const b0 = bLo & 0xffff;
  const b1 = bLo >>> 16;

  const p00 = a0 * b0;
  const p01 = a0 * b1;
  const p10 = a1 * b0;
  const p11 = a1 * b1;

  const mid = (p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff);
  const mulLo = ((p00 & 0xffff) | ((mid & 0xffff) << 16)) >>> 0;
  const mulHi = (p11 + (p01 >>> 16) + (p10 >>> 16) + (mid >>> 16)) >>> 0;

  const mul2Lo = (mulLo << 1) >>> 0;
  const mul2Hi = ((mulHi << 1) | (mulLo >>> 31)) >>> 0;

  const sum1Lo = (aLo + bLo) >>> 0;
  const carry1 = sum1Lo < aLo ? 1 : 0;
  const sum1Hi = (v[a + 1] + v[b + 1] + carry1) >>> 0;

  const sum2Lo = (sum1Lo + mul2Lo) >>> 0;
  const carry2 = sum2Lo < sum1Lo ? 1 : 0;
  v[a] = sum2Lo;
  v[a + 1] = (sum1Hi + mul2Hi + carry2) >>> 0;
}

function gb(v: Uint32Array, a: number, b: number, c: number, d: number): void {
  fBlaMka(v, a, b);
  let tLo = v[d] ^ v[a];
  let tHi = v[d + 1] ^ v[a + 1];
  v[d] = tHi;
  v[d + 1] = tLo;

  fBlaMka(v, c, d);
  tLo = v[b] ^ v[c];
  tHi = v[b + 1] ^ v[c + 1];
  v[b] = (tLo >>> 24) | (tHi << 8);
  v[b + 1] = (tHi >>> 24) | (tLo << 8);

  fBlaMka(v, a, b);
  tLo = v[d] ^ v[a];
  tHi = v[d + 1] ^ v[a + 1];
  v[d] = (tLo >>> 16) | (tHi << 16);
  v[d + 1] = (tHi >>> 16) | (tLo << 16);

  fBlaMka(v, c, d);
  tLo = v[b] ^ v[c];
  tHi = v[b + 1] ^ v[c + 1];
  v[b] = (tLo << 1) | (tHi >>> 31);
  v[b + 1] = (tHi << 1) | (tLo >>> 31);
}

function blake2bRound(
  v: Uint32Array,
  v0: number, v1: number, v2: number, v3: number,
  v4: number, v5: number, v6: number, v7: number,
  v8: number, v9: number, v10: number, v11: number,
  v12: number, v13: number, v14: number, v15: number,
): void {
  gb(v, v0, v4, v8, v12);
  gb(v, v1, v5, v9, v13);
  gb(v, v2, v6, v10, v14);
  gb(v, v3, v7, v11, v15);
  gb(v, v0, v5, v10, v15);
  gb(v, v1, v6, v11, v12);
  gb(v, v2, v7, v8, v13);
  gb(v, v3, v4, v9, v14);
}

export function fillArgon2Block(
  prev: Uint32Array,
  prevOff: number,
  ref: Uint32Array,
  refOff: number,
  dst: Uint32Array,
  dstOff: number,
  xorWithOld: boolean,
  tmpR: Uint32Array,
  tmpQ: Uint32Array,
): void {
  for (let i = 0; i < BLOCK_UINT32; i += 1) {
    const r = prev[prevOff + i] ^ ref[refOff + i];
    tmpR[i] = r;
    tmpQ[i] = r;
  }

  for (let row = 0; row < 8; row += 1) {
    const b = row * 32;
    blake2bRound(
      tmpQ,
      b, b + 2, b + 4, b + 6, b + 8, b + 10, b + 12, b + 14,
      b + 16, b + 18, b + 20, b + 22, b + 24, b + 26, b + 28, b + 30,
    );
  }

  for (let col = 0; col < 8; col += 1) {
    const b = col * 4;
    blake2bRound(
      tmpQ,
      b, b + 2, b + 32, b + 34, b + 64, b + 66, b + 96, b + 98,
      b + 128, b + 130, b + 160, b + 162, b + 192, b + 194, b + 224, b + 226,
    );
  }

  if (xorWithOld) {
    for (let i = 0; i < BLOCK_UINT32; i += 1) {
      dst[dstOff + i] ^= tmpR[i] ^ tmpQ[i];
    }
  } else {
    for (let i = 0; i < BLOCK_UINT32; i += 1) {
      dst[dstOff + i] = tmpR[i] ^ tmpQ[i];
    }
  }
}
