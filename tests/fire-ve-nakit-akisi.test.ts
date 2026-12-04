import { describe, expect, it } from "vitest";
import {
  calculateFireProjection,
  createCashflowEntry,
  generateFireTimeline,
  groupCashflowsByMonth,
  isValidIsoDate,
  summarizeCashflows,
} from "@/core/finance";

describe("FIRE Hesaplama Modulu", () => {
  it("yillik gider, mevcut portfoy, aylik katki ve reel getiri ile hedef ve sureyi hesaplar", () => {
    const result = calculateFireProjection({
      annualExpense: "120000",
      currentPortfolio: "1000000",
      monthlyContribution: "20000",
      monthlyIncome: "30000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    });

    expect(result.fireTarget).toBe("3000000.00");
    expect(result.monthlyExpense).toBe("10000.00");
    expect(result.remainingAmount).toBe("2000000.00");
    expect(result.progressPct).toBe("33.33");
    expect(result.savingsRatePct).toBe("66.67");
    expect(result.isReached).toBe(false);
    expect(result.reachable).toBe(true);
    expect(result.monthsToFire).toBeGreaterThan(50);
    expect(result.monthsToFire).toBeLessThan(90);
    expect(result.yearsToFire).not.toBeNull();
  });

  it("aylik gider ve nominal getiri + enflasyon ile Fisher reel getirisini hesaplar", () => {
    const result = calculateFireProjection({
      monthlyExpense: "10000",
      currentPortfolio: "0",
      monthlyContribution: "15000",
      expectedAnnualReturn: "0.1025",
      expectedAnnualInflation: "0.05",
    });

    // (1.1025 / 1.05) - 1 = 0.0500
    expect(result.effectiveRealAnnualReturn).toBe("0.0500");
    expect(result.annualExpense).toBe("120000.00");
    expect(result.fireTarget).toBe("3000000.00");
    expect(result.reachable).toBe(true);
  });

  it("hedefe zaten ulasilmissa 0 ay ve isReached=true dondurur", () => {
    const result = calculateFireProjection({
      annualExpense: "100000",
      currentPortfolio: "2500000",
      monthlyContribution: "0",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.04",
    });

    expect(result.isReached).toBe(true);
    expect(result.monthsToFire).toBe(0);
    expect(result.remainingAmount).toBe("0.00");
    expect(result.progressPct).toBe("100.00");
  });

  it("sifir katki ve sifir/negatif getiri ile ulasilamayan durumu guvenle isler", () => {
    const result = calculateFireProjection({
      annualExpense: "120000",
      currentPortfolio: "500000",
      monthlyContribution: "0",
      expectedRealReturn: "0",
    });

    expect(result.isReached).toBe(false);
    expect(result.reachable).toBe(false);
    expect(result.monthsToFire).toBeNull();
    expect(result.yearsToFire).toBeNull();
  });

  it("sifir/negatif gider ve gecersiz oranlari reddeder", () => {
    expect(() =>
      calculateFireProjection({
        annualExpense: "0",
        currentPortfolio: "100",
        monthlyContribution: "10",
      }),
    ).toThrow();

    expect(() =>
      calculateFireProjection({
        monthlyExpense: "-5000",
        currentPortfolio: "100",
        monthlyContribution: "10",
      }),
    ).toThrow();

    expect(() =>
      calculateFireProjection({
        annualExpense: "120000",
        currentPortfolio: "100",
        monthlyContribution: "10",
        withdrawalRate: "0",
      }),
    ).toThrow();

    expect(() =>
      calculateFireProjection({
        annualExpense: "120000",
        currentPortfolio: "100",
        monthlyContribution: "10",
        expectedRealReturn: "-1",
      }),
    ).toThrow();
  });

  it("FIRE zaman serisini yillik noktalarla uretir", () => {
    const timeline = generateFireTimeline(
      {
        annualExpense: "120000",
        currentPortfolio: "500000",
        monthlyContribution: "10000",
        expectedRealReturn: "0.05",
      },
      5,
    );

    expect(timeline).toHaveLength(6);
    expect(timeline[0]?.yearLabel).toBe("Baslangic");
    expect(timeline[5]?.yearLabel).toBe("5. Yil");
  });
});

describe("Gelir-Gider Modeli ve Servis Katmani", () => {
  it("kategorize edilmis kayitlardan net nakit akisi ve tasarruf oranini decimal.js ile hesaplar", () => {
    const entries = [
      createCashflowEntry({
        id: "1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "100000.10",
        currency: "TRY",
        flowDate: "2026-01-15",
      }),
      createCashflowEntry({
        id: "2",
        flowType: "INCOME",
        category: "DIVIDEND",
        amount: "5000.20",
        currency: "TRY",
        flowDate: "2026-01-20",
      }),
      createCashflowEntry({
        id: "3",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "25000.05",
        currency: "TRY",
        flowDate: "2026-01-05",
      }),
      createCashflowEntry({
        id: "4",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "10000.25",
        currency: "TRY",
        flowDate: "2026-01-18",
      }),
    ];

    const summary = summarizeCashflows(entries, {
      currency: "TRY",
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    });

    expect(summary.totalIncome).toBe("105000.30");
    expect(summary.totalFixedExpense).toBe("25000.05");
    expect(summary.totalVariableExpense).toBe("10000.25");
    expect(summary.totalExpense).toBe("35000.30");
    expect(summary.netCashflow).toBe("70000.00");
    expect(summary.savingsRatePct).toBe("66.67");
    expect(summary.incomeByCategory.SALARY).toBe("100000.10");
    expect(summary.expenseByCategory.HOUSING).toBe("25000.05");
  });

  it("aylik gruplamada kronolojik sira ve dogru ozet uretir", () => {
    const entries = [
      createCashflowEntry({
        id: "b",
        flowType: "INCOME",
        category: "SALARY",
        amount: "50000",
        currency: "TRY",
        flowDate: "2026-02-10",
      }),
      createCashflowEntry({
        id: "a",
        flowType: "INCOME",
        category: "SALARY",
        amount: "40000",
        currency: "TRY",
        flowDate: "2026-01-10",
      }),
    ];

    const grouped = groupCashflowsByMonth(entries, "TRY");
    expect(grouped.map((g) => g.period)).toEqual(["2026-01", "2026-02"]);
  });

  it("sifir/negatif tutar, gecersiz tarih ve gecersiz kategoriyi reddeder", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);

    expect(() =>
      createCashflowEntry({
        id: "x1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "0",
        currency: "TRY",
        flowDate: "2026-01-10",
      }),
    ).toThrow();

    expect(() =>
      createCashflowEntry({
        id: "x2",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "-100",
        currency: "TRY",
        flowDate: "2026-01-10",
      }),
    ).toThrow();

    expect(() =>
      createCashflowEntry({
        id: "x3",
        flowType: "INCOME",
        category: "SALARY",
        amount: "1000",
        currency: "TRY",
        flowDate: "2026-02-30",
      }),
    ).toThrow();

    expect(() =>
      createCashflowEntry({
        id: "x4",
        flowType: "INCOME",
        category: "HOUSING",
        amount: "1000",
        currency: "TRY",
        flowDate: "2026-01-10",
      }),
    ).toThrow();
  });
});
