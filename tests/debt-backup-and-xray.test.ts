import { describe, expect, it } from "vitest";
import {
  addDebtToState,
  deleteDebtFromState,
  makeDeterministicDebtCashflowId,
  processDueAutoPayDebts,
} from "@/components/dashboard/debtWrites";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import {
  DEBT_INSTITUTION_MAX_LEN,
  calculateFinancialXRay,
  createDebtRecord,
} from "@/core/finance";
import {
  BackupError,
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
  validateBackupPayload,
} from "@/lib/backup/backupEnvelope";

describe("Borç yedekleme, çoklu cihaz birleştirme, otomatik taksit ve Finansal Röntgen", () => {
  it("debts alanı olmayan v1.0/v1.1 yedeği hatasız geri yüklenir (debts: [], includeDebtsInNetWorth: true)", async () => {
    const legacy = createDefaultState();
    delete legacy.debts;
    delete legacy.includeDebtsInNetWorth;

    const env = await createBackupEnvelope(legacy, { now: new Date("2026-03-01T10:00:00.000Z") });
    const parsed = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(env));
    const restored = restoreStoredRecords(createDefaultState(), parsed.payload);

    expect(restored.debts).toEqual([]);
    expect(restored.includeDebtsInNetWorth).toBe(true);
  });

  it("borçlu yedek round-trip çalışır ve bozuk borç kaydını BackupError ile reddeder", async () => {
    const base = createDefaultState();
    const { state } = addDebtToState(
      base,
      {
        title: "Laptop Taksiti",
        kind: "installment",
        currency: "TRY",
        remainingAmount: "15000.00",
        monthlyPayment: "5000.00",
        totalInstallments: 4,
        remainingInstallments: 3,
        dueDay: 12,
        processedMonths: ["2026-02"],
        autoPayEnabled: true,
        autoPostToCashflow: false,
      },
      "2026-02-12T08:00:00.000Z",
    );
    state.includeDebtsInNetWorth = false;

    const env = await createBackupEnvelope(state, { now: new Date("2026-03-01T10:00:00.000Z") });
    const parsed = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(env));
    expect(parsed.payload.debts).toHaveLength(1);
    expect(parsed.payload.includeDebtsInNetWorth).toBe(false);

    // Bozuk borç kaydı reddi
    const broken = {
      ...state,
      debts: [
        {
          id: "bad-1",
          title: "Bozuk",
          kind: "installment",
          currency: "TRY",
          status: "active",
          remainingAmount: "-10.00",
        },
      ],
    };
    expect(() => validateBackupPayload(broken)).toThrowError(BackupError);
    expect(() => validateBackupPayload({ ...state, includeDebtsInNetWorth: "yes" })).toThrowError(
      BackupError,
    );
  });

  it("processDueAutoPayDebts 2 ay açılmamış senaryoda kronolojik 2 taksit işler ve tam idempotenttir", () => {
    const base = { ...createDefaultState(), cashflows: [], debts: [] };
    const { state: withDebt, created } = addDebtToState(
      base,
      {
        title: "Kredi Taksiti",
        kind: "loan",
        currency: "TRY",
        remainingAmount: "10000.00",
        monthlyPayment: "2500.00",
        totalInstallments: 4,
        remainingInstallments: 4,
        dueDay: 10,
        autoPayEnabled: true,
        autoPostToCashflow: true,
        processedMonths: ["2026-01"],
      },
      "2026-01-10T09:00:00.000Z",
    );

    // Mart 15 itibarıyla Şubat ve Mart vadesi gelmiş olmalı
    const run1 = processDueAutoPayDebts(withDebt, "2026-03-15", "2026-03-15T10:00:00.000Z");
    expect(run1.processedCount).toBe(2);
    expect(run1.addedCashflowCount).toBe(2);
    const updatedDebt = run1.state.debts![0]!;
    expect(updatedDebt.remainingAmount).toBe("5000.00");
    expect(updatedDebt.remainingInstallments).toBe(2);
    expect(updatedDebt.processedMonths).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(run1.state.cashflows.map((c) => c.id)).toEqual([
      makeDeterministicDebtCashflowId(created.id, "2026-02"),
      makeDeterministicDebtCashflowId(created.id, "2026-03"),
    ]);

    // Aynı tarihte ikinci çağrı -> 0 değişiklik
    const run2 = processDueAutoPayDebts(run1.state, "2026-03-15", "2026-03-15T11:00:00.000Z");
    expect(run2.processedCount).toBe(0);
    expect(run2.addedCashflowCount).toBe(0);
    expect(run2.state.cashflows).toHaveLength(2);
    expect(run2.state.debts![0]!.remainingAmount).toBe("5000.00");
  });

  it("vaultConflictMerge aynı borçta processedMonths union birleştirmesi yapar ve tombstone silmeyi korur", () => {
    const debtA = createDebtRecord({
      id: "d-shared",
      title: "Ortak Taksit",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "6000.00",
      monthlyPayment: "2000.00",
      processedMonths: ["2026-01", "2026-02"],
      updatedAt: "2026-02-15T10:00:00.000Z",
    });
    const debtB = createDebtRecord({
      id: "d-shared",
      title: "Ortak Taksit",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "4000.00",
      monthlyPayment: "2000.00",
      processedMonths: ["2026-01", "2026-03"],
      updatedAt: "2026-03-15T10:00:00.000Z",
    });

    const local = { ...createDefaultState(), vaultVersion: 1, debts: [debtA] };
    const remote = { ...createDefaultState(), vaultVersion: 1, debts: [debtB] };

    const merged = mergeVaultStatesDeterministically(local, remote, { isLocalDirty: true });
    expect(merged.state.debts).toHaveLength(1);
    expect(merged.state.debts![0]!.processedMonths).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(merged.state.debts![0]!.remainingAmount).toBe("4000.00");

    // Tombstone silme yarışı (90 günlük saklama penceresi içinde güncel tarih)
    const nowIso = new Date().toISOString();
    const localDeleted = deleteDebtFromState(local, "d-shared", nowIso);
    const mergedAfterDelete = mergeVaultStatesDeterministically(localDeleted, remote, {
      isLocalDirty: true,
    });
    expect(mergedAfterDelete.state.debts).toEqual([]);
  });

  it("financialXRay Brüt/Net farkını, borç hariç modunu, negatif net varlığı ve paid/deleted filtrelemesini doğrular", () => {
    const active = createDebtRecord({
      id: "d-act",
      title: "Araç Kredisi",
      kind: "loan",
      currency: "TRY",
      remainingAmount: "300000.00",
      includeInNetWorth: true,
    });
    const excluded = createDebtRecord({
      id: "d-exc",
      title: "Aile Borcu",
      kind: "other",
      currency: "TRY",
      remainingAmount: "50000.00",
      includeInNetWorth: false,
    });
    const paid = createDebtRecord({
      id: "d-paid",
      title: "Bitmiş",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "0.00",
      status: "paid",
    });
    const deleted = createDebtRecord({
      id: "d-del",
      title: "Silinmiş",
      kind: "loan",
      currency: "TRY",
      remainingAmount: "100000.00",
      deletedAt: "2026-01-01T00:00:00.000Z",
    });

    const baseInput = {
      totalPortfolioTry: "200000.00",
      totalCostTry: "180000.00",
      usdTryRate: "40.00",
      annualInflationPct: "30.00",
      fireTargetTry: "1000000.00",
      fireProgressPct: "20.00",
      fireYearsPart: 10,
      fireMonthsPart: 0,
      debts: [active, excluded, paid, deleted],
    };

    // Borç dahil: 200.000 - 300.000 = -100.000 TL (gerçek negatif net varlık)
    const withDebt = calculateFinancialXRay({ ...baseInput, includeDebtsInNetWorth: true });
    expect(withDebt.grossWorthTry).toBe("200000.00");
    expect(withDebt.deductedDebtTry).toBe("300000.00");
    expect(withDebt.debtTotalRemainingTry).toBe("350000.00");
    expect(withDebt.debtActiveCount).toBe(2);
    expect(withDebt.netWorthTry).toBe("-100000.00");

    // Borç hariç: Net === Brüt === 200.000 TL
    const withoutDebt = calculateFinancialXRay({ ...baseInput, includeDebtsInNetWorth: false });
    expect(withoutDebt.deductedDebtTry).toBe("0.00");
    expect(withoutDebt.netWorthTry).toBe("200000.00");
  });

  it("firstDueDate: 2027-01-10 olan otomatik ödeme 2026-12-13'te düşmez, 2027-01-10'da 1 taksit düşer", () => {
    const base = { ...createDefaultState(), cashflows: [], debts: [] };
    const { state: withDebt } = addDebtToState(
      base,
      {
        title: "Yeni Telefon",
        institution: "Enpara",
        kind: "installment",
        currency: "TRY",
        remainingAmount: "9000.00",
        monthlyPayment: "3000.00",
        totalInstallments: 3,
        remainingInstallments: 3,
        firstDueDate: "2027-01-10",
        autoPayEnabled: true,
        autoPostToCashflow: true,
      },
      "2026-12-13T09:00:00.000Z",
    );

    const decRun = processDueAutoPayDebts(withDebt, "2026-12-13", "2026-12-13T10:00:00.000Z");
    expect(decRun.processedCount).toBe(0);
    expect(decRun.state.debts![0]!.remainingAmount).toBe("9000.00");
    expect(decRun.state.cashflows).toHaveLength(0);

    const janRun = processDueAutoPayDebts(decRun.state, "2027-01-10", "2027-01-10T10:00:00.000Z");
    expect(janRun.processedCount).toBe(1);
    expect(janRun.addedCashflowCount).toBe(1);
    expect(janRun.state.debts![0]!.remainingAmount).toBe("6000.00");
    expect(janRun.state.debts![0]!.processedMonths).toEqual(["2027-01"]);

    // Cari/geçmiş ilk tarih (2026-12-10, bugün 2026-12-13) -> Aralık ayı işlenir
    const { state: withCurrentDebt } = addDebtToState(
      base,
      {
        title: "Kulaklık",
        kind: "installment",
        currency: "TRY",
        remainingAmount: "2000.00",
        monthlyPayment: "1000.00",
        totalInstallments: 2,
        remainingInstallments: 2,
        firstDueDate: "2026-12-10",
        autoPayEnabled: true,
        autoPostToCashflow: false,
      },
      "2026-12-13T09:00:00.000Z",
    );
    const currentRun = processDueAutoPayDebts(withCurrentDebt, "2026-12-13", "2026-12-13T10:00:00.000Z");
    expect(currentRun.processedCount).toBe(1);
    expect(currentRun.state.debts![0]!.processedMonths).toEqual(["2026-12"]);
  });

  it("firstDueDate ve institution yedek round-trip çalışır ve sınır/format ihlallerini BackupError ile reddeder", async () => {
    const base = createDefaultState();
    const { state } = addDebtToState(
      base,
      {
        title: "Koltuk",
        institution: "Garanti",
        kind: "installment",
        currency: "TRY",
        remainingAmount: "12000.00",
        monthlyPayment: "2000.00",
        totalInstallments: 6,
        remainingInstallments: 6,
        firstDueDate: "2027-01-10",
      },
      "2026-12-13T09:00:00.000Z",
    );

    const env = await createBackupEnvelope(state, { now: new Date("2026-12-13T10:00:00.000Z") });
    const parsed = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(env));
    expect(parsed.payload.debts?.[0]?.institution).toBe("Garanti");
    expect(parsed.payload.debts?.[0]?.firstDueDate).toBe("2027-01-10");
    expect(parsed.payload.debts?.[0]?.dueDay).toBe(10);

    const badInstitution = {
      ...state,
      debts: [
        {
          ...state.debts![0]!,
          institution: "X".repeat(DEBT_INSTITUTION_MAX_LEN + 1),
        },
      ],
    };
    expect(() => validateBackupPayload(badInstitution)).toThrowError(BackupError);

    const badDate = {
      ...state,
      debts: [
        {
          ...state.debts![0]!,
          firstDueDate: "2027-02-30",
        },
      ],
    };
    expect(() => validateBackupPayload(badDate)).toThrowError(BackupError);
  });
});
