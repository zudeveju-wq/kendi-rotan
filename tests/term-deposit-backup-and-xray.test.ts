import { describe, expect, it } from "vitest";
import { createDefaultState } from "../src/components/dashboard/portfolioStoreDefaults";
import { restoreStoredRecords } from "../src/components/dashboard/recordLifecycle";
import { mergeVaultStatesDeterministically } from "../src/components/dashboard/vaultConflictMerge";
import {
  calculateFinancialXRay,
  createTermDepositRecord,
} from "../src/core/finance";
import {
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
} from "../src/lib/backup/backupEnvelope";

describe("Vadeli Mevduat Yedekleme, Birlestirme ve Finansal Rontgen", () => {
  it("termDeposits alani olmayan v1.0 yedegini hatasiz geri yukler", async () => {
    const base = createDefaultState();
    const v1State = { ...base };
    delete (v1State as { termDeposits?: unknown }).termDeposits;

    const envelope = await createBackupEnvelope(v1State, { appVersion: "1.0.0" });
    const parsed = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(envelope));
    const restored = restoreStoredRecords(base, parsed.payload);

    expect(restored.termDeposits).toEqual([]);
  });

  it("v1.1 yedek export -> import round-trip vadeli mevduatlari korur", async () => {
    const base = createDefaultState();
    const deposit = createTermDepositRecord({
      id: "td-rt-1",
      bankName: "Banka X",
      currency: "TRY",
      principal: "150000",
      annualGrossRate: "45",
      withholdingTaxRate: "17.5",
      startDate: "2026-01-01",
      maturityDate: "2026-02-02",
      updatedAt: "2026-01-02T12:00:00.000Z",
    });
    const stateWithDeposit = { ...base, isDemoData: false, termDeposits: [deposit] };

    const envelope = await createBackupEnvelope(stateWithDeposit, { appVersion: "1.1.0" });
    const parsed = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(envelope));
    const restored = restoreStoredRecords(base, parsed.payload);

    expect(restored.termDeposits).toHaveLength(1);
    expect(restored.termDeposits?.[0]).toEqual(deposit);
  });

  it("bozuk termDeposits alani iceren yedegi BackupError ile reddeder", async () => {
    const base = createDefaultState();
    const badState = {
      ...base,
      termDeposits: [
        {
          id: "td-bad",
          currency: "TRY" as const,
          principal: 10000 as unknown as string,
          annualGrossRate: "45",
          withholdingTaxRate: "17.5",
          startDate: "2026-01-01",
          maturityDate: "2026-02-02",
          status: "active" as const,
          updatedAt: "2026-01-02T12:00:00.000Z",
        },
      ],
    };
    await expect(createBackupEnvelope(badState)).rejects.toThrow();
  });

  it("vaultConflictMerge id + updatedAt + tombstone yarisini deterministik cozer", () => {
    const nowMs = Date.now();
    const tOld = new Date(nowMs - 3 * 24 * 60 * 60 * 1000).toISOString();
    const tFresh = new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString();
    const tDelete = new Date(nowMs - 1 * 24 * 60 * 60 * 1000).toISOString();
    const oldLocal = createTermDepositRecord({
      id: "td-race",
      bankName: "Eski",
      currency: "TRY",
      principal: "100000",
      annualGrossRate: "40",
      withholdingTaxRate: "17.5",
      startDate: "2026-01-01",
      maturityDate: "2026-02-02",
      updatedAt: tOld,
    });
    const freshRemote = createTermDepositRecord({
      id: "td-race",
      bankName: "Guncel",
      currency: "TRY",
      principal: "120000",
      annualGrossRate: "46",
      withholdingTaxRate: "17.5",
      startDate: "2026-01-01",
      maturityDate: "2026-02-02",
      updatedAt: tFresh,
    });
    const deletedEverywhere = createTermDepositRecord({
      id: "td-del",
      currency: "TRY",
      principal: "50000",
      annualGrossRate: "42",
      withholdingTaxRate: "17.5",
      startDate: "2026-01-01",
      maturityDate: "2026-02-02",
      updatedAt: tOld,
    });

    const localState = {
      ...createDefaultState(),
      isDemoData: false,
      termDeposits: [oldLocal, deletedEverywhere],
      deletedRecords: { "termDeposit:td-del": tDelete },
    };
    const remoteState = {
      ...createDefaultState(),
      isDemoData: false,
      termDeposits: [freshRemote, deletedEverywhere],
    };

    const merged = mergeVaultStatesDeterministically(localState, remoteState, {
      isLocalDirty: true,
    });
    expect(merged.state.termDeposits).toHaveLength(1);
    expect(merged.state.termDeposits?.[0]?.bankName).toBe("Guncel");
    expect(merged.state.termDeposits?.[0]?.principal).toBe("120000.00");
  });

  it("financialXRay aktif TL/USD/EUR mevduatlari toplar, kapali/silinmisleri haric tutar", () => {
    const tlActive = createTermDepositRecord({
      id: "td-tl",
      currency: "TRY",
      principal: "100000",
      annualGrossRate: "36.5",
      withholdingTaxRate: "10",
      startDate: "2026-05-01",
      maturityDate: "2026-05-11", // net 900 -> 5. gunde 100450
    });
    const usdActive = createTermDepositRecord({
      id: "td-usd",
      currency: "USD",
      principal: "1000",
      annualGrossRate: "0",
      withholdingTaxRate: "25",
      startDate: "2026-05-01",
      maturityDate: "2026-05-11", // 1000 USD * 36 = 36000 TL
    });
    const eurActive = createTermDepositRecord({
      id: "td-eur",
      currency: "EUR",
      principal: "500",
      annualGrossRate: "0",
      withholdingTaxRate: "25",
      startDate: "2026-05-01",
      maturityDate: "2026-05-11", // 500 EUR * 40 = 20000 TL
    });
    const closedDeposit = createTermDepositRecord({
      id: "td-closed",
      currency: "TRY",
      principal: "999999",
      annualGrossRate: "50",
      withholdingTaxRate: "10",
      startDate: "2026-05-01",
      maturityDate: "2026-05-11",
      status: "closed",
    });
    const deletedDeposit = createTermDepositRecord({
      id: "td-deleted",
      currency: "TRY",
      principal: "888888",
      annualGrossRate: "50",
      withholdingTaxRate: "10",
      startDate: "2026-05-01",
      maturityDate: "2026-05-11",
      deletedAt: "2026-05-02T00:00:00.000Z",
    });

    const result = calculateFinancialXRay({
      totalPortfolioTry: "500000",
      totalCostTry: "400000",
      usdTryRate: "36",
      annualInflationPct: "40",
      fireTargetTry: "10000000",
      fireProgressPct: "5",
      fireYearsPart: 12,
      fireMonthsPart: 0,
      termDeposits: [tlActive, usdActive, eurActive, closedDeposit, deletedDeposit],
      asOfDate: "2026-05-06",
      fxRates: { TRY: "1", USD: "36", EUR: "40" },
    });

    expect(result.termDepositActiveCount).toBe(3);
    // 100450 + 36000 + 20000 = 156450
    expect(result.termDepositTotalTry).toBe("156450.00");
    // Net Worth = 500000 + 156450 = 656450
    expect(result.netWorthTry).toBe("656450.00");
  });

  it("financialXRay EUR kuru eksikse NaN/0 zehirlemesi yapmadan guvenli doner", () => {
    const eurActive = createTermDepositRecord({
      id: "td-eur-nofx",
      currency: "EUR",
      principal: "500",
      annualGrossRate: "0",
      withholdingTaxRate: "25",
      startDate: "2026-05-01",
      maturityDate: "2026-05-11",
    });

    const result = calculateFinancialXRay({
      totalPortfolioTry: "100000",
      totalCostTry: "100000",
      usdTryRate: "36",
      annualInflationPct: "40",
      fireTargetTry: "10000000",
      fireProgressPct: "1",
      fireYearsPart: 15,
      fireMonthsPart: 0,
      termDeposits: [eurActive],
      asOfDate: "2026-05-06",
      fxRates: { TRY: "1", USD: "36" },
    });

    expect(result.termDepositMissingFxCurrencies).toEqual(["EUR"]);
    expect(Number.isNaN(Number(result.netWorthTry))).toBe(false);
    expect(result.termDepositTotalTry).toBe("18000.00");
  });
});
