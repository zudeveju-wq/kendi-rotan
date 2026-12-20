import { describe, expect, it } from "vitest";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  computePayloadChecksum,
  parseAndValidateBackupEnvelope,
} from "@/lib/backup/backupEnvelope";

function makeBaseState(): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1,
    isDemoData: false,
    deviceId: "11111111-1111-4111-8111-111111111111",
    usdTryRate: "35.00",
    holdings: [],
    cashflows: [],
    recurringTemplates: [],
    portfolios: [
      { id: "default", name: "Ana Portföy", createdAt: "2026-01-01T00:00:00.000Z" },
    ],
    debts: [],
    termDeposits: [],
  };
}

async function serializeBackupFromRaw(state: StoredAppState): Promise<string> {
  const checksumSha256 = await computePayloadChecksum(state);
  return JSON.stringify({
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: "2026-12-19T19:00:00.000Z",
    appVersion: "test",
    checksumSha256,
    integritySha256: checksumSha256,
    payload: state,
  });
}

describe("KR-FIN-AY-02 · F26 Kırpınca Çakışan Kimlik Reddi (T-F26a/b/c)", () => {
  it("T-F26a: kırpılınca çakışan şablon kimlikleri (' tpl-a ' ve 'tpl-a') yerel yükleme, geri yükleme ve yedekte reddedilir", async () => {
    const base = makeBaseState();
    const colliding: StoredAppState = {
      ...base,
      recurringTemplates: [
        {
          id: " tpl-a ",
          title: "Kira",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          currency: "TRY",
          dayOfMonth: 5,
          startMonth: "2026-11",
          endMonth: null,
          active: true,
          note: "",
          revisions: [{ effectiveFromMonth: "2026-11", amount: "18000.00" }],
        },
        {
          id: "tpl-a",
          title: "Aidat",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          currency: "TRY",
          dayOfMonth: 5,
          startMonth: "2026-11",
          endMonth: null,
          active: true,
          note: "",
          revisions: [{ effectiveFromMonth: "2026-11", amount: "1500.00" }],
        },
      ],
    };

    expect(parseStoredAppState(JSON.stringify(colliding), base)).toBeNull();
    expect(() => restoreStoredRecords(base, colliding)).toThrow(/Şablon kimlikleri çakışıyor/);
    const rawBackup = await serializeBackupFromRaw(colliding);
    await expect(parseAndValidateBackupEnvelope(rawBackup)).rejects.toThrow(/Şablon kimlikleri çakışıyor/);
  });

  it("T-F26b (varlık): ' h-1 ' ve 'h-1' üç noktada da 'Varlık kimlikleri çakışıyor' ile reddedilir", async () => {
    const base = makeBaseState();
    const colliding: StoredAppState = {
      ...base,
      holdings: [
        {
          id: " h-1 ",
          symbol: "THYAO",
          name: "THY",
          assetClass: "BIST",
          currency: "TRY",
          quantity: "10",
          marketValueTry: "3000.00",
          costTry: "2500.00",
          portfolioId: "default",
        },
        {
          id: "h-1",
          symbol: "ASELS",
          name: "Aselsan",
          assetClass: "BIST",
          currency: "TRY",
          quantity: "5",
          marketValueTry: "1000.00",
          costTry: "900.00",
          portfolioId: "default",
        },
      ],
    };

    expect(parseStoredAppState(JSON.stringify(colliding), base)).toBeNull();
    expect(() => restoreStoredRecords(base, colliding)).toThrow(/Varlık kimlikleri çakışıyor/);
    const rawBackup = await serializeBackupFromRaw(colliding);
    await expect(parseAndValidateBackupEnvelope(rawBackup)).rejects.toThrow(/Varlık kimlikleri çakışıyor/);
  });

  it("T-F26b (portföy, borç, vadeli mevduat, kurumsal işlem): kırpılınca çakışan kimlikler reddedilir", async () => {
    const base = makeBaseState();

    const collidingPortfolios: StoredAppState = {
      ...base,
      portfolios: [
        { id: " p-1 ", name: "Ana", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "p-1", name: "Yedek", createdAt: "2026-01-02T00:00:00.000Z" },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(collidingPortfolios), base)).toBeNull();
    expect(() => restoreStoredRecords(base, collidingPortfolios)).toThrow(/Portföy kimlikleri çakışıyor/);
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(collidingPortfolios)),
    ).rejects.toThrow(/Portföy kimlikleri çakışıyor/);

    const collidingDebts: StoredAppState = {
      ...base,
      debts: [
        {
          id: " d-1 ",
          kind: "credit_card",
          title: "Kart 1",
          remainingAmount: "5000.00",
          currency: "TRY",
          status: "active",
          monthlyPayment: "1000.00",
          dueDay: 15,
          includeInNetWorth: true,
          autoPayEnabled: false,
          autoPostToCashflow: false,
          processedMonths: [],
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "d-1",
          kind: "credit_card",
          title: "Kart 2",
          remainingAmount: "3000.00",
          currency: "TRY",
          status: "active",
          monthlyPayment: "500.00",
          dueDay: 20,
          includeInNetWorth: true,
          autoPayEnabled: false,
          autoPostToCashflow: false,
          processedMonths: [],
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(collidingDebts), base)).toBeNull();
    expect(() => restoreStoredRecords(base, collidingDebts)).toThrow(/Borç kimlikleri çakışıyor/);
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(collidingDebts)),
    ).rejects.toThrow(/Borç kimlikleri çakışıyor/);

    const collidingDeposits: StoredAppState = {
      ...base,
      termDeposits: [
        {
          id: " td-1 ",
          bankName: "Banka A",
          principal: "100000.00",
          currency: "TRY",
          annualGrossRate: "45.00",
          withholdingTaxRate: "15.00",
          startDate: "2026-12-01",
          maturityDate: "2027-01-02",
          status: "active",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "td-1",
          bankName: "Banka B",
          principal: "50000.00",
          currency: "TRY",
          annualGrossRate: "42.00",
          withholdingTaxRate: "15.00",
          startDate: "2026-12-01",
          maturityDate: "2027-01-02",
          status: "active",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(collidingDeposits), base)).toBeNull();
    expect(() => restoreStoredRecords(base, collidingDeposits)).toThrow(/Vadeli mevduat kimlikleri çakışıyor/);
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(collidingDeposits)),
    ).rejects.toThrow(/Vadeli mevduat kimlikleri çakışıyor/);

    const collidingCorp: StoredAppState = {
      ...base,
      holdings: [
        {
          id: "h-ca",
          symbol: "THYAO",
          name: "THY",
          assetClass: "BIST",
          currency: "TRY",
          quantity: "10",
          marketValueTry: "3000.00",
          costTry: "2500.00",
          portfolioId: "default",
          corporateActions: [
            {
              id: " ca-1 ",
              kind: "split",
              effectiveDate: "2026-12-01",
              ratioNumerator: "2",
              ratioDenominator: "1",
              preQuantity: "10",
              postQuantity: "20",
              appliedAt: "2026-12-01T00:00:00.000Z",
            },
            {
              id: "ca-1",
              kind: "bonus",
              effectiveDate: "2026-12-02",
              ratioNumerator: "3",
              ratioDenominator: "2",
              preQuantity: "20",
              postQuantity: "30",
              appliedAt: "2026-12-02T00:00:00.000Z",
            },
          ],
        },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(collidingCorp), base)).toBeNull();
    expect(() => restoreStoredRecords(base, collidingCorp)).toThrow(/Kurumsal işlem kimlikleri çakışıyor/);
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(collidingCorp)),
    ).rejects.toThrow(/Kurumsal işlem kimlikleri çakışıyor/);
  });

  it("T-F26c (gerileme): çakışmasız tek ' tpl-b ' ve birebir aynı iki ham kimlik kabul edilir", async () => {
    const base = makeBaseState();
    const singlePadded: StoredAppState = {
      ...base,
      recurringTemplates: [
        {
          id: " tpl-b ",
          title: "İnternet",
          flowType: "FIXED_EXPENSE",
          category: "UTILITIES",
          currency: "TRY",
          dayOfMonth: 10,
          startMonth: "2026-11",
          endMonth: null,
          active: true,
          note: "",
          revisions: [{ effectiveFromMonth: "2026-11", amount: "500.00" }],
        },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(singlePadded), base)).not.toBeNull();
    expect(() => restoreStoredRecords(base, singlePadded)).not.toThrow();
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(singlePadded)),
    ).resolves.toBeDefined();

    const exactDuplicateRaw: StoredAppState = {
      ...base,
      recurringTemplates: [
        {
          id: "tpl-dup",
          title: "Kira",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          currency: "TRY",
          dayOfMonth: 5,
          startMonth: "2026-11",
          endMonth: null,
          active: true,
          note: "",
          revisions: [{ effectiveFromMonth: "2026-11", amount: "18000.00" }],
        },
        {
          id: "tpl-dup",
          title: "Kira Kopya",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          currency: "TRY",
          dayOfMonth: 5,
          startMonth: "2026-11",
          endMonth: null,
          active: true,
          note: "",
          revisions: [{ effectiveFromMonth: "2026-11", amount: "18000.00" }],
        },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(exactDuplicateRaw), base)).not.toBeNull();
    expect(() => restoreStoredRecords(base, exactDuplicateRaw)).not.toThrow();
  });

  it("T-F26-EK (temettü): ' d-1 ' ve 'd-1' üç noktada reddedilir; çakışmasız tek ' d-2 ' kabul edilir", async () => {
    const base = makeBaseState();
    const collidingDivs: StoredAppState = {
      ...base,
      dividends: [
        { id: " d-1 ", symbol: "THYAO", payDate: "2026-12-01", grossAmount: "100.00", withholdingTax: "10.00", currency: "TRY" },
        { id: "d-1", symbol: "THYAO", payDate: "2026-12-02", grossAmount: "200.00", withholdingTax: "20.00", currency: "TRY" },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(collidingDivs), base)).toBeNull();
    expect(() => restoreStoredRecords(base, collidingDivs)).toThrow(/Temettü kimlikleri çakışıyor/);
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(collidingDivs)),
    ).rejects.toThrow(/Temettü kimlikleri çakışıyor/);

    const singlePaddedDiv: StoredAppState = {
      ...base,
      dividends: [
        { id: " d-2 ", symbol: "THYAO", payDate: "2026-12-05", grossAmount: "150.00", withholdingTax: "15.00", currency: "TRY" },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(singlePaddedDiv), base)).not.toBeNull();
    expect(() => restoreStoredRecords(base, singlePaddedDiv)).not.toThrow();
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(singlePaddedDiv)),
    ).resolves.toBeDefined();
  });

  it("R2-F26-CF (nakit): ' cf-1 ' (100.00) ve 'cf-1' (200.00) üç giriş noktasında reddedilir", async () => {
    const base = makeBaseState();
    const collidingCf: StoredAppState = {
      ...base,
      cashflows: [
        { id: " cf-1 ", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "100.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "A" },
        { id: "cf-1", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "200.00", currency: "TRY", flowDate: "2026-12-02", isRecurring: false, note: "B" },
      ],
    };
    expect(parseStoredAppState(JSON.stringify(collidingCf), base)).toBeNull();
    expect(() => restoreStoredRecords(base, collidingCf)).toThrow(/Gelir\/gider kimlikleri çakışıyor\./);
    await expect(
      parseAndValidateBackupEnvelope(await serializeBackupFromRaw(collidingCf)),
    ).rejects.toThrow(/Gelir\/gider kimlikleri çakışıyor\./);
  });
});
