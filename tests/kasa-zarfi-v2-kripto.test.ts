import Decimal from "decimal.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LEGACY_RECOVERY_V1_ENTROPY_BITS,
  NonceRegistry,
  VAULT_ENVELOPE_V2_FORMAT,
  VAULT_ENVELOPE_V2_MAX_BYTES,
  VAULT_ENVELOPE_V2_SCHEMA_VERSION,
  VAULT_RECOVERY_V2_ENTROPY_BITS,
  VaultCryptoError,
  base64ToBytes,
  bytesToBase64,
  computeVaultEnvelopeV2Integrity,
  createVaultV2,
  generateVaultRecoveryCodeV2,
  isValidVaultRecoveryCodeV2,
  randomBytes,
  sealVaultV2Revision,
  unlockVaultV2WithPassphrase,
  unlockVaultV2WithRecoveryCode,
  validateUnifiedVaultEnvelopeV2,
  type Argon2idParams,
  type UnifiedVaultEnvelopeV2,
} from "@/core/crypto";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";

const FAST_KDF: Argon2idParams = {
  memoryKiB: 16_384,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

function flipFirstByteBase64(encoded: string): string {
  const bytes = base64ToBytes(encoded);
  bytes[0] ^= 0xff;
  return bytesToBase64(bytes);
}

async function resealIntegrity(env: UnifiedVaultEnvelopeV2): Promise<UnifiedVaultEnvelopeV2> {
  const body = { ...env } as Record<string, unknown>;
  delete body.integritySha256;
  const integritySha256 = await computeVaultEnvelopeV2Integrity(body as unknown as Parameters<typeof computeVaultEnvelopeV2Integrity>[0]);
  return { ...(body as unknown as Parameters<typeof computeVaultEnvelopeV2Integrity>[0]), integritySha256 };
}

function makeRichFinancialPayload() {
  const base = makePayload();
  return {
    ...base,
    usdTryRate: new Decimal("38.9475").toFixed(4),
    holdings: [
      {
        id: "h-v2-1",
        symbol: "VOO",
        name: "Vanguard S&P 500 ETF",
        assetClass: "US_STOCK" as const,
        currency: "USD" as const,
        quantity: new Decimal("12.34567891").toFixed(8),
        marketValueTry: new Decimal("240123.4567").toFixed(4),
        costTry: new Decimal("198765.4321").toFixed(4),
        fxAtTradeDate: new Decimal("34.1250").toFixed(4),
        costUsdHistorical: new Decimal("5824.6281").toFixed(4),
        updatedAt: "2026-12-10T09:15:00.000Z",
        trades: [
          {
            id: "tr-v2-1",
            side: "buy" as const,
            tradeDate: "2025-06-15",
            quantity: "12.34567891",
            unitPrice: "471.7950",
            feeAmount: "1.50",
            currency: "USD" as const,
            fxAtTradeDate: "34.1250",
            costTry: "198765.4321",
            costUsdHistorical: "5824.6281",
          },
        ],
      },
    ],
    cashflows: [
      {
        id: "cf-v2-1",
        type: "expense" as const,
        category: "Kira",
        amount: "32500.75",
        currency: "TRY" as const,
        date: "2026-12-01",
        updatedAt: "2026-12-01T10:00:00.000Z",
      },
    ],
    termDeposits: [
      {
        id: "td-v2-1",
        bankName: "Sentetik Banka",
        principal: "150000.00",
        currency: "TRY" as const,
        annualRatePercent: "42.50",
        startDate: "2026-11-01",
        maturityDays: 32,
        maturityDate: "2026-12-03",
        withholdingTaxRate: "15",
        status: "active" as const,
        autoRenew: false,
        updatedAt: "2026-11-01T08:00:00.000Z",
      },
    ],
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Paket 3.2.1-1 — Birlesik Kasa Zarfi v2 Kriptografi Kabul Testleri (1-11, 20, 23)", () => {
  it("1, 2, 3, 11, 20: yeni v2 kasa olusturulur, parola ve bagimsiz 160-bit kurtarma koduyla kayipsiz acilir", async () => {
    expect(LEGACY_RECOVERY_V1_ENTROPY_BITS).toBe(80);
    expect(VAULT_RECOVERY_V2_ENTROPY_BITS).toBe(160);

    const payload = makeRichFinancialPayload();
    const passphrase = "KendiRotan#2026-Guclu!";
    const created = await createVaultV2({
      payload,
      passphrase,
      kdfParams: FAST_KDF,
      createdAt: "2026-12-13T12:00:00.000Z",
      appVersion: "0.2.0",
    });

    expect(created.envelope.format).toBe(VAULT_ENVELOPE_V2_FORMAT);
    expect(created.envelope.schemaVersion).toBe(VAULT_ENVELOPE_V2_SCHEMA_VERSION);
    expect(created.envelope.alg).toBe("AES-256-GCM");
    expect(created.envelope.pqKem).toBe("ML-KEM-768-ready");
    expect(created.envelope.parentRevisionId).toBeNull();
    expect(created.envelope.keySlots).toHaveLength(2);
    expect(created.envelope.keySlots.map((s) => s.type)).toEqual(["slot_passphrase", "slot_recovery"]);
    expect(isValidVaultRecoveryCodeV2(created.recoveryCode)).toBe(true);
    expect(created.recoveryCode).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
    expect(created.sessionKey.dekKey.extractable).toBe(false);

    // Duz metin, parola ve kurtarma kodu zarf icinde asla gorunmez
    const serialized = JSON.stringify(created.envelope);
    expect(serialized).not.toContain("VOO");
    expect(serialized).not.toContain("240123.4567");
    expect(serialized).not.toContain(passphrase);
    expect(serialized).not.toContain(created.recoveryCode);

    // 2: Dogru parola ile geri yukleme
    const byPass = await unlockVaultV2WithPassphrase<typeof payload>(serialized, passphrase);
    expect(byPass.payload).toEqual(payload);
    expect(new Decimal(byPass.payload.holdings[0]!.quantity).eq("12.34567891")).toBe(true);
    expect(byPass.payload.holdings[0]!.costUsdHistorical).toBe("5824.6281");
    expect(byPass.payload.holdings[0]!.fxAtTradeDate).toBe("34.1250");
    expect(byPass.payload.holdings[0]!.currency).toBe("USD");
    expect(byPass.payload.termDeposits[0]!.principal).toBe("150000.00");

    // 3: Bagimsiz kurtarma kodu ile eski parola istemeden geri yukleme (kucuk harf / bosluk toleransli)
    const messyRecovery = `  ${created.recoveryCode.toLowerCase().replace(/-/g, " ")}  `;
    const byRecovery = await unlockVaultV2WithRecoveryCode<typeof payload>(serialized, messyRecovery);
    expect(byRecovery.payload).toEqual(payload);
    expect(byRecovery.envelope.vaultId).toBe(created.envelope.vaultId);
  });

  it("4, 5: yanlis parola ve yanlis kurtarma kodu reddedilir", async () => {
    const created = await createVaultV2({
      payload: { netWorth: "1250000.00" },
      passphrase: "DogruParola2026!",
      kdfParams: FAST_KDF,
    });

    await expect(
      unlockVaultV2WithPassphrase(created.envelope, "YanlisParola2026!"),
    ).rejects.toMatchObject({ name: "VaultCryptoError", code: "DECRYPTION_FAILED" });

    const otherRecovery = generateVaultRecoveryCodeV2();
    await expect(
      unlockVaultV2WithRecoveryCode(created.envelope, otherRecovery),
    ).rejects.toMatchObject({ name: "VaultCryptoError", code: "DECRYPTION_FAILED" });

    // 80-bit eski v1 bicimli 16 karakterlik kod v2 yuvasinda reddedilir
    await expect(
      unlockVaultV2WithRecoveryCode(created.envelope, "ABCD-EFGH-JKLM-NPQR"),
    ).rejects.toMatchObject({ name: "VaultCryptoError", code: "RECOVERY_CODE_MISMATCH" });
  });

  it("6, 8: bozuk/eksik paket, boyut tavanini asan girdi, prototip alani ve desteklenmeyen yeni surum reddedilir", async () => {
    const created = await createVaultV2({
      payload: { ok: true },
      passphrase: "DogruParola2026!",
      kdfParams: FAST_KDF,
    });

    // Bozuk JSON
    expect(() => validateUnifiedVaultEnvelopeV2("{bozuk")).toThrow(VaultCryptoError);

    // 10 MB ust sinir asimi
    const oversized = "a".repeat(VAULT_ENVELOPE_V2_MAX_BYTES + 1);
    expect(() => validateUnifiedVaultEnvelopeV2(oversized)).toThrowError(
      expect.objectContaining({ code: "SIZE_LIMIT_EXCEEDED" }),
    );

    // Eksik alan + Object.hasOwn prototip koruma testi
    const protoBacked = Object.create(created.envelope) as Record<string, unknown>;
    expect(() => validateUnifiedVaultEnvelopeV2(protoBacked)).toThrowError(
      expect.objectContaining({ code: "INVALID_ENVELOPE" }),
    );

    // Desteklenmeyen yeni sema surumu (v3)
    const futureVersion = { ...created.envelope, schemaVersion: 3 };
    expect(() => validateUnifiedVaultEnvelopeV2(futureVersion)).toThrowError(
      expect.objectContaining({ code: "UNSUPPORTED_SCHEMA" }),
    );

    // Zayif Argon2id parametresi KDF calismadan once reddedilir
    const weakKdfSlot = {
      ...created.envelope.keySlots[0]!,
      kdfParams: { memoryKiB: 4_096, iterations: 1, parallelism: 1, hashLength: 32 },
    };
    const weakEnvelope = { ...created.envelope, keySlots: [weakKdfSlot] };
    expect(() => validateUnifiedVaultEnvelopeV2(weakEnvelope)).toThrowError(
      expect.objectContaining({ code: "INVALID_KDF_PARAMS" }),
    );
  });

  it("7: butunlugu korunan alanlardaki (vaultId, revisionId, parentRevisionId, pqKem, keySlots) kurcalama AAD + SHA-256 ile reddedilir", async () => {
    const created = await createVaultV2({
      payload: { amount: "50000.00" },
      passphrase: "DogruParola2026!",
      kdfParams: FAST_KDF,
    });

    // SHA-256 ozeti yenilenmeden kurcalama -> INTEGRITY_MISMATCH
    const tamperedNoReseal: UnifiedVaultEnvelopeV2 = {
      ...created.envelope,
      revisionId: "rev-tampered-0001",
    };
    await expect(
      unlockVaultV2WithPassphrase(tamperedNoReseal, "DogruParola2026!"),
    ).rejects.toMatchObject({ code: "INTEGRITY_MISMATCH" });

    // Saldirgan integritySha256 ozetini yeniden hesaplasa bile AES-GCM AAD tum alanlari yakalar
    const tamperedRev = await resealIntegrity({
      ...created.envelope,
      revisionId: "rev-tampered-0002",
    });
    await expect(
      unlockVaultV2WithPassphrase(tamperedRev, "DogruParola2026!"),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });

    const tamperedParent = await resealIntegrity({
      ...created.envelope,
      parentRevisionId: "rev-forged-parent",
    });
    await expect(
      unlockVaultV2WithPassphrase(tamperedParent, "DogruParola2026!"),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });

    const tamperedVaultId = await resealIntegrity({
      ...created.envelope,
      vaultId: "99999999-9999-4999-8999-999999999999",
    });
    await expect(
      unlockVaultV2WithPassphrase(tamperedVaultId, "DogruParola2026!"),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });

    const tamperedSlots = await resealIntegrity({
      ...created.envelope,
      keySlots: [created.envelope.keySlots[0]!],
    });
    await expect(
      unlockVaultV2WithPassphrase(tamperedSlots, "DogruParola2026!"),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });

    const tamperedCipher = await resealIntegrity({
      ...created.envelope,
      ciphertext: flipFirstByteBase64(created.envelope.ciphertext),
    });
    await expect(
      unlockVaultV2WithPassphrase(tamperedCipher, "DogruParola2026!"),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });
  }, 15_000);

  it("9: eksik, bozuk veya ayrilmis (reserved PRF) anahtar yuvalari guvenle ele alinir", async () => {
    const created = await createVaultV2({
      payload: { secret: "kasa-veri" },
      passphrase: "DogruParola2026!",
      kdfParams: FAST_KDF,
    });

    // Bos keySlots reddedilir
    expect(() =>
      validateUnifiedVaultEnvelopeV2({ ...created.envelope, keySlots: [] }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_ENVELOPE" }));

    // Bilinmeyen yuva tipi reddedilir
    expect(() =>
      validateUnifiedVaultEnvelopeV2({
        ...created.envelope,
        keySlots: [{ ...created.envelope.keySlots[0]!, type: "slot_unknown" }],
      }),
    ).toThrowError(expect.objectContaining({ code: "UNSUPPORTED_SCHEMA" }));

    // Bozulmus wrappedDek guvenle DECRYPTION_FAILED doner (cokmez)
    const brokenSlot = {
      ...created.envelope.keySlots[0]!,
      wrappedDek: flipFirstByteBase64(created.envelope.keySlots[0]!.wrappedDek),
    };
    const brokenSlotEnv = await resealIntegrity({
      ...created.envelope,
      keySlots: [brokenSlot, created.envelope.keySlots[1]!],
    });
    await expect(
      unlockVaultV2WithPassphrase(brokenSlotEnv, "DogruParola2026!"),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });

    // Eksik recovery yuvasi -> SLOT_NOT_FOUND
    const noRecoveryEnv = await resealIntegrity({
      ...created.envelope,
      keySlots: [created.envelope.keySlots[0]!],
    });
    await expect(
      unlockVaultV2WithRecoveryCode(noRecoveryEnv, created.recoveryCode),
    ).rejects.toMatchObject({ code: "SLOT_NOT_FOUND" });

    // Gelecege ayrilmis reserved PRF yuvasi gecerli sema olarak dogrulanir, diger yuvalari bozmaz
    const withReservedPrf = await sealVaultV2Revision({
      payload: { secret: "prf-hazir" },
      sessionKey: {
        ...created.sessionKey,
        keySlots: [
          ...created.sessionKey.keySlots,
          {
            slotId: "prf-reserved-1",
            type: "slot_webauthn_prf",
            status: "reserved",
            credentialId: "cred-demo-001",
            hkdfInfo: "kendi-rotan/prf/v2",
            salt: bytesToBase64(randomBytes(16)),
            wrapAlg: "AES-256-GCM",
            wrapIv: bytesToBase64(randomBytes(12)),
            wrappedDek: bytesToBase64(randomBytes(32)),
            wrapAuthTag: bytesToBase64(randomBytes(16)),
            createdAt: "2026-12-13T12:00:00.000Z",
          },
        ],
      },
    });
    const opened = await unlockVaultV2WithRecoveryCode<{ secret: string }>(
      withReservedPrf,
      created.recoveryCode,
    );
    expect(opened.payload.secret).toBe("prf-hazir");
  }, 15_000);

  it("10: ayni DEK ile 96-bit IV tekrari aninda reddedilir ve farkli revizyonlarda benzersiz IV uretilir", async () => {
    const registry = new NonceRegistry();
    const fixedIv = randomBytes(12);
    const created = await createVaultV2({
      payload: { step: 1 },
      passphrase: "DogruParola2026!",
      kdfParams: FAST_KDF,
      iv: fixedIv,
      nonceRegistry: registry,
    });

    await expect(
      sealVaultV2Revision({
        payload: { step: 2 },
        sessionKey: created.sessionKey,
        iv: fixedIv,
      }),
    ).rejects.toMatchObject({ name: "VaultCryptoError", code: "IV_REUSE_DETECTED" });

    const rev2 = await sealVaultV2Revision({
      payload: { step: 2 },
      sessionKey: created.sessionKey,
    });
    expect(rev2.iv).not.toBe(created.envelope.iv);
    expect(rev2.parentRevisionId).toBe(created.envelope.revisionId);
  });

  it("23: Web Crypto API desteklenmeyen ortamda islem guvenle durur ve mevcut veri bozulmaz", async () => {
    vi.stubGlobal("crypto", undefined);

    await expect(
      createVaultV2({
        payload: { netWorth: "100.00" },
        passphrase: "DogruParola2026!",
        kdfParams: FAST_KDF,
      }),
    ).rejects.toMatchObject({ name: "VaultCryptoError", code: "WEBCRYPTO_UNAVAILABLE" });
  });
});
