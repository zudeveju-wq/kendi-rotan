import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import {
  addIsoDays,
  buildTermDepositRenewal,
  calculateTermDeposit,
  createTermDepositRecord,
  diffIsoDays,
  sanitizeTermDeposits,
  suggestDefaultWithholdingTaxRate,
} from "../src/core/finance/termDepositEngine";
import { TERM_DEPOSIT_MAX_RECORDS } from "../src/core/finance/termDepositTypes";

describe("Vadeli Mevduat Motoru (decimal.js)", () => {
  it("32 gunluk TRY mevduat hesabini tam hassasiyetle hesaplar", () => {
    const record = createTermDepositRecord({
      id: "td-32",
      bankName: "Ana Banka",
      currency: "TRY",
      principal: "100000",
      annualGrossRate: "45",
      withholdingTaxRate: "17.5",
      startDate: "2026-01-01",
      maturityDate: "2026-02-02",
    });

    const calc = calculateTermDeposit(record, "2026-01-01");
    expect(calc.termDays).toBe(32);

    const expectedGross = new Decimal("100000").mul("0.45").mul(new Decimal(32).div(365));
    const expectedTax = expectedGross.mul("0.175");
    const expectedNet = expectedGross.minus(expectedTax);
    expect(calc.grossInterest).toBe(expectedGross.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
    expect(calc.withholdingTax).toBe(expectedTax.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
    expect(calc.netInterest).toBe(expectedNet.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
    expect(calc.maturityTotal).toBe(
      new Decimal("100000").plus(expectedNet).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    );
    expect(calc.elapsedDays).toBe(0);
    expect(calc.remainingDays).toBe(32);
    expect(calc.accruedNetInterest).toBe("0.00");
    expect(calc.isMatured).toBe(false);
  });

  it("92 gun, 365 gun, artik yil, kusuratli oran ve %0 stopaj senaryolarini dogrular", () => {
    const d92 = createTermDepositRecord({
      id: "td-92",
      currency: "TRY",
      principal: "250000.55",
      annualGrossRate: "47.35",
      withholdingTaxRate: "17.5",
      startDate: "2026-03-01",
      maturityDate: addIsoDays("2026-03-01", 92),
    });
    expect(calculateTermDeposit(d92, "2026-03-01").termDays).toBe(92);

    // 2024 artik yil: Subat 29 ceker
    expect(diffIsoDays("2024-02-28", "2024-03-01")).toBe(2);

    const zeroTax = createTermDepositRecord({
      id: "td-365-zero",
      currency: "TRY",
      principal: "500000",
      annualGrossRate: "40",
      withholdingTaxRate: "0",
      startDate: "2026-01-01",
      maturityDate: addIsoDays("2026-01-01", 365),
    });
    const calcZero = calculateTermDeposit(zeroTax, "2026-01-01");
    expect(calcZero.grossInterest).toBe("200000.00");
    expect(calcZero.withholdingTax).toBe("0.00");
    expect(calcZero.netInterest).toBe("200000.00");
    expect(calcZero.maturityTotal).toBe("700000.00");
  });

  it("yuksek tutarlarda kayan nokta kaybi olusmadan hesaplar", () => {
    const huge = createTermDepositRecord({
      id: "td-huge",
      currency: "TRY",
      principal: "999999999.99",
      annualGrossRate: "50",
      withholdingTaxRate: "10",
      startDate: "2026-01-01",
      maturityDate: addIsoDays("2026-01-01", 365),
    });
    const calc = calculateTermDeposit(huge, "2026-01-01");
    expect(calc.grossInterest).toBe("500000000.00");
    expect(calc.withholdingTax).toBe("50000000.00");
    expect(calc.netInterest).toBe("450000000.00");
    expect(calc.maturityTotal).toBe("1449999999.99");
  });

  it("elapsedDays kelepceleme: vade oncesi, ortasi ve vade sonrasi", () => {
    const record = createTermDepositRecord({
      id: "td-elapsed",
      currency: "TRY",
      principal: "100000",
      annualGrossRate: "36.5",
      withholdingTaxRate: "10",
      startDate: "2026-05-01",
      maturityDate: "2026-05-11", // 10 gun -> brut 1000, stopaj 100, net 900
    });

    const before = calculateTermDeposit(record, "2026-04-20");
    expect(before.elapsedDays).toBe(0);
    expect(before.remainingDays).toBe(10);
    expect(before.accruedNetInterest).toBe("0.00");
    expect(before.isMatured).toBe(false);

    const mid = calculateTermDeposit(record, "2026-05-06");
    expect(mid.elapsedDays).toBe(5);
    expect(mid.remainingDays).toBe(5);
    expect(mid.accruedNetInterest).toBe("450.00");
    expect(mid.currentEstimatedValue).toBe("100450.00");
    expect(mid.isExpiringSoon).toBe(true);
    expect(mid.isMatured).toBe(false);

    const after = calculateTermDeposit(record, "2026-06-01");
    expect(after.elapsedDays).toBe(10);
    expect(after.remainingDays).toBe(0);
    expect(after.accruedNetInterest).toBe("900.00");
    expect(after.currentEstimatedValue).toBe("100900.00");
    expect(after.isMatured).toBe(true);
    expect(after.isExpiringSoon).toBe(false);
  });

  it("gecersiz/negatif girdileri ve ters tarih araliklarini reddeder", () => {
    expect(() =>
      createTermDepositRecord({
        id: "bad-1",
        currency: "TRY",
        principal: "0",
        annualGrossRate: "40",
        withholdingTaxRate: "17.5",
        startDate: "2026-01-01",
        maturityDate: "2026-02-01",
      }),
    ).toThrow();

    expect(() =>
      createTermDepositRecord({
        id: "bad-2",
        currency: "TRY",
        principal: "-1000",
        annualGrossRate: "40",
        withholdingTaxRate: "17.5",
        startDate: "2026-01-01",
        maturityDate: "2026-02-01",
      }),
    ).toThrow();

    expect(() =>
      createTermDepositRecord({
        id: "bad-3",
        currency: "TRY",
        principal: "1000",
        annualGrossRate: "-5",
        withholdingTaxRate: "17.5",
        startDate: "2026-01-01",
        maturityDate: "2026-02-01",
      }),
    ).toThrow();

    expect(() =>
      createTermDepositRecord({
        id: "bad-4",
        currency: "TRY",
        principal: "1000",
        annualGrossRate: "40",
        withholdingTaxRate: "101",
        startDate: "2026-01-01",
        maturityDate: "2026-02-01",
      }),
    ).toThrow();

    expect(() =>
      createTermDepositRecord({
        id: "bad-5",
        currency: "TRY",
        principal: "1000",
        annualGrossRate: "40",
        withholdingTaxRate: "17.5",
        startDate: "2026-02-01",
        maturityDate: "2026-02-01",
      }),
    ).toThrow();
  });

  it("varsayilan stopaj onerilerini dogru doner", () => {
    expect(suggestDefaultWithholdingTaxRate("TRY", 32)).toBe("17.5");
    expect(suggestDefaultWithholdingTaxRate("TRY", 182)).toBe("17.5");
    expect(suggestDefaultWithholdingTaxRate("TRY", 183)).toBe("15");
    expect(suggestDefaultWithholdingTaxRate("TRY", 365)).toBe("15");
    expect(suggestDefaultWithholdingTaxRate("TRY", 366)).toBe("10");
    expect(suggestDefaultWithholdingTaxRate("USD", 32)).toBe("25");
    expect(suggestDefaultWithholdingTaxRate("EUR", 365)).toBe("25");
  });

  it("temdit (sadece anapara ve anapara + net faiz) dogru calisir", () => {
    const base = createTermDepositRecord({
      id: "td-old",
      bankName: "Banka A",
      currency: "TRY",
      principal: "100000",
      annualGrossRate: "36.5",
      withholdingTaxRate: "10",
      startDate: "2026-01-01",
      maturityDate: "2026-01-11", // net 900
      updatedAt: "2026-01-01T10:00:00.000Z",
    });

    const onlyPrincipal = buildTermDepositRenewal(base, {
      newId: "td-new-1",
      mode: "principal_only",
      updatedAt: "2026-01-11T10:00:00.000Z",
    });
    expect(onlyPrincipal.closedRecord.status).toBe("closed");
    expect(onlyPrincipal.renewedRecord.principal).toBe("100000.00");
    expect(onlyPrincipal.renewedRecord.startDate).toBe("2026-01-11");
    expect(onlyPrincipal.renewedRecord.maturityDate).toBe("2026-01-21");

    const compound = buildTermDepositRenewal(base, {
      newId: "td-new-2",
      mode: "principal_plus_net",
      newAnnualGrossRate: "40",
      updatedAt: "2026-01-11T10:00:00.000Z",
    });
    expect(compound.renewedRecord.principal).toBe("100900.00");
    expect(compound.renewedRecord.annualGrossRate).toBe("40");
  });

  it("sanitizeTermDeposits bozuk kayitlari eler ve kayit tavanini korur", () => {
    const many = Array.from({ length: TERM_DEPOSIT_MAX_RECORDS + 20 }, (_, i) => ({
      id: `td-${i}`,
      currency: "TRY",
      principal: "1000",
      annualGrossRate: "40",
      withholdingTaxRate: "17.5",
      startDate: "2026-01-01",
      maturityDate: "2026-02-02",
      status: "active",
    }));
    const cleaned = sanitizeTermDeposits([null, { id: "bad" }, ...many]);
    expect(cleaned.length).toBe(TERM_DEPOSIT_MAX_RECORDS);
  });
});
