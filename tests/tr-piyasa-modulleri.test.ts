import { describe, expect, it } from "vitest";
import {
  BES_STATE_MATCH_RATE,
  calculateBesContribution,
  calculateDividendYield,
  calculateInflationFromCpiIndex,
  calculateIpoCeilingScenarios,
  calculateRealPortfolioReturn,
  calculateRealReturnRate,
  compoundMonthlyInflation,
  createBesContributionRecord,
  createDividendRecord,
  getBesVestingRate,
  importTransactionsFromCsv,
  importTransactionsFromRows,
  summarizeBesPortfolio,
  summarizeDividends,
} from "@/core/finance";

describe("1. Temettu Kayit ve Getiri Modulu", () => {
  it("TRY ve USD temettu kayitlarini stopaj duserek net TL hesaplar", () => {
    const trDiv = createDividendRecord({
      id: "d-1",
      symbol: "thyao.is",
      payDate: "2026-04-15",
      grossAmount: "10000",
      withholdingTax: "1000",
      currency: "TRY",
    });
    expect(trDiv.symbol).toBe("THYAO.IS");
    expect(trDiv.netAmount).toBe("9000.00");
    expect(trDiv.netAmountTry).toBe("9000.00");

    const usDiv = createDividendRecord({
      id: "d-2",
      symbol: "SCHD",
      payDate: "2026-06-20",
      grossAmount: "100",
      withholdingTax: "20",
      currency: "USD",
      fxRateTry: "35.50",
    });
    expect(usDiv.netAmount).toBe("80.00");
    expect(usDiv.netAmountTry).toBe("2840.00");

    const summary = summarizeDividends([trDiv, usDiv], {
      monthsInPeriod: 12,
      portfolioCostTry: "200000",
      portfolioMarketValueTry: "250000",
      annualExpenseTargetTry: "118400",
    });

    expect(summary.recordCount).toBe(2);
    expect(summary.totalNetTry).toBe("11840.00");
    expect(summary.monthlyAverageNetTry).toBe("986.67");
    expect(summary.yieldOnCostPct).toBe("5.9200");
    expect(summary.yieldOnMarketPct).toBe("4.7360");
    expect(summary.fireExpenseCoveragePct).toBe("10.00");
    expect(summary.bySymbol[0].symbol).toBe("THYAO.IS");
  });

  it("gecersiz, negatif tutar ve asiri stopajda Poka-Yoke reddi verir", () => {
    expect(() =>
      createDividendRecord({
        id: "d-bad1",
        symbol: "EREGL.IS",
        payDate: "2026-05-01",
        grossAmount: "-500",
        currency: "TRY",
      }),
    ).toThrow();

    expect(() =>
      createDividendRecord({
        id: "d-bad2",
        symbol: "EREGL.IS",
        payDate: "2026-05-01",
        grossAmount: "1000",
        withholdingTax: "1200",
        currency: "TRY",
      }),
    ).toThrow();

    expect(() => calculateDividendYield("1000", "0")).toThrow();
  });
});

describe("2. BES %20 Devlet Katkisi ve Hak Edis Modulu", () => {
  it("%20 devlet katkisi ve yillik asgari ucret tavanini dogru hesaplar", () => {
    expect(BES_STATE_MATCH_RATE).toBe("0.20");

    const calc = calculateBesContribution({
      contributionAmount: "100000",
      annualGrossMinimumWage: "240000",
      priorYearContributions: "180000",
    });

    // Yillik devlet katkisi tavani: 240000 * 0.20 = 48000
    // Onceki katki: 180000 * 0.20 = 36000 -> kalan tavan: 12000
    // Yeni katki ham %20: 20000 -> hak edilen: 12000, tavan disi: 8000
    expect(calc.annualStateMatchCap).toBe("48000.00");
    expect(calc.rawStateMatch).toBe("20000.00");
    expect(calc.eligibleStateMatch).toBe("12000.00");
    expect(calc.cappedOutStateMatch).toBe("8000.00");
    expect(calc.remainingStateMatchCap).toBe("0.00");
    expect(calc.capUtilizationPct).toBe("100.00");
  });

  it("hak edis oranlarini ve cok yilli BES portfoy ozetini dogru uretir", () => {
    expect(getBesVestingRate("2")).toBe("0.00");
    expect(getBesVestingRate("3")).toBe("0.15");
    expect(getBesVestingRate("7")).toBe("0.35");
    expect(getBesVestingRate("10")).toBe("0.60");
    expect(getBesVestingRate("4", true)).toBe("1.00");

    const entries = [
      createBesContributionRecord({ id: "b-1", contributionDate: "2025-03-10", amount: "100000" }),
      createBesContributionRecord({ id: "b-2", contributionDate: "2026-02-15", amount: "300000" }),
    ];

    const summary = summarizeBesPortfolio(entries, {
      defaultAnnualGrossMinimumWage: "240000",
      annualGrossMinimumWageByYear: { 2025: "200000", 2026: "240000" },
      tenureYears: "6.5",
    });

    // 2025 (%30): 100k * 0.30 = 30k (tavan 60k)
    // 2026 (%20): 300k * 0.20 = 60k -> tavan 48k, tavan disi 12k
    expect(summary.totalContribution).toBe("400000.00");
    expect(summary.totalEligibleStateMatch).toBe("78000.00");
    expect(summary.totalCappedOutStateMatch).toBe("12000.00");
    expect(summary.vestingRatePct).toBe("35.00");
    expect(summary.vestedStateMatch).toBe("27300.00");
    expect(summary.totalWithVestedMatch).toBe("427300.00");
  });
});

describe("3. TUFE Bazli Reel Getiri Hesaplayici", () => {
  it("Fisher denklemi ile nominal ve enflasyon uzerinden reel getiri hesaplar", () => {
    // (1 + 0.50) / (1 + 0.25) - 1 = 1.5 / 1.25 - 1 = 0.20 => %20.0000
    expect(calculateRealReturnRate("50", "25")).toBe("20.0000");

    // Endeksten enflasyon: (150 / 100 - 1) * 100 = 50%
    expect(calculateInflationFromCpiIndex("100", "150")).toBe("50.0000");

    // Aylik bilesik enflasyon: 1.10 * 1.10 - 1 = 21%
    expect(compoundMonthlyInflation(["10", "10"])).toBe("21.0000");

    const portfolio = calculateRealPortfolioReturn({
      initialValueTry: "100000",
      endingNominalValueTry: "150000",
      startCpiIndex: "200",
      endCpiIndex: "250", // %25 enflasyon
    });
    expect(portfolio.nominalReturnPct).toBe("50.0000");
    expect(portfolio.inflationPct).toBe("25.0000");
    expect(portfolio.realEndingValueTry).toBe("120000.00");
    expect(portfolio.realGainTry).toBe("20000.00");
    expect(portfolio.realReturnPct).toBe("20.0000");
    expect(portfolio.beatInflation).toBe(true);
  });

  it("gecersiz enflasyon (<= -%100) veya bos aylik seride hata firlatir", () => {
    expect(() => calculateRealReturnRate("10", "-100")).toThrow();
    expect(() => compoundMonthlyInflation([])).toThrow();
  });
});

describe("4. Idempotent CSV / Excel Import Modulu", () => {
  it("ayni islemleri tekrar yuklemede tekillestirir ve gecersiz satirlari raporlar", () => {
    const csv = [
      "\uFEFFTarih;Sembol;Piyasa;Islem Tipi;Adet;Birim Fiyat;Komisyon;Para Birimi;Kur",
      "2026-03-01;THYAO;BIST;ALIS;100;250,50;25,05;TRY;35,50",
      "2026-03-01;THYAO;BIST;ALIS;100;250.50;25.05;TRY;35.50", // ayni batch ici kopya
      "2026-03-02;ASELS;BIST;ALIS;-10;80,00;0;TRY;35,50", // gecersiz negatif adet
      "2026-03-03;VOO;US;BUY;5;510,00;1,50;USD;35,60",
    ].join("\n");

    const firstPass = importTransactionsFromCsv(csv);
    expect(firstPass.summary).toEqual({
      totalRows: 4,
      importedCount: 2,
      duplicateCount: 1,
      invalidCount: 1,
    });
    expect(firstPass.skippedDuplicates[0].reason).toBe("DUPLICATE_IN_BATCH");
    expect(firstPass.invalidRows[0].rowNumber).toBe(3);

    // Ayni CSV ikinci kez mevcut parmak izleriyle yuklenirse 0 yeni kayit olmalidir
    const existing = firstPass.imported.map((tx) => tx.fingerprint);
    const secondPass = importTransactionsFromCsv(csv, { existingFingerprints: existing });
    expect(secondPass.summary.importedCount).toBe(0);
    expect(secondPass.summary.duplicateCount).toBe(3);
    expect(secondPass.summary.invalidCount).toBe(1);
  });

  it("Excel satir dizisiyle de deterministik idempotent aktarim yapar", () => {
    const rows = [
      {
        txDate: "2026-04-01",
        symbol: "TUPRS",
        txType: "DIVIDEND",
        quantity: "1",
        unitPrice: "1200.00",
        currency: "TRY",
      },
    ];
    const res1 = importTransactionsFromRows(rows);
    expect(res1.summary.importedCount).toBe(1);

    const res2 = importTransactionsFromRows(rows, {
      existingFingerprints: [res1.imported[0].fingerprint],
    });
    expect(res2.summary.importedCount).toBe(0);
    expect(res2.skippedDuplicates[0].reason).toBe("DUPLICATE_EXISTING");
  });
});

describe("5. Halka Arz Tavan Hesaplayici", () => {
  it("lot, arz fiyati ve tavan gun sayisina gore T+1..T+N tablosu uretir", () => {
    const result = calculateIpoCeilingScenarios({
      symbol: "kendi",
      lotCount: "10",
      ipoPrice: "50.00",
      ceilingDays: 3,
      commissionRate: "0.001",
    });

    expect(result.symbol).toBe("KENDI");
    expect(result.initialCostTry).toBe("500.00");
    expect(result.breakEvenDay).toBe(1);
    expect(result.scenarios).toHaveLength(3);

    // T+1: 50 * 1.1 = 55.00 => 550.00
    expect(result.scenarios[0].label).toBe("T+1");
    expect(result.scenarios[0].ceilingPrice).toBe("55.00");
    expect(result.scenarios[0].positionValueTry).toBe("550.00");

    // T+2: 55 * 1.1 = 60.50 => 605.00
    expect(result.scenarios[1].ceilingPrice).toBe("60.50");
    expect(result.scenarios[1].positionValueTry).toBe("605.00");

    // T+3: 60.50 * 1.1 = 66.55 => 665.50
    expect(result.scenarios[2].ceilingPrice).toBe("66.55");
    expect(result.scenarios[2].positionValueTry).toBe("665.50");
    expect(result.finalCeilingPrice).toBe("66.55");
  });

  it("gecersiz lot, fiyat veya tavan gun sayisinda Poka-Yoke reddi verir", () => {
    expect(() =>
      calculateIpoCeilingScenarios({ lotCount: "0", ipoPrice: "50", ceilingDays: 3 }),
    ).toThrow();
    expect(() =>
      calculateIpoCeilingScenarios({ lotCount: "10", ipoPrice: "-10", ceilingDays: 3 }),
    ).toThrow();
    expect(() =>
      calculateIpoCeilingScenarios({ lotCount: "10", ipoPrice: "50", ceilingDays: 31 }),
    ).toThrow();
  });
});
