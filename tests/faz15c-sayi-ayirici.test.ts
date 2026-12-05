import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { assertPositive } from "@/components/dashboard/recordCost";
import { parseLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import {
  UNIT_COST_GAP_NOTE,
  isUnitCostFarFromMarket,
  liveUnitPrice,
} from "@/components/records/holdingEditFx";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";

const FORMATS: Array<[string, string]> = [
  ["107.260,00", "107260.00"],
  ["107.260,5", "107260.5"],
  ["107,260.00", "107260.00"],
  ["2,24", "2.24"],
  ["107260.00", "107260.00"],
  ["47.885", "47.885"],
];

function holding(partial: Partial<HoldingRecord> = {}): HoldingRecord {
  return {
    id: "h-15c",
    symbol: "ALTIN",
    name: "Gram Altın",
    assetClass: "COMMODITY",
    currency: "TRY",
    quantity: "1",
    marketValueTry: "2.47",
    costTry: "2.47",
    unitPrice: "2.47",
    tradeDate: "2026-01-15",
    fxAtTradeDate: "41.25",
    ...partial,
  };
}

describe("Faz 15C — Türkçe ve uluslararası sayı ayrıştırıcı", () => {
  it("binlik ve ondalık ayraçlarını Decimal'e çevirir, 100 kat şişirmez", () => {
    for (const [raw, expected] of FORMATS) {
      const parsed = parseLocaleDecimal(raw);
      expect(parsed, raw).not.toBeNull();
      expect(parsed!.eq(expected), raw).toBe(true);
    }
    expect(parseLocaleDecimal("107.260,00")!.eq("10726000")).toBe(false);
    expect(parseLocaleDecimal("12.34.56")).toBeNull();
    expect(parseLocaleDecimal("1.23,45")).toBeNull();
  });

  it("maliyet kapısı aynı ayracı decimal.js ile ölçekler", () => {
    expect(assertPositive("107.260,00", "Maliyet", 2)).toBe("107260.00");
    expect(assertPositive("107,260.00", "Maliyet", 2)).toBe("107260.00");
    expect(assertPositive("2,24", "Kur", 2)).toBe("2.24");
    expect(assertPositive("47.885", "Birim fiyat", 3)).toBe("47.885");
    expect(assertPositive("107260.00", "Maliyet", 2)).toBe("107260.00");
    expect(assertPositive("107.260,00", "Maliyet", 2)).not.toBe("10726000.00");
    expect(() => assertPositive("12.34.56", "Maliyet", 2)).toThrow();
  });

  it("birim maliyet canlı fiyattan 10 kattan fazla uzaksa sapma işaretler", () => {
    expect(isUnitCostFarFromMarket("224", "2.47")).toBe(true);
    expect(isUnitCostFarFromMarket("2,24", "2.47")).toBe(false);
    expect(isUnitCostFarFromMarket("24.70", "2.47")).toBe(false);
    expect(isUnitCostFarFromMarket("24.71", "2.47")).toBe(true);
    expect(liveUnitPrice("2.47", "1", "TRY", "36")).toBe("2.47");
    expect(isUnitCostFarFromMarket("", liveUnitPrice("2.47", "1", "TRY", "36"))).toBe(false);
  });
});

describe("Faz 15C — düzenle ekranında sapma notu", () => {
  it("224 TL birim maliyet 2,47 TL canlı fiyata karşı amber uyarı gösterir", () => {
    const html = renderToStaticMarkup(
      createElement(HoldingEditSheet, {
        holding: holding({ unitPrice: "224", costTry: "224.00" }),
        usdTryRate: "36.00",
        onClose: () => {},
        onSave: () => {},
      }),
    );
    expect(html).toContain("data-testid=\"holding-edit-unit-gap\"");
    expect(html).toContain(UNIT_COST_GAP_NOTE);
    expect(html).toContain("border-amber-300");
    expect(html).toContain("text-amber-800");
    expect(html).not.toContain("kr-alert-error");
    expect(html).toContain("Tarihten Getir");
    expect(html).toContain("value=\"41.25\"");
  });

  it("yakın birim maliyette uyarı basmaz", () => {
    const html = renderToStaticMarkup(
      createElement(HoldingEditSheet, {
        holding: holding(),
        usdTryRate: "36.00",
        onClose: () => {},
        onSave: () => {},
      }),
    );
    expect(html).not.toContain("holding-edit-unit-gap");
    expect(html).not.toContain(UNIT_COST_GAP_NOTE);
  });
});
