import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createAnonymousSession,
  createPositionBook,
  hashRecoveryCode,
  isValidDeviceId,
  isValidRecoveryCode,
  markToMarket,
  postTrade,
  recordBuy,
  recordSell,
  sealBuyCost,
  summarizePosition,
  verifyRecoveryCode,
  type BuySealInput,
  type EntropySource,
  type PositionBook,
} from "@/core/finance";

function entropy(seed: number): EntropySource {
  let cursor = seed;
  return {
    nextBytes(length: number): Uint8Array {
      const bytes = new Uint8Array(length);
      for (let index = 0; index < length; index += 1) {
        bytes[index] = cursor & 0xff;
        cursor = (cursor + 31) & 0xff;
      }
      return bytes;
    },
  };
}

function buy(book: PositionBook, patch: Partial<BuySealInput> & Pick<BuySealInput, "lotId">): PositionBook {
  return recordBuy(book, {
    tradeDate: "2024-01-15",
    quantity: "1",
    unitPrice: "100",
    feeAmount: "0",
    currency: "TRY",
    fxAtTradeDate: "20",
    ...patch,
  }).book;
}

describe("Finans motoru", () => {
  it("Given 35000 TL ve kur 35 When alim muhurlenir Then tarihsel USD maliyet 1000 olur", () => {
    // Given
    const input: BuySealInput = {
      lotId: "lot-1",
      tradeDate: "2024-03-01",
      quantity: "1",
      unitPrice: "35000",
      currency: "TRY",
      fxAtTradeDate: "35",
    };
    // When
    const sealed = sealBuyCost(input);
    // Then
    expect(sealed.costTry).toBe("35000.00000000");
    expect(sealed.costUsdHistorical).toBe("1000.00000000");
    expect(sealed.fxAtTradeDate).toBe("35.000000");
    expect(typeof sealed.costTry).toBe("string");
  });

  it("Given 3 adet 0.10 TL When muhurlenir Then TL maliyet 0.30 tam olur", () => {
    // Given
    const book = createPositionBook("asset-1");
    // When
    const sealed = recordBuy(book, {
      lotId: "lot-float",
      tradeDate: "2024-03-01",
      quantity: "3",
      unitPrice: "0.10",
      currency: "TRY",
      fxAtTradeDate: "3",
    }).sealed;
    // Then
    expect(sealed.costTry).toBe("0.30000000");
    expect(sealed.costUsdHistorical).toBe("0.10000000");
  });

  it("Given komisyon When alim muhurlenir Then ucret TL ve tarihsel USD maliyete eklenir", () => {
    // Given
    const input: BuySealInput = {
      lotId: "lot-fee",
      tradeDate: "2024-03-01",
      quantity: "2",
      unitPrice: "100",
      feeAmount: "10",
      currency: "TRY",
      fxAtTradeDate: "25",
    };
    // When
    const sealed = sealBuyCost(input);
    // Then
    expect(sealed.costTry).toBe("210.00000000");
    expect(sealed.costUsdHistorical).toBe("8.40000000");
  });

  it("Given USD fiyat When muhurlenir Then cost_usd_historical cost_try / kur olur", () => {
    // Given
    const input: BuySealInput = {
      lotId: "lot-usd",
      tradeDate: "2024-04-01",
      quantity: "2",
      unitPrice: "50",
      currency: "USD",
      fxAtTradeDate: "32",
    };
    // When
    const sealed = sealBuyCost(input);
    // Then
    expect(sealed.costTry).toBe("3200.00000000");
    expect(sealed.costUsdHistorical).toBe("100.00000000");
  });

  it("Given maliyet kuru 20 ve guncel kur 40 When degerlenir Then TL kar ve USD zarar olur", () => {
    // Given
    const book = buy(createPositionBook("asset-1"), { lotId: "lot-1", quantity: "1", unitPrice: "100", fxAtTradeDate: "20" });
    // When
    const valuation = markToMarket(book, { unitPriceTry: "150", fxUsdTry: "40" });
    // Then
    expect(valuation.marketValueTry).toBe("150.00000000");
    expect(valuation.marketValueUsd).toBe("3.75000000");
    expect(valuation.pnlTry).toBe("50.00000000");
    expect(valuation.pnlUsd).toBe("-1.25000000");
    expect(valuation.returnPctTry).toBe("50.0000");
    expect(valuation.returnPctUsd).toBe("-25.0000");
  });

  it("Given fiyat ve kur birlikte artar When degerlenir Then TL getirisi USD getirisinden yuksek olur", () => {
    // Given
    const book = buy(createPositionBook("asset-1"), { lotId: "lot-1" });
    // When
    const valuation = markToMarket(book, { unitPriceTry: "200", fxUsdTry: "30" });
    // Then
    expect(valuation.pnlTry).toBe("100.00000000");
    expect(valuation.pnlUsd).toBe("1.66666667");
    expect(valuation.returnPctTry).toBe("100.0000");
    expect(valuation.returnPctUsd).toBe("33.3333");
  });

  it("Given 10 adet When 4 adet ortalama satilir Then maliyet oransal duser ve birim maliyet ayni kalir", () => {
    // Given
    const original = buy(createPositionBook("asset-1"), { lotId: "lot-1", quantity: "10", unitPrice: "100", fxAtTradeDate: "20" });
    const before = original.lots[0].quantity;
    // When
    const sold = recordSell(original, "4", "average");
    const position = summarizePosition(sold.book);
    // Then
    expect(original.lots[0].quantity).toBe(before);
    expect(sold.released.costTry).toBe("400.00000000");
    expect(sold.released.costUsdHistorical).toBe("20.00000000");
    expect(position.quantity).toBe("6.00000000");
    expect(position.costTry).toBe("600.00000000");
    expect(position.costUsdHistorical).toBe("30.00000000");
    expect(position.averageCostTry).toBe("100.00000000");
    expect(position.averageCostUsdHistorical).toBe("5.00000000");
  });

  it("Given tarih sirasi karisik iki lot When FIFO satis yapilir Then once eski lot tuketilir", () => {
    // Given
    let book = createPositionBook("asset-1");
    book = buy(book, { lotId: "lot-b", tradeDate: "2024-06-02", quantity: "5", unitPrice: "150", fxAtTradeDate: "30" });
    book = buy(book, { lotId: "lot-a", tradeDate: "2024-01-02", quantity: "5", unitPrice: "100", fxAtTradeDate: "20" });
    // When
    const sold = postTrade(book, {
      id: "sell-1",
      assetId: "asset-1",
      side: "sell",
      quantity: "6",
      unitPrice: "180",
      feeAmount: "0",
      currency: "TRY",
      fxAtTradeDate: "36",
      tradeDate: "2024-07-01",
    }, "fifo");
    // Then
    expect(sold.released?.costTry).toBe("650.00000000");
    expect(sold.released?.costUsdHistorical).toBe("30.00000000");
    expect(sold.book.lots).toHaveLength(1);
    expect(sold.book.lots[0]).toMatchObject({
      lotId: "lot-b",
      quantity: "4.00000000",
      costTry: "600.00000000",
      costUsdHistorical: "20.00000000",
      fxAtTradeDate: "30.000000",
    });
  });

  it("Given sifir veya negatif adet When alim denenir Then islem reddedilir", () => {
    // Given
    const book = createPositionBook("asset-1");
    const base: BuySealInput = {
      lotId: "lot-1",
      tradeDate: "2024-03-01",
      quantity: "1",
      unitPrice: "10",
      currency: "TRY",
      fxAtTradeDate: "30",
    };
    // When / Then
    expect(() => recordBuy(book, { ...base, quantity: "0" })).toThrow(/Adet pozitif/);
    expect(() => recordBuy(book, { ...base, quantity: "-1" })).toThrow(/Adet pozitif/);
  });

  it("Given sifir veya negatif kur When alim denenir Then islem reddedilir", () => {
    // Given
    const base: BuySealInput = {
      lotId: "lot-1",
      tradeDate: "2024-03-01",
      quantity: "1",
      unitPrice: "10",
      currency: "TRY",
      fxAtTradeDate: "30",
    };
    // When / Then
    expect(() => sealBuyCost({ ...base, fxAtTradeDate: "0" })).toThrow(/USD\/TRY kuru pozitif/);
    expect(() => sealBuyCost({ ...base, fxAtTradeDate: "-5" })).toThrow(/USD\/TRY kuru pozitif/);
  });

  it("Given gecersiz fiyat, negatif komisyon veya sayi tipi When alim denenir Then reddedilir", () => {
    // Given
    const base: BuySealInput = {
      lotId: "lot-1",
      tradeDate: "2024-03-01",
      quantity: "1",
      unitPrice: "10",
      currency: "TRY",
      fxAtTradeDate: "30",
    };
    // When / Then
    expect(() => sealBuyCost({ ...base, unitPrice: "abc" })).toThrow(/Birim fiyat gecersiz/);
    expect(() => sealBuyCost({ ...base, unitPrice: "-1" })).toThrow(/Birim fiyat pozitif/);
    expect(() => sealBuyCost({ ...base, feeAmount: "-0.01" })).toThrow(/Komisyon negatif/);
    expect(() => sealBuyCost({ ...base, quantity: 1 as unknown as string })).toThrow(/NUMERIC string/);
  });

  it("Given acik adetten fazla veya bilinmeyen yontem When satis denenir Then reddedilir", () => {
    // Given
    const book = buy(createPositionBook("asset-1"), { lotId: "lot-1", quantity: "2" });
    // When / Then
    expect(() => recordSell(book, "3", "fifo")).toThrow(/acik pozisyonu asamaz/);
    expect(() => recordSell(book, "0", "average")).toThrow(/Adet pozitif/);
    expect(() => recordSell(book, "1", "lifo" as unknown as "fifo")).toThrow(/average veya fifo/);
  });

  it("Given EUR, bozuk tarih veya bos kimlik When alim denenir Then reddedilir", () => {
    // Given
    const base: BuySealInput = {
      lotId: "lot-1",
      tradeDate: "2024-03-01",
      quantity: "1",
      unitPrice: "10",
      currency: "TRY",
      fxAtTradeDate: "30",
    };
    // When / Then
    expect(() => sealBuyCost({ ...base, currency: "EUR" })).toThrow(/TRY veya USD/);
    expect(() => sealBuyCost({ ...base, tradeDate: "2024-02-31" })).toThrow(/tarihi gecersiz/);
    expect(() => sealBuyCost({ ...base, lotId: "ali@ornek.com" })).toThrow(/kimlik/);
  });

  it("Given entropi When anonim oturum uretilir Then cihaz kimligi ve kurtarma kodu dogrulanir", () => {
    // Given
    const source = entropy(7);
    // When
    const session = createAnonymousSession(source);
    const replay = createAnonymousSession(entropy(7));
    const digest = createHash("sha256")
      .update(`kendi-rotan/recovery/v1\n${session.recoveryCode.replace(/-/g, "")}`)
      .digest("hex");
    // Then
    expect(session).toEqual(replay);
    expect(session.deviceId).not.toBe(createAnonymousSession(entropy(9)).deviceId);
    expect(isValidDeviceId(session.deviceId)).toBe(true);
    expect(isValidRecoveryCode(session.recoveryCode)).toBe(true);
    expect(session.recoveryCodeHash).toBe(digest);
    expect(verifyRecoveryCode(session.recoveryCode.replace(/-/g, " "), session.recoveryCodeHash)).toBe(true);
    expect(Object.keys(session).sort()).toEqual(["deviceId", "recoveryCode", "recoveryCodeHash"]);
    expect(() => createAnonymousSession({ nextBytes: () => new Uint8Array(3) })).toThrow(/Entropi/);
  });

  it("Given e-posta, bos kod veya yanlis kod When dogrulama yapilir Then reddedilir", () => {
    // Given
    const hash = hashRecoveryCode("ABCD-EFGH-JKMN-PQRS");
    // When / Then
    expect(isValidDeviceId("kisi@ornek.com")).toBe(false);
    expect(isValidRecoveryCode("kisi@ornek.com")).toBe(false);
    expect(isValidRecoveryCode("")).toBe(false);
    expect(verifyRecoveryCode("ABCD-EFGH-JKMN-PQRT", hash)).toBe(false);
    expect(verifyRecoveryCode("", hash)).toBe(false);
    expect(() => hashRecoveryCode("kisi@ornek.com")).toThrow(/Kurtarma kodu gecersiz/);
  });
});
