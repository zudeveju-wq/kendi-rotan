import type { BackupPayload } from "../backupEnvelope";

/** Drive multipart POST gövdesindeki medya bölümünü olduğu gibi döndürür. */
export function uploadedMedia(init: RequestInit): string {
  const body = String(init.body);
  const boundary = body.split("\r\n", 1)[0];
  const media = body.split(boundary)[2];
  if (!boundary.startsWith("--") || !media?.endsWith("\r\n")) throw new Error("Geçersiz test yüklemesi");
  return media.slice(media.indexOf("\r\n\r\n") + 4, -2);
}

/** Test icin tam ve gecerli bir uygulama durumu (tutarlar string). */
export function makePayload(): BackupPayload {
  return {
    version: 1,
    deviceId: "a".repeat(32),
    vaultVersion: 3,
    displayCurrency: "TRY",
    usdTryRate: "32.123456789012345678",
    portfolios: [
      { id: "p1", name: "Ana" },
      { id: "p2", name: "Emeklilik" },
    ],
    holdings: [
      {
        id: "h1",
        symbol: "THYAO",
        name: "THY",
        assetClass: "EQUITY",
        currency: "TRY",
        quantity: "10.123456789",
        marketValueTry: "1234567890123.456789",
        costTry: "0.1",
        portfolioId: "p1",
        trades: [{ id: "t1" }, { id: "t2" }],
      },
      {
        id: "h2",
        symbol: "BTC",
        name: "Bitcoin",
        assetClass: "CRYPTO",
        currency: "USD",
        quantity: "0.00000001",
        marketValueTry: "3.21",
        costTry: "2.5",
        portfolioId: "p2",
        trades: [{ id: "t3" }],
      },
    ],
    cashflows: [
      { id: "c1", flowType: "INCOME", category: "SALARY", amount: "50000.10", currency: "TRY", flowDate: "2026-01-01" },
    ],
    besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "240030" },
    netWorthSnapshots: [],
    fireSettings: { annualExpense: "600000", withdrawalRate: "4", expectedRealReturn: "3.5" },
  } as unknown as BackupPayload;
}
