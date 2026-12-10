import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  BES_PROVIDER_PRESETS,
  calculateBesSettlementDate,
  calculateContractContributionPlan,
  calculateContractTenureMonths,
  calculateContractVesting,
  createBesContract,
  createExtraBesContribution,
  generateDueBesContributions,
  settlePendingBesContribution,
  summarizePersonAnnualBesCap,
} from "@/core/finance";
import {
  applyBesContractAllocationChangeToState,
  applyBesContractOpeningBalanceToState,
  listBesExistingPositions,
  settlePendingBesContributionToState,
} from "@/components/dashboard/besPortfolioWrites";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";

function makeAgesaContract(id = "agesa-1") {
  return createBesContract({
    id,
    provider: "AgeSA",
    label: "AgeSA Bireysel",
    startDate: "2023-01-15",
    funds: [
      { symbol: "aey", weightPercent: "60" },
      { symbol: "age", weightPercent: "40" },
    ],
    stateContributionMode: "FUND_UNIT",
    stateSymbol: "agk",
    recurringPlan: { enabled: true, paused: false, amountTry: "5000", dayOfMonth: 10, paymentMethod: "BANK_ACCOUNT" },
  });
}

function makeGarantiContract(id = "garanti-1") {
  return createBesContract({
    id,
    provider: "Garanti BBVA Emeklilik",
    label: "Garanti BES",
    startDate: "2020-06-01",
    funds: [{ symbol: "geh", weightPercent: "100" }],
    stateContributionMode: "AMOUNT_ONLY",
    recurringPlan: { enabled: true, paused: false, amountTry: "3000", dayOfMonth: 15, paymentMethod: "CREDIT_CARD" },
  });
}

describe("BES V2 — Adım 1: Çoklu Sözleşme Motoru ve Store/E2EE Entegrasyonu", () => {
  it("sözleşme oluşturmayı, %100 dağılımı ve geçersiz girdileri Poka-Yoke ile doğrular", () => {
    expect(BES_PROVIDER_PRESETS).toContain("AgeSA");
    expect(BES_PROVIDER_PRESETS).toContain("Garanti BBVA Emeklilik");
    const contract = makeAgesaContract();
    expect(contract.funds).toEqual([
      { symbol: "AEY", weightPercent: "60.00" },
      { symbol: "AGE", weightPercent: "40.00" },
    ]);
    expect(contract.stateSymbol).toBe("AGK");
    expect(contract.recurringPlan.settlementDays).toBe(2);

    expect(() => createBesContract({ ...contract, funds: [{ symbol: "AEY", weightPercent: "80" }] })).toThrow(/%100/);
    expect(() => createBesContract({ ...contract, recurringPlan: { ...contract.recurringPlan, amountTry: "-100" } })).toThrow();
    expect(() => createBesContract({ ...contract, recurringPlan: { ...contract.recurringPlan, amountTry: "NaN" } })).toThrow();
    expect(() => createBesContract({ ...contract, recurringPlan: { ...contract.recurringPlan, dayOfMonth: 29 } })).toThrow(/1 ile 28/);
  });

  it("ay bazlı süre, hak ediş basamakları ve sıradaki baraja kalan ayı hesaplar", () => {
    expect(calculateContractTenureMonths("2023-01-15", "2026-01-14")).toBe(35);
    expect(calculateContractTenureMonths("2023-01-15", "2026-01-15")).toBe(36);
    expect(calculateContractTenureMonths("2026-05-01", "2026-04-01")).toBe(0);

    expect(calculateContractVesting({ startDate: "2023-01-15", asOfDate: "2026-01-14" })).toMatchObject({
      tenureMonths: 35, vestingRate: "0.00", vestingRatePct: "0.00", nextTierMonths: 36, monthsToNextTier: 1,
    });
    expect(calculateContractVesting({ startDate: "2023-01-15", asOfDate: "2026-01-15" })).toMatchObject({
      tenureMonths: 36, vestingRate: "0.15", vestingRatePct: "15.00", nextTierMonths: 72, monthsToNextTier: 36,
    });
    expect(calculateContractVesting({ startDate: "2020-01-01", asOfDate: "2026-01-01" })).toMatchObject({
      tenureMonths: 72, vestingRate: "0.35", vestingRatePct: "35.00", nextTierMonths: 120, monthsToNextTier: 48,
    });
    expect(calculateContractVesting({ startDate: "2016-01-01", asOfDate: "2026-01-01" })).toMatchObject({
      tenureMonths: 120, vestingRate: "0.60", vestingRatePct: "60.00", monthsToNextTier: 0,
    });
    expect(calculateContractVesting({ startDate: "2024-01-01", asOfDate: "2026-01-01", retirementEligible: true })).toMatchObject({
      vestingRate: "1.00", vestingRatePct: "100.00", monthsToNextTier: 0,
    });
  });

  it("kişi bazlı yıllık %20 devlet katkısı tavanını tüm sözleşmeler üzerinden toplar", () => {
    const agesa = makeAgesaContract();
    const garanti = makeGarantiContract();
    const summary = summarizePersonAnnualBesCap({
      contracts: [agesa, garanti],
      annualGrossMinimumWage: "300000",
      year: 2026,
      contributionsInYear: [
        { contractId: agesa.id, amountTry: "180000", contributionDate: "2026-03-10" },
        { contractId: garanti.id, amountTry: "150000", contributionDate: "2026-06-15" },
        { contractId: agesa.id, amountTry: "50000", contributionDate: "2025-12-10" },
      ],
    });
    expect(summary.totalContributionTry).toBe("330000.00");
    expect(summary.annualStateMatchCapTry).toBe("60000.00");
    expect(summary.rawStateMatchTry).toBe("66000.00");
    expect(summary.eligibleStateMatchTry).toBe("60000.00");
    expect(summary.cappedOutStateMatchTry).toBe("6000.00");
    expect(summary.remainingStateMatchCapTry).toBe("0.00");
    expect(summary.capUtilizationPct).toBe("100.00");
    expect(summary.byContract).toEqual([
      { contractId: agesa.id, provider: "AgeSA", label: "AgeSA Bireysel", totalContributionTry: "180000.00" },
      { contractId: garanti.id, provider: "Garanti BBVA Emeklilik", label: "Garanti BES", totalContributionTry: "150000.00" },
    ]);
  });

  it("valör/blokaj tarihini banka iş günü (hafta sonu atlayarak) ve kredi kartı takvim günü ile hesaplar", () => {
    expect(calculateBesSettlementDate("2026-12-04", "BANK_ACCOUNT")).toBe("2026-12-08");
    expect(calculateBesSettlementDate("2026-12-04", "BANK_ACCOUNT", 1)).toBe("2026-12-07");
    expect(calculateBesSettlementDate("2026-12-01", "CREDIT_CARD")).toBe("2027-01-05");
    expect(calculateBesSettlementDate("2026-12-01", "CREDIT_CARD", 25)).toBe("2026-12-26");
  });

  it("düzenli ödeme üretimi idempotenttir, paused/disabled sözleşmeleri atlar, ek ödeme ve blokaj aktarımını mühürler", () => {
    const active = makeAgesaContract("agesa-aktif");
    const paused = createBesContract({
      ...makeGarantiContract("garanti-durak"),
      recurringPlan: { enabled: true, paused: true, amountTry: "3000", dayOfMonth: 5, paymentMethod: "CREDIT_CARD" },
    });
    const disabled = createBesContract({
      ...makeGarantiContract("garanti-kapali"),
      recurringPlan: { enabled: false, paused: false, amountTry: "0", dayOfMonth: 5, paymentMethod: "BANK_ACCOUNT" },
    });

    expect(generateDueBesContributions([active, paused, disabled], [], "2026-12-09").created).toHaveLength(0);
    const firstRun = generateDueBesContributions([active, paused, disabled], [], "2026-12-10");
    expect(firstRun.created).toHaveLength(1);
    expect(firstRun.created[0]).toMatchObject({
      contractId: "agesa-aktif",
      kind: "RECURRING",
      idempotencyKey: "agesa-aktif:2026-12",
      amountTry: "5000.00",
      paymentDate: "2026-12-10",
      expectedSettlementDate: "2026-12-14",
      status: "PENDING",
    });

    const secondRun = generateDueBesContributions(firstRun.contracts, firstRun.pending, "2026-12-15");
    expect(secondRun.created).toHaveLength(0);
    expect(secondRun.pending).toHaveLength(1);

    const extra = createExtraBesContribution({
      id: "ext-1",
      contract: firstRun.contracts[0],
      amountTry: "2500",
      paymentDate: "2026-12-12",
      paymentMethod: "CREDIT_CARD",
      settlementDays: 30,
    });
    expect(extra.kind).toBe("EXTRA");
    expect(extra.expectedSettlementDate).toBe("2027-01-11");

    expect(() => settlePendingBesContribution({ pendingItem: firstRun.created[0], asOfDate: "2026-12-11" })).toThrow(/valör/);
    const settled = settlePendingBesContribution({ pendingItem: firstRun.created[0], asOfDate: "2026-12-11", forceSettle: true });
    expect(settled).toMatchObject({ status: "SETTLED", settledDate: "2026-12-11" });
    expect(() => settlePendingBesContribution({ pendingItem: settled, asOfDate: "2026-12-15", forceSettle: true })).toThrow(/zaten işlendi/);
  });

  it("BEFAS fiyatı bulunmayan fon veya devlet katkısı için kilitlemeyen tutar fallback'i uygular", () => {
    const plan = calculateContractContributionPlan({
      contract: makeAgesaContract(),
      contributionDate: "2026-12-10",
      amountTry: "1000.00",
      unitPricesBySymbol: { AEY: "2.50", AGE: null, AGK: "" },
    });
    expect(plan.lines[0]).toMatchObject({
      symbol: "AEY", amountTry: "600.00", unitPrice: "2.500000", shareQuantity: "240.000000", valuationMode: "UNIT_PRICE",
    });
    expect(plan.lines[1]).toMatchObject({
      symbol: "AGE", amountTry: "400.00", unitPrice: "400.000000", shareQuantity: "1.000000", valuationMode: "AMOUNT_FALLBACK",
    });
    expect(plan.stateContributionLine).toMatchObject({
      symbol: "AGK", amountTry: "200.00", unitPrice: "200.000000", shareQuantity: "1.000000", isStateContribution: true, valuationMode: "AMOUNT_FALLBACK",
    });
  });

  it("izole dağılım değişikliği (FUTURE_ONLY ve REBALANCE_CONTRACT) başka sözleşmelere ve eski fonlara dokunmaz", () => {
    const agesa = makeAgesaContract("agesa-1");
    const garanti = makeGarantiContract("garanti-1");
    let state: StoredAppState = {
      ...createDefaultState(),
      besContracts: [agesa, garanti],
      holdings: [
        {
          id: "legacy-geh",
          symbol: "GEH",
          name: "Eski Garanti Hisse EYF",
          assetClass: "FUND",
          subType: "EMEKLILIK",
          currency: "TRY",
          quantity: "100.000000",
          marketValueTry: "50000.00",
          costTry: "40000.00",
        },
      ],
    };

    state = applyBesContractOpeningBalanceToState(state, {
      contract: agesa,
      asOfDate: "2026-12-01",
      participantBalanceTry: "10000.00",
      stateContributionBalanceTry: "3000.00",
      unitPricesBySymbol: { AEY: "2.00", AGE: "4.00", AGK: "1.50" },
    });
    state = applyBesContractOpeningBalanceToState(state, {
      contract: garanti,
      asOfDate: "2026-12-01",
      participantBalanceTry: "8000.00",
      unitPricesBySymbol: { GEH: "5.00" },
    });
    expect(listBesExistingPositions(state.holdings, agesa.id).map((p) => p.symbol).sort()).toEqual(["AEY", "AGE", "AGK"]);

    const afterFuture = applyBesContractAllocationChangeToState(state, {
      contractId: agesa.id,
      nextFunds: [{ symbol: "AEY", weightPercent: "50" }, { symbol: "AGR", weightPercent: "50" }],
      mode: "FUTURE_ONLY",
    });
    expect(afterFuture.besContracts?.find((c) => c.id === agesa.id)?.funds.map((f) => f.symbol)).toEqual(["AEY", "AGR"]);
    expect(afterFuture.holdings).toEqual(state.holdings);

    const afterRebalance = applyBesContractAllocationChangeToState(state, {
      contractId: agesa.id,
      nextFunds: [{ symbol: "AEY", weightPercent: "50" }, { symbol: "AGR", weightPercent: "50" }],
      mode: "REBALANCE_CONTRACT",
      tradeDate: "2026-12-05",
      unitPricesBySymbol: { AEY: "2.00", AGR: "5.00" },
    });
    expect(afterRebalance.holdings.find((h) => h.id === "legacy-geh")).toMatchObject({ quantity: "100.000000", marketValueTry: "50000.00" });
    expect(afterRebalance.holdings.find((h) => h.besContractId === garanti.id && h.symbol === "GEH")?.quantity).toBe("1600.000000");
    expect(afterRebalance.holdings.find((h) => h.besContractId === agesa.id && h.symbol === "AGK")?.quantity).toBe("2000.000000");
    expect(new Decimal(afterRebalance.holdings.find((h) => h.besContractId === agesa.id && h.symbol === "AGE")?.quantity ?? "1").isZero()).toBe(true);
    expect(afterRebalance.holdings.find((h) => h.besContractId === agesa.id && h.symbol === "AGR")).toMatchObject({
      marketValueTry: "5000.00", quantity: "1000.000000",
    });

    const due = generateDueBesContributions(afterRebalance.besContracts ?? [], [], "2026-12-10");
    const withPending: StoredAppState = { ...afterRebalance, besContracts: due.contracts, besPendingContributions: due.pending };
    const settledState = settlePendingBesContributionToState(withPending, {
      pendingId: due.created[0].id,
      asOfDate: "2026-12-14",
      unitPricesBySymbol: { AEY: "2.00", AGR: "5.00" },
    });
    expect(settledState.besPendingContributions?.[0].status).toBe("SETTLED");
    expect(() => settlePendingBesContributionToState(settledState, { pendingId: due.created[0].id, asOfDate: "2026-12-15" })).toThrow(/zaten işlendi/);
  });

  it("eski StoredAppState JSON'ları parseStoredAppState ve restoreStoredRecords ile geriye dönük uyumlu açılır", () => {
    const base = createDefaultState();
    const legacy = { ...base };
    delete legacy.besContracts;
    delete legacy.besPendingContributions;

    const parsed = parseStoredAppState(JSON.stringify(legacy), createDefaultState());
    expect(parsed).not.toBeNull();
    expect(parsed?.besContracts).toEqual([]);
    expect(parsed?.besPendingContributions).toEqual([]);
    expect(parsed?.holdings).toHaveLength(base.holdings.length);

    const agesa = makeAgesaContract();
    const withContract = restoreStoredRecords(base, {
      ...legacy,
      holdings: [
        ...base.holdings,
        {
          id: "h-bes-1",
          symbol: "AEY",
          name: "AgeSA EYF",
          assetClass: "FUND",
          subType: "EMEKLILIK",
          currency: "TRY",
          quantity: "10.000000",
          marketValueTry: "100.00",
          costTry: "100.00",
          besContractId: agesa.id,
          isBesStateContribution: false,
        },
      ],
      besContracts: [agesa],
      besPendingContributions: [
        createExtraBesContribution({ id: "ext-restore", contract: agesa, amountTry: "1000", paymentDate: "2026-12-01" }),
      ],
    });
    expect(withContract.besContracts).toHaveLength(1);
    expect(withContract.besPendingContributions).toHaveLength(1);
    expect(withContract.holdings.find((h) => h.id === "h-bes-1")?.besContractId).toBe(agesa.id);
  });
});
