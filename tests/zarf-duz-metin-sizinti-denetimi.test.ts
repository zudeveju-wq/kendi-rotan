import { describe, expect, it } from "vitest";
import { bytesToBase64, createVaultV2, type Argon2idParams } from "@/core/crypto";
import { assertEnvelopeNoPlaintextLeak } from "./helpers/zarfSizintiDenetimi";

const FAST_KDF: Argon2idParams = {
  memoryKiB: 16_384,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

const SAMPLE_PAYLOAD = {
  holdings: [
    {
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      marketValueTry: "240123.4567",
    },
  ],
};

describe("KR-TEST-VOO-01-EK1 — Zarf duz metin sizinti denetimi regresyonlari", () => {
  it("1: appVersion icinde '0.2.0-VOO' ve kacisli JSON icinde 'VOO' sizintisi yakalanir", async () => {
    const passphrase = "KendiRotan#2026-Guclu!";
    const created = await createVaultV2({
      payload: SAMPLE_PAYLOAD,
      passphrase,
      kdfParams: FAST_KDF,
      createdAt: "2026-12-13T12:00:00.000Z",
      appVersion: "0.2.0",
    });

    const withVersionLeak = { ...created.envelope, appVersion: "0.2.0-VOO" };
    expect(() =>
      assertEnvelopeNoPlaintextLeak(withVersionLeak, {
        passphrase,
        recoveryCode: created.recoveryCode,
      }),
    ).toThrow();

    const withEscapedJsonLeak = {
      ...created.envelope,
      appVersion: JSON.stringify({ symbol: "VOO" }),
    };
    expect(JSON.stringify(withEscapedJsonLeak)).toContain('\\"symbol\\":\\"VOO\\"');
    expect(() =>
      assertEnvelopeNoPlaintextLeak(withEscapedJsonLeak, {
        passphrase,
        recoveryCode: created.recoveryCode,
      }),
    ).toThrow();
  });

  it("2: sizintisiz zarfta base64 alaninda 'VOO' gecmesi (iv=VOOAAQIDBAUGBwgJ) yanlis pozitif vermez", async () => {
    const passphrase = "KendiRotan#2026-Guclu!";
    const created = await createVaultV2({
      payload: SAMPLE_PAYLOAD,
      passphrase,
      kdfParams: FAST_KDF,
      createdAt: "2026-12-13T12:00:00.000Z",
      appVersion: "0.2.0",
      iv: new Uint8Array([0x54, 0xe3, 0x80, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    });

    expect(created.envelope.iv).toBe("VOOAAQIDBAUGBwgJ");
    expect(() =>
      assertEnvelopeNoPlaintextLeak(created.envelope, {
        passphrase,
        recoveryCode: created.recoveryCode,
      }),
    ).not.toThrow();
  });

  it("3: duz metin JSON eklenmesi (2a) ve sifresiz base64 ciphertext (2b) yakalanmaya devam eder", async () => {
    const passphrase = "KendiRotan#2026-Guclu!";
    const created = await createVaultV2({
      payload: SAMPLE_PAYLOAD,
      passphrase,
      kdfParams: FAST_KDF,
      createdAt: "2026-12-13T12:00:00.000Z",
      appVersion: "0.2.0",
    });

    const withPlainJsonField = {
      ...created.envelope,
      appVersion: JSON.stringify(SAMPLE_PAYLOAD),
    };
    expect(() =>
      assertEnvelopeNoPlaintextLeak(withPlainJsonField, {
        passphrase,
        recoveryCode: created.recoveryCode,
      }),
    ).toThrow();

    const withBase64Plaintext = {
      ...created.envelope,
      ciphertext: bytesToBase64(new TextEncoder().encode(JSON.stringify(SAMPLE_PAYLOAD))),
    };
    expect(() =>
      assertEnvelopeNoPlaintextLeak(withBase64Plaintext, {
        passphrase,
        recoveryCode: created.recoveryCode,
      }),
    ).toThrow();
  });
});
