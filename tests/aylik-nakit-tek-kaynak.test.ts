import { afterEach, describe, expect, it, vi } from "vitest";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/activeMonthCashflowSummary";
import {
  createDefaultState,
  derivePortfolioMetrics,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { sanitizeRecurringTemplates } from "@/components/dashboard/recordSanitizers";
import {
  createCashflowEntry,
  createRecurringTemplate,
  mergeManualAndRecurringCashflows,
  summarizeCashflows,
  type CashflowEntry,
  type RecurringCashflowTemplate,
} from "@/core/finance";

function summarizeBudgetWay(
  manual: ReadonlyArray<CashflowEntry>,
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  month: string,
) {
  const merged = mergeManualAndRecurringCashflows(manual, templates, [month]);
  return summarizeCashflows(
    merged.filter((entry) => entry.flowDate.startsWith(month)),
    { currency: "TRY" },
  );
}

const mkExpense = (
  id: string,
  amount: string,
  flowDate: string,
  opts: { isRecurring?: boolean; note?: string } = {},
) =>
  createCashflowEntry({
    id,
    flowType: "FIXED_EXPENSE",
    category: "HOUSING",
    amount,
    currency: "TRY",
    flowDate,
    isRecurring: opts.isRecurring,
    note: opts.note,
  });

const mkSalary = (
  id: string,
  amount: string,
  flowDate: string,
  opts: { isRecurring?: boolean; note?: string } = {},
) =>
  createCashflowEntry({
    id,
    flowType: "FIXED_INCOME",
    category: "SALARY",
    amount,
    currency: "TRY",
    flowDate,
    isRecurring: opts.isRecurring,
    note: opts.note,
  });

const mkTpl = (
  id: string,
  title: string,
  flowType: "FIXED_INCOME" | "FIXED_EXPENSE",
  category: string,
  amount: string,
  startMonth: string,
  note = title,
) =>
  createRecurringTemplate({
    id,
    title,
    flowType,
    category,
    amount,
    currency: "TRY",
    dayOfMonth: flowType === "FIXED_INCOME" ? 5 : 1,
    startMonth,
    note,
  });

describe("KR-FIN-AY-01 · Aylık nakit akışı tek kaynak (T1–T5, T7, T9)", () => {
  it("T1: Eski ilk ay (bağsız şablon + birebir ilk manuel kayıt) her iki yüzeyde bir kez sayılır", () => {
    const manual = [
      mkSalary("cf-maas-1", "45000.00", "2026-12-05", { note: "Maaş" }),
      mkExpense("cf-kira-1", "18000.00", "2026-12-01", { isRecurring: true, note: "Kira" }),
    ];
    const templates = [mkTpl("tpl-kira", "Kira", "FIXED_EXPENSE", "HOUSING", "18000.00", "2026-12")];

    const decOverview = summarizeActiveMonthCashflow(manual, templates, "2026-12");
    const decBudget = summarizeBudgetWay(manual, templates, "2026-12");
    expect(decOverview.totalIncome).toBe("45000.00");
    expect(decOverview.netCashflow).toBe("27000.00");
    expect(decOverview.savingsRatePct).toBe("60.00");
    expect(decBudget.totalIncome).toBe("45000.00");
    expect(decBudget.totalExpense).toBe("18000.00");
    expect(decBudget.netCashflow).toBe("27000.00");
    expect(decBudget.savingsRatePct).toBe("60.00");

    const janOverview = summarizeActiveMonthCashflow(manual, templates, "2027-01");
    const janBudget = summarizeBudgetWay(manual, templates, "2027-01");
    expect(janOverview.netCashflow).toBe("-18000.00");
    expect(janBudget.totalExpense).toBe("18000.00");
    expect(janBudget.netCashflow).toBe("-18000.00");
  });

  it("T2 (F05): Sonraki ayda tutarı şablona yakın (100,50 vs 100,00) bağımsız gider yutulmaz", () => {
    const manual = [mkExpense("cf-dec-10050", "100.50", "2026-12-10")];
    const templates = [mkTpl("tpl-nov-100", "Aidat", "FIXED_EXPENSE", "HOUSING", "100.00", "2026-11")];

    expect(summarizeActiveMonthCashflow(manual, templates, "2026-12").netCashflow).toBe("-200.50");
    const budget = summarizeBudgetWay(manual, templates, "2026-12");
    expect(budget.totalExpense).toBe("200.50");
    expect(budget.netCashflow).toBe("-200.50");
  });

  it("T3: Sonraki ayda eş tutarlı bağımsız gider (100,00 vs 100,00) yutulmaz", () => {
    const manual = [mkExpense("cf-dec-100", "100.00", "2026-12-10")];
    const templates = [mkTpl("tpl-nov-100", "Aidat", "FIXED_EXPENSE", "HOUSING", "100.00", "2026-11")];

    expect(summarizeActiveMonthCashflow(manual, templates, "2026-12").netCashflow).toBe("-200.00");
    const budget = summarizeBudgetWay(manual, templates, "2026-12");
    expect(budget.totalExpense).toBe("200.00");
    expect(budget.netCashflow).toBe("-200.00");
  });

  it("T4: Belirsiz ilk ay (iki birebir manuel kayıt veya iki şablon çakışması) eşleştirilmez", () => {
    const twoManuals = [
      mkExpense("cf-kira-a", "18000.00", "2026-12-01", { isRecurring: true, note: "Kira" }),
      mkExpense("cf-kira-b", "18000.00", "2026-12-01", { isRecurring: true, note: "Kira" }),
    ];
    const oneTpl = [mkTpl("tpl-kira", "Kira", "FIXED_EXPENSE", "HOUSING", "18000.00", "2026-12")];

    expect(summarizeActiveMonthCashflow(twoManuals, oneTpl, "2026-12").netCashflow).toBe("-54000.00");
    expect(summarizeBudgetWay(twoManuals, oneTpl, "2026-12").totalExpense).toBe("54000.00");

    // İki şablon aynı tekil kayda talip olursa ikisi de eşleştirilmez
    const oneManual = [mkExpense("cf-kira-1", "18000.00", "2026-12-01", { isRecurring: true, note: "Kira" })];
    const twoTpls = [
      mkTpl("tpl-kira-1", "Kira", "FIXED_EXPENSE", "HOUSING", "18000.00", "2026-12"),
      mkTpl("tpl-kira-2", "Kira", "FIXED_EXPENSE", "HOUSING", "18000.00", "2026-12"),
    ];
    expect(summarizeActiveMonthCashflow(oneManual, twoTpls, "2026-12").netCashflow).toBe("-54000.00");
    expect(summarizeBudgetWay(oneManual, twoTpls, "2026-12").totalExpense).toBe("54000.00");
  });

  it("T4b: Eş tutarlı eski çiftler (2 şablon + 2 imzalı manuel YouTube 129,99) birebir eşleşir", () => {
    const manual = [
      mkExpense("cf-yt-1", "129.99", "2026-12-01", { isRecurring: true, note: "YouTube" }),
      mkExpense("cf-yt-2", "129.99", "2026-12-01", { isRecurring: true, note: "YouTube" }),
    ];
    const templates = [
      mkTpl("tpl-yt-1", "YouTube", "FIXED_EXPENSE", "HOUSING", "129.99", "2026-12"),
      mkTpl("tpl-yt-2", "YouTube", "FIXED_EXPENSE", "HOUSING", "129.99", "2026-12"),
    ];
    expect(summarizeActiveMonthCashflow(manual, templates, "2026-12").netCashflow).toBe("-259.98");
    expect(summarizeBudgetWay(manual, templates, "2026-12").totalExpense).toBe("259.98");
    expect(summarizeActiveMonthCashflow(manual, templates, "2027-01").netCashflow).toBe("-259.98");
    expect(summarizeBudgetWay(manual, templates, "2027-01").totalExpense).toBe("259.98");
  });

  it("T10: Ortak/eş tutarlı giderler (2 YouTube şablonu + 2 birebir Telefon 450,00) ayrı sayılır", () => {
    const templates = [
      mkTpl("tpl-yt-1", "YouTube", "FIXED_EXPENSE", "HOUSING", "129.99", "2026-11"),
      mkTpl("tpl-yt-2", "YouTube", "FIXED_EXPENSE", "HOUSING", "129.99", "2026-11"),
    ];
    const manual = [
      mkExpense("cf-tel-1", "450.00", "2026-12-10", { isRecurring: false, note: "Telefon" }),
      mkExpense("cf-tel-2", "450.00", "2026-12-10", { isRecurring: false, note: "Telefon" }),
    ];
    expect(summarizeActiveMonthCashflow(manual, templates, "2026-12").netCashflow).toBe("-1159.98");
    expect(summarizeBudgetWay(manual, templates, "2026-12").totalExpense).toBe("1159.98");
  });

  it("T11 (F01): Özel kategori/not içindeki | ayracı imza çakışması üretmez (beklenen gider 300,00)", () => {
    const tpl = mkTpl("tpl-pipe", "TRY|200.00|Y", "FIXED_EXPENSE", "X", "100.00", "2026-12", "TRY|200.00|Y");
    const manual = [
      createCashflowEntry({
        id: "cf-pipe",
        flowType: "FIXED_EXPENSE",
        category: "X|TRY|100.00",
        amount: "200.00",
        currency: "TRY",
        flowDate: "2026-12-01",
        isRecurring: true,
        note: "Y",
      }),
    ];
    expect(summarizeActiveMonthCashflow(manual, [tpl], "2026-12").netCashflow).toBe("-300.00");
    expect(summarizeBudgetWay(manual, [tpl], "2026-12").totalExpense).toBe("300.00");
  });

  it("T5: Bozuk imza (farklı not, isRecurring yok veya 1 kuruş fark) eşleştirilmez", () => {
    const templates = [mkTpl("tpl-kira", "Kira", "FIXED_EXPENSE", "HOUSING", "18000.00", "2026-12")];

    const diffNote = [mkExpense("cf-note", "18000.00", "2026-12-01", { isRecurring: true, note: "Kira Aralık" })];
    expect(summarizeActiveMonthCashflow(diffNote, templates, "2026-12").netCashflow).toBe("-36000.00");
    expect(summarizeBudgetWay(diffNote, templates, "2026-12").totalExpense).toBe("36000.00");

    const notRecurring = [mkExpense("cf-norec", "18000.00", "2026-12-01", { isRecurring: false, note: "Kira" })];
    expect(summarizeActiveMonthCashflow(notRecurring, templates, "2026-12").netCashflow).toBe("-36000.00");
    expect(summarizeBudgetWay(notRecurring, templates, "2026-12").totalExpense).toBe("36000.00");

    const diffAmount = [mkExpense("cf-amt", "18000.01", "2026-12-01", { isRecurring: true, note: "Kira" })];
    expect(summarizeActiveMonthCashflow(diffAmount, templates, "2026-12").netCashflow).toBe("-36000.01");
    expect(summarizeBudgetWay(diffAmount, templates, "2026-12").totalExpense).toBe("36000.01");
  });

  it("T9: Aynı kategoride iki ayrı eş tutarlı maaş (sonraki ay ve ilk ay) ayrı ayrı sayılır", () => {
    // (a) Sonraki ay
    const tplBenimNov = mkTpl("tpl-maas-benim", "Maaş - Benim maaşım", "FIXED_INCOME", "SALARY", "50000.00", "2026-11");
    const manualEsim = [mkSalary("cf-maas-esim", "50000.00", "2026-12-05", { isRecurring: false, note: "Maaş - Eşimin maaşı" })];
    expect(summarizeActiveMonthCashflow(manualEsim, [tplBenimNov], "2026-12").totalIncome).toBe("100000.00");
    expect(summarizeBudgetWay(manualEsim, [tplBenimNov], "2026-12").totalIncome).toBe("100000.00");

    // (b) İlk ay: iki eski biçim çift
    const manualPair = [
      mkSalary("cf-m1", "50000.00", "2026-12-05", { isRecurring: true, note: "Maaş - Benim maaşım" }),
      mkSalary("cf-m2", "50000.00", "2026-12-05", { isRecurring: true, note: "Maaş - Eşimin maaşı" }),
    ];
    const tplPair = [
      mkTpl("tpl-m1", "Maaş - Benim maaşım", "FIXED_INCOME", "SALARY", "50000.00", "2026-12"),
      mkTpl("tpl-m2", "Maaş - Eşimin maaşı", "FIXED_INCOME", "SALARY", "50000.00", "2026-12"),
    ];
    expect(summarizeActiveMonthCashflow(manualPair, tplPair, "2026-12").totalIncome).toBe("100000.00");
    expect(summarizeBudgetWay(manualPair, tplPair, "2026-12").totalIncome).toBe("100000.00");
    expect(summarizeActiveMonthCashflow(manualPair, tplPair, "2027-01").totalIncome).toBe("100000.00");
    expect(summarizeBudgetWay(manualPair, tplPair, "2027-01").totalIncome).toBe("100000.00");
  });

  it("T7: 15.12 öncesi sentetik yedek sanitizeRecurringTemplates sonrası T1 verir ve şablonu değiştirmez", () => {
    const rawBackupTemplates = [
      {
        id: "tpl-kira-legacy",
        title: "Kira",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        currency: "TRY",
        dayOfMonth: 1,
        startMonth: "2026-12",
        endMonth: null,
        note: "Kira",
        revisions: [{ effectiveFromMonth: "2026-12", amount: "18000.00" }],
        active: true,
      },
    ];
    const sanitized = sanitizeRecurringTemplates(rawBackupTemplates);
    expect(sanitized).toHaveLength(1);
    expect(Object.hasOwn(sanitized[0]!, "firstOccurrenceCashflowId")).toBe(false);

    const manual = [
      mkSalary("cf-maas-legacy", "45000.00", "2026-12-05"),
      mkExpense("cf-kira-legacy", "18000.00", "2026-12-01", { isRecurring: true, note: "Kira" }),
    ];
    expect(summarizeActiveMonthCashflow(manual, sanitized, "2026-12").netCashflow).toBe("27000.00");
    expect(summarizeBudgetWay(manual, sanitized, "2026-12").netCashflow).toBe("27000.00");
    expect(Object.hasOwn(sanitized[0]!, "firstOccurrenceCashflowId")).toBe(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("derivePortfolioMetrics bugünün ayı için tek kaynaktan fireInput türetir", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T12:00:00"));
    const base = createDefaultState();
    const state: StoredAppState = {
      ...base,
      isDemoData: false,
      holdings: [],
      cashflows: [
        mkSalary("cf-maas-1", "45000.00", "2026-12-05"),
        mkExpense("cf-kira-1", "18000.00", "2026-12-01", { isRecurring: true, note: "Kira" }),
      ],
      recurringTemplates: [mkTpl("tpl-kira", "Kira", "FIXED_EXPENSE", "HOUSING", "18000.00", "2026-12")],
    };
    const derived = derivePortfolioMetrics(state);
    expect(derived.fireInput.monthlyIncome).toBe("45000.00");
    expect(derived.fireInput.monthlyContribution).toBe("27000.00");
  });
});
