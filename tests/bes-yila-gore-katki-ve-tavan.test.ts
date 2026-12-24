import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { settlePendingBesContributionToState } from "@/components/dashboard/besContractWrites";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import {
  calculateBesContribution,
  calculateContractContributionPlan,
  createBesContract,
  createBesContributionRecord,
  createExtraBesContribution,
  formatBesWageFallbackNote,
  summarizeBesPortfolio,
  summarizePersonAnnualBesCap,
} from "@/core/finance";
import { calculateMonthlyBesContribution } from "@/core/finance/besAllocationBasket";

const ROOT = path.resolve(__dirname, "..");

function makeSampleContract(id = "c-bes-1") {
  return createBesContract({
    id,
    provider: "AgeSA",
    label: "Emeklilik Planım",
    startDate: "2020-01-01",
    funds: [{ symbol: "AEY", weightPercent: "100" }],
    stateContributionMode: "FUND_UNIT",
    stateSymbol: "AEH",
    recurringPlan: {
      enabled: true,
      amountTry: "1000.00",
      dayOfMonth: 5,
      paymentMethod: "BANK_ACCOUNT",
    },
  });
}

describe("BES yıla göre devlet katkısı ve tavan motoru (T1-T7, T11, T12)", () => {
  it("T1: 2026 yılı, kayıtlı 396360.00 ve 10.000 TL katkı için 79.272 / 2.000 / 77.272 üretir", () => {
    const contract = makeSampleContract();
    const summary = summarizePersonAnnualBesCap({
      contracts: [contract],
      contributionsInYear: [{ contractId: contract.id, amountTry: "10000.00", contributionDate: "2026-06-15" }],
      annualGrossMinimumWage: "396360.00",
      year: 2026,
    });
    expect(summary.annualStateMatchCapTry).toBe("79272.00");
    expect(summary.eligibleStateMatchTry).toBe("2000.00");
    expect(summary.remainingStateMatchCapTry).toBe("77272.00");
    expect(summary.isWageFallback).toBe(false);
  });

  it("T2: 01.01.2027'de aynı 396360.00 kaydı otomatik 2027 değerine geçer", () => {
    const contract = makeSampleContract();
    const summary = summarizePersonAnnualBesCap({
      contracts: [contract],
      contributionsInYear: [{ contractId: contract.id, amountTry: "10000.00", contributionDate: "2027-01-01" }],
      annualGrossMinimumWage: "396360.00",
      year: 2027,
    });
    expect(summary.annualGrossMinimumWage).toBe("515592.00");
    expect(summary.annualStateMatchCapTry).toBe("103118.40");
    expect(summary.eligibleStateMatchTry).toBe("2000.00");
    expect(summary.remainingStateMatchCapTry).toBe("101118.40");
    expect(summary.remainingContributionHeadroomTry).toBe("505592.00");
    expect(summary.isWageFallback).toBe(false);
  });

  it("T3: 2027'de 600.000 TL katkı için tavan 103.118,40 ve tavan dışı 16.881,60 hesaplar", () => {
    const contract = makeSampleContract();
    const summary = summarizePersonAnnualBesCap({
      contracts: [contract],
      contributionsInYear: [{ contractId: contract.id, amountTry: "600000.00", contributionDate: "2027-05-01" }],
      annualGrossMinimumWage: "396360.00",
      year: 2027,
    });
    expect(summary.eligibleStateMatchTry).toBe("103118.40");
    expect(summary.cappedOutStateMatchTry).toBe("16881.60");
  });

  it("T4: 2027'de tablo dışı özel ücret (500.000 TL) korunur ve tavan 100.000,00 olur", () => {
    const contract = makeSampleContract();
    const summary = summarizePersonAnnualBesCap({
      contracts: [contract],
      contributionsInYear: [],
      annualGrossMinimumWage: "500000",
      year: 2027,
    });
    expect(summary.annualGrossMinimumWage).toBe("500000.00");
    expect(summary.annualStateMatchCapTry).toBe("100000.00");
    expect(summary.isWageFallback).toBe(false);
  });

  it("T5 (motor): 2028 ileri yılında 2027 değerine düşer ve tek satır not üretir; 2026/2027'de not yok", () => {
    const contract = makeSampleContract();
    const s2028 = summarizePersonAnnualBesCap({
      contracts: [contract],
      contributionsInYear: [],
      annualGrossMinimumWage: "396360.00",
      year: 2028,
    });
    expect(s2028.annualStateMatchCapTry).toBe("103118.40");
    expect(s2028.isWageFallback).toBe(true);
    expect(s2028.resolvedWageYear).toBe(2027);
    expect(
      formatBesWageFallbackNote({
        requestedYear: 2028,
        resolvedFromYear: s2028.resolvedWageYear,
        isFallbackToLatest: s2028.isWageFallback,
      }),
    ).toBe("2028 asgari ücreti henüz tanımlı değil; 2027 değeriyle hesaplandı.");

    for (const y of [2026, 2027]) {
      const s = summarizePersonAnnualBesCap({
        contracts: [contract],
        contributionsInYear: [],
        annualGrossMinimumWage: "396360.00",
        year: y,
      });
      expect(s.isWageFallback).toBe(false);
      expect(
        formatBesWageFallbackNote({
          requestedYear: y,
          resolvedFromYear: s.resolvedWageYear,
          isFallbackToLatest: s.isWageFallback,
        }),
      ).toBeNull();
    }
  });

  it("T6: 1.000 TL katkı sözleşme, sepet ve yıllık özet hesaplarının üçünde de ödeme yılı oranını uygular", () => {
    const contract = makeSampleContract();
    const cases = [
      { date: "2021-06-15", year: 2021, match: "250.00", rate: "0.25", weight: "25.00" },
      { date: "2022-01-10", year: 2022, match: "300.00", rate: "0.30", weight: "30.00" },
      { date: "2025-12-31", year: 2025, match: "300.00", rate: "0.30", weight: "30.00" },
      { date: "2026-01-01", year: 2026, match: "200.00", rate: "0.20", weight: "20.00" },
      { date: "2027-01-02", year: 2027, match: "200.00", rate: "0.20", weight: "20.00" },
    ] as const;

    for (const c of cases) {
      // 1) Sözleşme planı
      const contractPlan = calculateContractContributionPlan({
        contract,
        contributionDate: c.date,
        amountTry: "1000.00",
      });
      expect(contractPlan.stateMatchTry).toBe(c.match);
      expect(contractPlan.stateMatchRate).toBe(c.rate);
      expect(contractPlan.stateContributionLine?.weightPercent).toBe(c.weight);

      // 2) Sepet planı
      const basketPlan = calculateMonthlyBesContribution({
        contributionDate: c.date,
        katkiTL: "1000.00",
        funds: [{ symbol: "AEY", weightPercent: "100", unitPrice: "2.00" }],
        includeStateContribution: true,
        stateContribution: { symbol: "AEH", unitPrice: "1.00" },
      });
      expect(basketPlan.stateMatchTry).toBe(c.match);
      expect(basketPlan.stateMatchRate).toBe(c.rate);
      expect(basketPlan.stateContributionLine?.weightPercent).toBe(c.weight);

      // 3) Yıllık özet hesapları (kişi bazlı + portföy özeti + tekil katkı)
      const capSummary = summarizePersonAnnualBesCap({
        contracts: [contract],
        contributionsInYear: [{ contractId: contract.id, amountTry: "1000.00", contributionDate: c.date }],
        year: c.year,
      });
      expect(capSummary.eligibleStateMatchTry).toBe(c.match);
      expect(capSummary.stateMatchRate).toBe(c.rate);

      const portfolioSummary = summarizeBesPortfolio(
        [createBesContributionRecord({ id: `r-${c.year}`, contributionDate: c.date, amount: "1000.00" })],
        {},
      );
      expect(portfolioSummary.totalEligibleStateMatch).toBe(c.match);
      expect(portfolioSummary.yearlyBreakdown[0]?.stateMatchRate).toBe(c.rate);
    }
  });

  it("T7: ödeme 31.12.2025, işleme 05.01.2026 bekleyen katkıda oran %30, fon alım tarihi 05.01.2026 olur", () => {
    const contract = makeSampleContract("c-t7");
    const pending = createExtraBesContribution({
      id: "p-t7",
      contract,
      amountTry: "1000.00",
      paymentDate: "2025-12-31",
      paymentMethod: "BANK_ACCOUNT",
      settlementDays: 2,
    });
    const baseState: StoredAppState = {
      ...createDefaultState(),
      besContracts: [contract],
      besPendingContributions: [pending],
    };
    const nextState = settlePendingBesContributionToState(baseState, {
      pendingId: pending.id,
      asOfDate: "2026-01-05",
      unitPricesBySymbol: { AEY: "2.00", AEH: "1.50" },
    });

    const participantHolding = nextState.holdings.find((h) => h.symbol === "AEY");
    const stateHolding = nextState.holdings.find((h) => h.symbol === "AEH" && h.isBesStateContribution);
    expect(participantHolding?.tradeDate).toBe("2026-01-05");
    expect(participantHolding?.quantity).toBe("500.000000");
    expect(stateHolding?.marketValueTry).toBe("300.00");
    expect(stateHolding?.costTry).toBe("300.00");
    expect(stateHolding?.tradeDate).toBe("2026-01-05");
    expect(stateHolding?.quantity).toBe("200.000000");
  });

  it("T11: kayıtlı 2025 devlet katkısı (200 TL) açılışta ve yeni 2026 katkısında geriye dönük değişmez (B4)", () => {
    const contract = makeSampleContract("c-t11");
    const stateWithLegacyMatch: StoredAppState = {
      ...createDefaultState(),
      besContracts: [contract],
      holdings: [
        {
          id: "h-state-2025",
          symbol: "AEH",
          name: "Devlet Katkısı",
          assetClass: "FUND",
          subType: "EMEKLILIK",
          currency: "TRY",
          quantity: "200.000000",
          marketValueTry: "200.00",
          costTry: "200.00",
          unitPrice: "1.000000",
          tradeDate: "2025-08-15",
          isBesStateContribution: true,
          besContractId: contract.id,
        },
      ],
    };

    const parsed = parseStoredAppState(JSON.stringify(stateWithLegacyMatch), createDefaultState());
    expect(parsed?.holdings[0]?.marketValueTry).toBe("200.00");
    expect(parsed?.holdings[0]?.costTry).toBe("200.00");

    const pending2026 = createExtraBesContribution({
      id: "p-t11-2026",
      contract,
      amountTry: "1000.00",
      paymentDate: "2026-03-10",
      settleImmediately: true,
    });
    const afterNew = settlePendingBesContributionToState(
      { ...parsed!, besPendingContributions: [pending2026] },
      { pendingId: pending2026.id, asOfDate: "2026-03-10", forceSettle: true, unitPricesBySymbol: { AEH: "1.00" } },
    );
    const stateHolding = afterNew.holdings.find((h) => h.id === "h-state-2025");
    // 200 (eski 2025 korunmuş) + 200 (yeni 2026 %20) = 400.00 (asla 300+200=500 olmaz)
    expect(stateHolding?.marketValueTry).toBe("400.00");
    expect(stateHolding?.costTry).toBe("400.00");
  });

  it("T12: 2025 ödemesi 33,35 TL için devlet katkısı 10,01 (ROUND_HALF_UP) olur", () => {
    const calc = calculateBesContribution({ contributionAmount: "33.35", year: 2025 });
    expect(calc.rawStateMatch).toBe("10.01");
    expect(calc.eligibleStateMatch).toBe("10.01");
    expect(calc.stateMatchRate).toBe("0.30");

    const contractPlan = calculateContractContributionPlan({
      contract: makeSampleContract("c-t12"),
      contributionDate: "2025-11-15",
      amountTry: "33.35",
    });
    expect(contractPlan.stateMatchTry).toBe("10.01");
  });
});

describe("Mimari kilit: BES_2026_* ve BES_STATE_MATCH_RATE hesaplarda tarihsiz kullanılmaz", () => {
  it("motor ve arayüz hesap dosyaları sabit oran/2026 ücreti doğrudan kullanmaz ve sistem saati okumaz", () => {
    const noConstantFiles = [
      "src/core/finance/besContractEngine.ts",
      "src/core/finance/besContractSchedule.ts",
      "src/core/finance/besAllocationBasket.ts",
      "src/components/portfolio/BesContractsSection.tsx",
      "src/components/portfolio/TrCalculatorsPanel.tsx",
      "src/components/dashboard/dashboardInsights.ts",
    ];
    for (const rel of noConstantFiles) {
      const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(content, `${rel} içinde BES_STATE_MATCH_RATE yasak`).not.toMatch(/\bBES_STATE_MATCH_RATE\b/);
      expect(content, `${rel} içinde BES_2026_* yasak`).not.toMatch(/\bBES_2026_[A-Z0-9_]+\b/);
    }

    const besEngine = fs.readFileSync(path.join(ROOT, "src/core/finance/besEngine.ts"), "utf8");
    const bodyStart = besEngine.indexOf("export function ");
    const engineBodies = besEngine.slice(bodyStart);
    expect(engineBodies).not.toMatch(/\bBES_STATE_MATCH_RATE\b/);
    expect(engineBodies).not.toMatch(/\bBES_2026_[A-Z0-9_]+\b/);

    const rules = fs.readFileSync(path.join(ROOT, "src/core/finance/besYearRules.ts"), "utf8");
    expect(rules).not.toMatch(/\bnew\s+Date\b|\bDate\.now\b/);
  });
});
