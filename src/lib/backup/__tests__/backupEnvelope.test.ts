import { describe, expect, it } from "vitest";
import {
  BackupError,
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
  summarizeBackupEnvelope,
} from "../backupEnvelope";
import { makePayload } from "./backupFixtures";

const NOW = new Date("2026-12-08T15:00:00.000Z");

async function expectCode(promise: Promise<unknown>, code: string): Promise<BackupError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BackupError);
  expect((error as BackupError).code).toBe(code);
  expect((error as BackupError).message).toMatch(/[ıüşğöçİ]|Yedek|yedek/);
  return error as BackupError;
}

describe("yedek zarfi", () => {
  it("v2 zarfini olusturur ve gidis-donus ile ayni veriyi dondurur", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { appVersion: "1.2.3", now: NOW });
    expect(envelope.schemaVersion).toBe(2);
    expect(envelope.format).toBe("kendi-rotan/backup/v2");
    expect(envelope.exportedAt).toBe("2026-12-08T15:00:00.000Z");
    expect(envelope.appVersion).toBe("1.2.3");
    expect(envelope.checksumSha256).toMatch(/^[0-9a-f]{64}$/);

    const restored = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(envelope));
    expect(restored).toEqual(envelope);
  });

  it("decimal.js string hassasiyetini korur", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const restored = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(envelope));
    expect(restored.payload.usdTryRate).toBe("32.123456789012345678");
    expect(restored.payload.holdings[0].marketValueTry).toBe("1234567890123.456789");
    expect(restored.payload.holdings[1].quantity).toBe("0.00000001");
  });

  it("kaynak state sonradan degisse de zarf tutarli kalir", async () => {
    const payload = makePayload();
    const envelope = await createBackupEnvelope(payload, { now: NOW });
    payload.holdings[0].quantity = "999";
    await expect(parseAndValidateBackupEnvelope(serializeBackupEnvelope(envelope))).resolves.toBeDefined();
  });

  it("checksum anahtar sirasindan bagimsizdir", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const reordered = {
      ...envelope,
      payload: Object.fromEntries(Object.entries(envelope.payload).reverse()),
    };
    await expect(parseAndValidateBackupEnvelope(reordered)).resolves.toBeDefined();
  });

  it("bozuk JSON'u Turkce hata ile reddeder", async () => {
    const error = await expectCode(parseAndValidateBackupEnvelope("{bozuk"), "INVALID_JSON");
    expect(error.message).toContain("bozuk");
  });

  it("eksik zorunlu alani reddeder", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const { checksumSha256, ...rest } = envelope;
    void checksumSha256;
    const error = await expectCode(parseAndValidateBackupEnvelope(JSON.stringify(rest)), "MISSING_FIELD");
    expect(error.message).toContain("checksumSha256");
  });

  it("desteklenmeyen surumu reddeder", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    await expectCode(parseAndValidateBackupEnvelope({ ...envelope, schemaVersion: 3 }), "UNSUPPORTED_VERSION");
    await expectCode(parseAndValidateBackupEnvelope({ ...envelope, format: "kendi-rotan/backup/v9" }), "UNSUPPORTED_VERSION");
  });

  it("SHA-256 uyusmazligini reddeder", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const tampered = JSON.parse(serializeBackupEnvelope(envelope));
    tampered.payload.holdings[0].costTry = "1";
    const error = await expectCode(parseAndValidateBackupEnvelope(tampered), "CHECKSUM_MISMATCH");
    expect(error.message).toContain("Mevcut verileriniz korundu");
  });

  it("number tipindeki tutari ve gecersiz tutari olusturmada reddeder", async () => {
    const bad = makePayload();
    (bad.holdings[0] as unknown as Record<string, unknown>).quantity = 10.5;
    await expectCode(createBackupEnvelope(bad, { now: NOW }), "INVALID_STRUCTURE");
    const nan = makePayload();
    nan.usdTryRate = "NaN";
    await expectCode(createBackupEnvelope(nan, { now: NOW }), "INVALID_STRUCTURE");
  });

  it("10 MB ustu metni reddeder", async () => {
    await expectCode(parseAndValidateBackupEnvelope("x".repeat(10 * 1024 * 1024 + 1)), "TOO_LARGE");
  });

  it("ozet fonksiyonu sayilari ve yedek tarihini verir", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    expect(summarizeBackupEnvelope(envelope)).toEqual({
      portfolioCount: 2,
      assetCount: 2,
      tradeCount: 3,
      cashflowCount: 1,
      exportedAt: "2026-12-08T15:00:00.000Z",
    });
  });
});
