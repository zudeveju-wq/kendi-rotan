// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/activeMonthCashflowSummary";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import {
  buildDurableRestoredState,
  parseStoredAppState,
  writeStoredAppState,
} from "@/components/dashboard/portfolioStoreStorage";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import * as finance from "@/core/finance";
import {
  BackupError,
  computePayloadChecksum,
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
} from "@/lib/backup/backupEnvelope";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe("KR-FIN-AY-01-EK2/EK3 · Panel, FIRE Bütçe ve Fail-Closed Doğrulaması (T12–T15)", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
    window.localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          usdTryRate: "36.00",
          eurTryRate: "39.00",
          updatedAt: "2026-12-15T10:00:00.000Z",
          prices: {},
        }),
      }),
    );
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("T12 (F02): Bütçe 6 aylık grafiği pencere dışı ayı (2026-02) göstermez, 2026-03 gideri 1.000,00 olur", async () => {
    vi.setSystemTime(new Date("2026-08-15T12:00:00.000Z"));
    const templates = [
      finance.createRecurringTemplate({
        id: "tpl-aidat",
        title: "Aidat",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "1000.00",
        currency: "TRY",
        dayOfMonth: 5,
        startMonth: "2026-01",
        endMonth: "2026-03",
        note: "Aidat",
      }),
    ];
    const cashflows = [
      finance.createCashflowEntry({
        id: "cf-feb",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "500.00",
        currency: "TRY",
        flowDate: "2026-02-10",
        note: "Ek gider",
      }),
    ];

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        React.createElement(FireAndCashflowPanel, {
          annualExpense: "240000",
          expectedRealReturn: "0.05",
          cashflows,
          recurringTemplates: templates,
          onUpdateFireSettings: vi.fn(),
          onAddCashflow: vi.fn(),
          onRemoveCashflow: vi.fn(),
          onUpdateCashflow: vi.fn(),
        }),
      );
    });

    // Seçili ayı 2026-08 yap
    const picker = host.querySelector<HTMLInputElement>('[data-testid="budget-month-picker"]')!;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(picker, "2026-08");
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // Grafikte 2026-02 grubu olmamalı, 2026-03 bulunmalı ve seçildiğinde gider 1.000,00 TL olmalı
    const febGroup = host.querySelector('[data-testid="cashflow-month-group-2026-02"]');
    expect(febGroup).toBeNull();
    const marGroup = host.querySelector('[data-testid="cashflow-month-group-2026-03"]');
    expect(marGroup).not.toBeNull();
    await act(async () => {
      marGroup!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const comboSummaryText =
      host.querySelector('[data-testid="cashflow-combo-selected-summary"]')?.textContent?.replace(/\s+/g, " ") ?? "";
    expect(comboSummaryText).toContain("Gider: 1.000,00 TL");
    // Negatif kontrol: mevcut kodda 1.000,00 dışında gider olmamalı ve grafik pencere özeti sabit metinle doğrulanmalı
    expect(comboSummaryText).toContain("Mart 2026");
  });

  it("T13 (F03): Faz3Dashboard Bütçe/Hedef sekmesine monthlyIncome aktarır ve FIRE tasarruf oranı %55,56 olur", async () => {
    const spy = vi.spyOn(finance, "buildFireProgressSeries");
    const seed = {
      version: 1,
      isDemoData: false,
      usdTryRate: "36.00",
      eurTryRate: "39.00",
      holdings: [],
      dividends: [],
      debts: [],
      termDeposits: [],
      cashflows: [
        {
          id: "cf-maas",
          flowType: "FIXED_INCOME",
          category: "SALARY",
          amount: "45000.00",
          currency: "TRY",
          flowDate: "2026-12-05",
          isRecurring: false,
          note: "Maaş",
        },
        {
          id: "cf-kira",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          amount: "18000.00",
          currency: "TRY",
          flowDate: "2026-12-01",
          isRecurring: true,
          note: "Kira",
        },
      ],
      recurringTemplates: [
        {
          id: "tpl-kira",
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
      ],
      fireSettings: {
        annualExpense: "240000",
        withdrawalRate: "0.04",
        expectedRealReturn: "0.05",
      },
      besSettings: {
        tenureYears: "4",
        isRetired: false,
        annualGrossMinimumWage: "396360",
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        React.createElement(Faz3Dashboard as React.FC<{ initialTab?: "fire" }>, { initialTab: "fire" }),
      );
    });

    const callsWithSeed = spy.mock.calls.filter(([arg]) => String(arg.annualExpense) === "240000");
    expect(callsWithSeed.length).toBeGreaterThanOrEqual(2);
    for (const [arg] of callsWithSeed) {
      expect(arg.monthlyIncome).toBe("45000.00");
      expect(arg.monthlyContribution).toBe("27000.00");
      expect(finance.calculateFireProjection(arg).savingsRatePct).toBe("55.56");
    }
  });

  it('T14 (F07): isRecurring: "false" dizesini yedek/yerel doğrulama reddeder ve veri korunur; çekirdek 200,00 gider verir', async () => {
    const existingState: StoredAppState = {
      ...createDefaultState(),
      deviceId: "11111111-1111-4111-8111-111111111111",
      isDemoData: false,
      holdings: [],
      cashflows: [
        finance.createCashflowEntry({
          id: "cf-korunan-maas",
          flowType: "FIXED_INCOME",
          category: "SALARY",
          amount: "45000.00",
          currency: "TRY",
          flowDate: "2026-12-05",
        }),
      ],
    };
    writeStoredAppState(existingState);
    const preservedRaw = window.localStorage.getItem(STORAGE_KEY);

    const badPayload = {
      ...existingState,
      cashflows: [
        {
          id: "cf-str-false",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          amount: "100.00",
          currency: "TRY",
          flowDate: "2026-12-01",
          isRecurring: "false",
          note: "Aidat",
        },
      ],
    };
    const badSha = await computePayloadChecksum(badPayload);
    const badEnvelope = {
      schemaVersion: 2,
      format: "kendi-rotan/backup/v2",
      exportedAt: "2026-12-18T12:00:00.000Z",
      appVersion: "0.1.0",
      checksumSha256: badSha,
      integritySha256: badSha,
      payload: badPayload,
    };

    // Doğrudan çekirdek çağrısında isRecurring: "false" === true olmadığı için bağsız şablonu bastırmaz → 200,00
    const coercedEntry = finance.createCashflowEntry({
      id: "cf-str-false",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "100.00",
      currency: "TRY",
      flowDate: "2026-12-01",
      isRecurring: "false" as unknown as boolean,
      note: "Aidat",
    });
    const tpl = finance.createRecurringTemplate({
      id: "tpl-aidat",
      title: "Aidat",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "100.00",
      currency: "TRY",
      dayOfMonth: 1,
      startMonth: "2026-12",
      note: "Aidat",
    });
    const mergedDec = finance
      .mergeManualAndRecurringCashflows([coercedEntry], [tpl], ["2026-12"])
      .filter((e) => e.flowDate.startsWith("2026-12"));
    expect(finance.summarizeCashflows(mergedDec, { currency: "TRY" }).totalExpense).toBe("200.00");
    expect(summarizeActiveMonthCashflow([coercedEntry], [tpl], "2026-12").netCashflow).toBe("-200.00");
    expect(coercedEntry.isRecurring).toBe(false);

    // Yedek ve yerel yükleme doğrulaması fail-closed reddeder ve mevcut veriyi korur
    await expect(parseAndValidateBackupEnvelope(JSON.stringify(badEnvelope))).rejects.toThrow(BackupError);
    await expect(createBackupEnvelope(badPayload as unknown as StoredAppState)).rejects.toThrow(BackupError);
    expect(parseStoredAppState(JSON.stringify(badPayload), existingState)).toBeNull();
    expect(() => buildDurableRestoredState(existingState, badPayload as unknown as Partial<StoredAppState>)).toThrow();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(preservedRaw);
  });

  it("T15 (F08): rec: önekli manuel kimlik yedek/yerel yüklemede reddedilir; çekirdekte Mart Özet = Bütçe = 1.000,00", async () => {
    const baseState: StoredAppState = {
      ...createDefaultState(),
      deviceId: "22222222-2222-4222-8222-222222222222",
      isDemoData: false,
      holdings: [],
      cashflows: [],
    };
    const tplX = finance.createRecurringTemplate({
      id: "tpl-x",
      title: "Aidat",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "1000.00",
      currency: "TRY",
      dayOfMonth: 5,
      startMonth: "2026-01",
      note: "Aidat",
    });
    const forgedPayload = {
      ...baseState,
      cashflows: [
        {
          id: "rec:tpl-x:2026-03",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          amount: "1000.00",
          currency: "TRY",
          flowDate: "2026-02-15",
          isRecurring: false,
          note: "Sahte kayıt",
        },
      ],
      recurringTemplates: [tplX],
    };
    const forgedSha = await computePayloadChecksum(forgedPayload);
    const forgedEnvelope = {
      schemaVersion: 2,
      format: "kendi-rotan/backup/v2",
      exportedAt: "2026-12-18T12:00:00.000Z",
      appVersion: "0.1.0",
      checksumSha256: forgedSha,
      integritySha256: forgedSha,
      payload: forgedPayload,
    };

    // Çekirdekte doğrulamadan geçmiş gibi verilen aynı veri ile Mart ayında Özet yolu = Bütçe yolu = 1.000,00
    const bypassedManual: finance.CashflowEntry[] = [
      {
        id: "rec:tpl-x:2026-03",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "1000.00",
        currency: "TRY",
        flowDate: "2026-02-15",
        isRecurring: false,
        note: "Sahte kayıt",
      },
    ];
    const marOverview = summarizeActiveMonthCashflow(bypassedManual, [tplX], "2026-03");
    const marMerged = finance
      .mergeManualAndRecurringCashflows(bypassedManual, [tplX], ["2026-03"])
      .filter((e) => e.flowDate.startsWith("2026-03"));
    const marBudget = finance.summarizeCashflows(marMerged, { currency: "TRY" });
    expect(marOverview.netCashflow).toBe("-1000.00");
    expect(marBudget.totalExpense).toBe("1000.00");
    expect(marBudget.netCashflow).toBe("-1000.00");

    // Yedek ve yerel yükleme doğrulaması fail-closed reddeder
    await expect(parseAndValidateBackupEnvelope(JSON.stringify(forgedEnvelope))).rejects.toThrow(BackupError);
    await expect(createBackupEnvelope(forgedPayload as unknown as StoredAppState)).rejects.toThrow(BackupError);
    expect(parseStoredAppState(JSON.stringify(forgedPayload), baseState)).toBeNull();
    expect(() =>
      buildDurableRestoredState(baseState, forgedPayload as unknown as Partial<StoredAppState>),
    ).toThrow();
  });
});
