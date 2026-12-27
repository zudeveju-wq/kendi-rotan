// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RestoreDiffList } from "@/components/backup/RestoreDiffList";
import { computeBackupStateDiff } from "@/components/backup/backupDiffEngine";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { makeRichState } from "./helpers/yedekFarkOrnekVeri";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function renderChangedText(current: StoredAppState, incoming: StoredAppState): string {
  const diff = computeBackupStateDiff(current, incoming);
  act(() => {
    root.render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(RestoreDiffList, { diff, mode: "preview" }),
      ),
    );
  });
  for (const btn of host.querySelectorAll<HTMLButtonElement>('[data-testid^="restore-diff-toggle-"]')) {
    act(() => btn.click());
  }
  return host.querySelector('[data-testid="restore-diff-group-changed"]')?.textContent ?? "";
}

function makeTableBase(): StoredAppState {
  const rich = makeRichState();
  const h1 = rich.holdings[0]!;
  return {
    ...rich,
    holdings: [
      {
        ...h1,
        subType: undefined,
        corporateActions: [
          {
            ...h1.corporateActions![0]!,
            kind: "rights",
            ratePct: "50",
            subscriptionPrice: "10.00",
            commission: "5.00",
            usdTryRate: "36.00",
            note: "Not-1",
          },
        ],
      },
      {
        id: "h-2",
        symbol: "ALTIN",
        name: "Gram Altın",
        assetClass: "TL_CASH",
        subType: "KASA",
        currency: "TRY",
        quantity: "5",
        marketValueTry: "500.00",
        costTry: "400.00",
        tradeDate: "2026-12-01",
        unitPrice: "80.00",
        fxAtTradeDate: "36.00",
        costUsdHistorical: "11.11",
        portfolioId: "pf-ozel",
        updatedAt: "2026-12-01T10:00:00.000Z",
      },
    ],
    recurringTemplates: [
      {
        ...rich.recurringTemplates![0]!,
        revisions: [
          { effectiveFromMonth: "2026-01", amount: "400.00" },
          { effectiveFromMonth: "2026-03", amount: "450.00" },
          { effectiveFromMonth: "2026-06", amount: "500.00" },
        ],
      },
    ],
    besContracts: [
      {
        ...rich.besContracts![0]!,
        stateSymbol: "AED",
        recurringPlan: {
          ...rich.besContracts![0]!.recurringPlan,
          processedMonths: ["2026-01", "2026-03"],
        },
      },
    ],
    debts: [
      {
        ...rich.debts![0]!,
        categoryId: "HOUSING",
        monthlyPayment: "5000.00",
        totalInstallments: 60,
        remainingInstallments: 50,
        dueDay: 15,
        firstDueDate: "2026-01-15",
        processedMonths: ["2026-01", "2026-03"],
        note: "Borc-not",
      },
      {
        ...rich.debts![0]!,
        id: "debt-paid",
        title: "Kapanan Kredi",
        status: "paid",
        remainingAmount: "0.00",
        closedReason: "paid_off",
        paidAt: "2026-12-01T10:00:00.000Z",
      },
    ],
    termDeposits: [
      {
        ...rich.termDeposits![0]!,
        note: "Mevduat-not",
      },
      {
        ...rich.termDeposits![0]!,
        id: "td-closed",
        bankName: "Kapanan Mevduat",
        status: "closed",
        closedAt: "2026-12-03",
      },
    ],
    besPendingContributions: [
      {
        ...rich.besPendingContributions![0]!,
        monthKey: "2026-12",
        settledDate: "2026-12-09",
        note: "Bes-not",
      },
    ],
    dividends: [{ ...rich.dividends![0]!, notes: "Temettu-not" }],
  };
}

describe("KR-DRIVE-FARK-01 EK2 — L3 Tablo Testi (C5 + C6)", () => {
  it("L3: her kayıt türünün her anlamlı alanı değişince satır çıkar ve 'Ayrıntısı değişti' yazmaz", () => {
    const base = makeTableBase();
    const h1 = base.holdings[0]!;
    const h2 = base.holdings[1]!;
    const tr = h1.trades![0]!;
    const ca = h1.corporateActions![0]!;
    const cf = base.cashflows[0]!;
    const debt = base.debts![0]!;
    const debtPaid = base.debts![1]!;
    const td = base.termDeposits![0]!;
    const tdClosed = base.termDeposits![1]!;
    const besc = base.besContracts![0]!;
    const besp = base.besPendingContributions![0]!;
    const rec = base.recurringTemplates![0]!;
    const div = base.dividends![0]!;
    const port = base.portfolios!.find((p) => p.id === "pf-ozel")!;
    const cat = base.customCashflowCategories![0]!;
    const qe = base.quickEntries![0]!;
    const snap = base.netWorthSnapshots[0]!;

    const cases: Array<[string, string, Partial<StoredAppState>, string?]> = [
      // Cashflow
      ["cf.flowType", "cashflow:cf-1", { cashflows: [{ ...cf, flowType: "FIXED_EXPENSE" }] }],
      ["cf.category", "cashflow:cf-1", { cashflows: [{ ...cf, category: "TRANSPORT" }] }],
      ["cf.amount", "cashflow:cf-1", { cashflows: [{ ...cf, amount: "120.00" }] }],
      ["cf.currency", "cashflow:cf-1", { cashflows: [{ ...cf, currency: "USD" }] }],
      ["cf.flowDate", "cashflow:cf-1", { cashflows: [{ ...cf, flowDate: "2026-12-05" }] }],
      ["cf.isRecurring", "cashflow:cf-1", { cashflows: [{ ...cf, isRecurring: true }] }],
      ["cf.note", "cashflow:cf-1", { cashflows: [{ ...cf, note: "Yeni not" }] }],
      // Holding (C6: subType dahil)
      ["h2.symbol", "holding:h-2", { holdings: [h1, { ...h2, symbol: "GUMUS" }] }],
      ["h2.name", "holding:h-2", { holdings: [h1, { ...h2, name: "Gümüş" }] }],
      ["h2.subType", "holding:h-2", { holdings: [h1, { ...h2, subType: "VADELI_MEVDUAT" }] }, "Alt tür"],
      ["h2.currency", "holding:h-2", { holdings: [h1, { ...h2, currency: "USD" }] }],
      ["h2.quantity", "holding:h-2", { holdings: [h1, { ...h2, quantity: "7" }] }],
      ["h2.costTry", "holding:h-2", { holdings: [h1, { ...h2, costTry: "420.00" }] }],
      ["h2.unitPrice", "holding:h-2", { holdings: [h1, { ...h2, unitPrice: "85.00" }] }],
      ["h2.tradeDate", "holding:h-2", { holdings: [h1, { ...h2, tradeDate: "2026-12-04" }] }],
      ["h2.fxAtTradeDate", "holding:h-2", { holdings: [h1, { ...h2, fxAtTradeDate: "38.00" }] }],
      ["h2.portfolioId", "holding:h-2", { holdings: [h1, { ...h2, portfolioId: "default" }] }],
      ["h2.marketValueTry+updatedAt", "holding:h-2", { holdings: [h1, { ...h2, marketValueTry: "555.00", updatedAt: "2026-12-09T10:00:00.000Z" }] }],
      // Holding trade
      ["tr.tradeDate", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, tradeDate: "2026-12-02" }] }, h2] }],
      ["tr.quantity", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, quantity: "12" }] }, h2] }],
      ["tr.unitPrice", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, unitPrice: "85.00" }] }, h2] }],
      ["tr.feeAmount", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, feeAmount: "15.00" }] }, h2] }],
      ["tr.currency", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, currency: "USD" }] }, h2] }],
      ["tr.fxAtTradeDate", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, fxAtTradeDate: "39.00" }] }, h2] }],
      ["tr.note", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, note: "İşlem notu" }] }, h2] }],
      ["tr.importFingerprint", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, importFingerprint: "fp-csv-1" }] }, h2] }, "Mükerrer kayıt koruması"],
      ["tr.externalId", "trade:h-1:tr-1", { holdings: [{ ...h1, trades: [{ ...tr, externalId: "EMIR-7" }] }, h2] }, "EMIR-7"],
      // Corporate action (C5 alanlari dahil)
      ["ca.kind", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, kind: "split" }] }, h2] }],
      ["ca.effectiveDate", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, effectiveDate: "2026-12-04" }] }, h2] }],
      ["ca.ratioNumerator", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, ratioNumerator: "2" }] }, h2] }],
      ["ca.ratePct", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, ratePct: "75" }] }, h2] }],
      ["ca.subscriptionPrice", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, subscriptionPrice: "12.50" }] }, h2] }, "Rüçhan fiyatı"],
      ["ca.commission", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, commission: "9.00" }] }, h2] }, "Komisyon"],
      ["ca.usdTryRate", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, usdTryRate: "37.50" }] }, h2] }],
      ["ca.preQuantity", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, preQuantity: "11" }] }, h2] }, "İşlem öncesi adet"],
      ["ca.postQuantity", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, postQuantity: "16" }] }, h2] }, "İşlem sonrası adet"],
      ["ca.note", "corp:h-1:ca-1", { holdings: [{ ...h1, corporateActions: [{ ...ca, note: "Not-2" }] }, h2] }],
      // Debt (C5 + C6: categoryId, closedReason, paidAt, processedMonths icerigi)
      ["debt.title", "debt:debt-1", { debts: [{ ...debt, title: "Taşıt Kredisi" }, debtPaid] }],
      ["debt.institution", "debt:debt-1", { debts: [{ ...debt, institution: "Akbank" }, debtPaid] }],
      ["debt.kind", "debt:debt-1", { debts: [{ ...debt, kind: "credit_card" }, debtPaid] }],
      ["debt.currency", "debt:debt-1", { debts: [{ ...debt, currency: "USD" }, debtPaid] }],
      ["debt.categoryId", "debt:debt-1", { debts: [{ ...debt, categoryId: "TRANSPORT" }, debtPaid] }, "Kategori"],
      ["debt.remainingAmount", "debt:debt-1", { debts: [{ ...debt, remainingAmount: "240000.00" }, debtPaid] }],
      ["debt.monthlyPayment", "debt:debt-1", { debts: [{ ...debt, monthlyPayment: "6000.00" }, debtPaid] }],
      ["debt.totalInstallments", "debt:debt-1", { debts: [{ ...debt, totalInstallments: 72 }, debtPaid] }],
      ["debt.remainingInstallments", "debt:debt-1", { debts: [{ ...debt, remainingInstallments: 40 }, debtPaid] }],
      ["debt.dueDay", "debt:debt-1", { debts: [{ ...debt, dueDay: 20 }, debtPaid] }],
      ["debt.firstDueDate", "debt:debt-1", { debts: [{ ...debt, firstDueDate: "2026-02-15" }, debtPaid] }],
      ["debt.includeInNetWorth", "debt:debt-1", { debts: [{ ...debt, includeInNetWorth: false }, debtPaid] }],
      ["debt.autoPayEnabled", "debt:debt-1", { debts: [{ ...debt, autoPayEnabled: true }, debtPaid] }],
      ["debt.autoPostToCashflow", "debt:debt-1", { debts: [{ ...debt, autoPostToCashflow: true }, debtPaid] }],
      ["debt.processedMonths", "debt:debt-1", { debts: [{ ...debt, processedMonths: ["2026-02", "2026-03"] }, debtPaid] }, "2 ay → 2 ay (eklenen: Şubat 2026; çıkan: Ocak 2026)"],
      ["debt.status", "debt:debt-1", { debts: [{ ...debt, status: "paid" }, debtPaid] }],
      ["debt.closedReason", "debt:debt-paid", { debts: [debt, { ...debtPaid, closedReason: "early_closed" }] }, "Kapanma nedeni"],
      ["debt.paidAt", "debt:debt-paid", { debts: [debt, { ...debtPaid, paidAt: "2026-12-15T10:00:00.000Z" }] }, "Ödenme tarihi: 01.12.2026 "],
      ["debt.paidAt aynı gün", "debt:debt-paid", { debts: [debt, { ...debtPaid, paidAt: "2026-12-01T10:25:00.000Z" }] }, ":25"],
      ["debt.note", "debt:debt-1", { debts: [{ ...debt, note: "Yeni borç notu" }, debtPaid] }],
      // Term deposit (C5: closedAt)
      ["td.bankName", "td:td-1", { termDeposits: [{ ...td, bankName: "Yapı Kredi" }, tdClosed] }],
      ["td.currency", "td:td-1", { termDeposits: [{ ...td, currency: "USD" }, tdClosed] }],
      ["td.principal", "td:td-1", { termDeposits: [{ ...td, principal: "110000.00" }, tdClosed] }],
      ["td.annualGrossRate", "td:td-1", { termDeposits: [{ ...td, annualGrossRate: "42.00" }, tdClosed] }],
      ["td.withholdingTaxRate", "td:td-1", { termDeposits: [{ ...td, withholdingTaxRate: "10.00" }, tdClosed] }],
      ["td.startDate", "td:td-1", { termDeposits: [{ ...td, startDate: "2026-11-02" }, tdClosed] }],
      ["td.maturityDate", "td:td-1", { termDeposits: [{ ...td, maturityDate: "2026-12-10" }, tdClosed] }],
      ["td.status", "td:td-1", { termDeposits: [{ ...td, status: "closed" }, tdClosed] }],
      ["td.closedAt", "td:td-closed", { termDeposits: [td, { ...tdClosed, closedAt: "2026-12-08" }] }, "Kapanış tarihi: 03.12.2026 → 08.12.2026"],
      ["td.note", "td:td-1", { termDeposits: [{ ...td, note: "Yeni mevduat notu" }, tdClosed] }],
      // BES contract (C6: processedMonths icerigi)
      ["besc.provider", "besc:bes-1", { besContracts: [{ ...besc, provider: "Allianz" }] }],
      ["besc.label", "besc:bes-1", { besContracts: [{ ...besc, label: "İkinci Sözleşme" }] }],
      ["besc.startDate", "besc:bes-1", { besContracts: [{ ...besc, startDate: "2023-01-01" }] }],
      ["besc.funds", "besc:bes-1", { besContracts: [{ ...besc, funds: [{ symbol: "AEA", weightPercent: "100" }] }] }],
      ["besc.stateSymbol", "besc:bes-1", { besContracts: [{ ...besc, stateSymbol: "AEA" }] }],
      ["besc.processedMonths", "besc:bes-1", { besContracts: [{ ...besc, recurringPlan: { ...besc.recurringPlan, processedMonths: ["2026-02", "2026-03"] } }] }, "2 ay → 2 ay (eklenen: Şubat 2026; çıkan: Ocak 2026)"],
      // BES pending
      ["besp.amountTry", "besp:besp-1", { besPendingContributions: [{ ...besp, amountTry: "2500.00" }] }],
      ["besp.status", "besp:besp-1", { besPendingContributions: [{ ...besp, status: "SETTLED" }] }],
      ["besp.settledDate", "besp:besp-1", { besPendingContributions: [{ ...besp, settledDate: "2026-12-12" }] }],
      ["besp.note", "besp:besp-1", { besPendingContributions: [{ ...besp, note: "Yeni not" }] }],
      // Recurring template (C6: ara tutar degisince ay yazar)
      ["rec.midRevision", "rec:rec-1", {
        recurringTemplates: [{
          ...rec,
          revisions: [
            { effectiveFromMonth: "2026-01", amount: "400.00" },
            { effectiveFromMonth: "2026-03", amount: "475.00" },
            { effectiveFromMonth: "2026-06", amount: "500.00" },
          ],
        }],
      }, "Tutar (2026-03)"],
      ["rec.lastRevision", "rec:rec-1", {
        recurringTemplates: [{ ...rec, revisions: [...rec.revisions.slice(0, -1), { effectiveFromMonth: "2026-06", amount: "550.00" }] }],
      }, "Tutar (2026-06)"],
      ["rec.firstOccurrence", "rec:rec-1", { recurringTemplates: [{ ...rec, firstOccurrenceCashflowId: "cf-a" }] }, "İlk ay kaydıyla bağlantı: Yok → Var"],
      ["rec.currency", "rec:rec-1", { recurringTemplates: [{ ...rec, currency: "USD" }] }],
      ["rec.dayOfMonth", "rec:rec-1", { recurringTemplates: [{ ...rec, dayOfMonth: 18 }] }],
      ["rec.active", "rec:rec-1", { recurringTemplates: [{ ...rec, active: false }] }],
      ["rec.note", "rec:rec-1", { recurringTemplates: [{ ...rec, note: "Sablon not" }] }],
      // Dividend
      ["div.grossAmount", "div:div-1", { dividends: [{ ...div, grossAmount: "300.00" }] }],
      ["div.withholdingTax", "div:div-1", { dividends: [{ ...div, withholdingTax: "30.00" }] }],
      ["div.currency", "div:div-1", { dividends: [{ ...div, currency: "USD" }] }],
      ["div.notes", "div:div-1", { dividends: [{ ...div, notes: "Yeni temettü" }] }],
      // Portfolio & Category
      ["port.name", "port:pf-ozel", { portfolios: base.portfolios!.map((p) => (p.id === port.id ? { ...p, name: "Portföy 2" } : p)) }],
      ["port.type", "port:pf-ozel", { portfolios: base.portfolios!.map((p) => (p.id === port.id ? { ...p, portfolioType: "temettu" } : p)) }],
      ["cat.name", "cat:cat-1", { customCashflowCategories: [{ ...cat, name: "Yeni Kat" }] }],
      ["cat.color", "cat:cat-1", { customCashflowCategories: [{ ...cat, color: "oklch(0.58 0.14 198)" }] }],
      // Quick entry (C6: holdingId -> varlik adi)
      ["qe.holdingId", "qe:qe-1", { quickEntries: [{ ...qe, holdingId: "h-2" }] }, "Varlık"],
      ["qe.amount", "qe:qe-1", { quickEntries: [{ ...qe, amount: "650.00" }] }],
      ["qe.fxAtTradeDate", "qe:qe-1", { quickEntries: [{ ...qe, fxAtTradeDate: "40.00" }] }, "Dolar kuru"],
      ["qe.tradeDate", "qe:qe-1", { quickEntries: [{ ...qe, tradeDate: "2026-12-08" }] }],
      // Snapshot & Settings (C6: BES sepeti devlet katkisi fonu)
      ["snap.netWorth", "snap:2026-11", { netWorthSnapshots: [{ ...snap, netWorth: "410000.00" }, base.netWorthSnapshots[1]!] }],
      ["fire.annualExpense", "setting:fireSettings", { fireSettings: { ...base.fireSettings, annualExpense: "700000" } }],
      ["bes.tenureYears", "setting:besSettings", { besSettings: { ...base.besSettings!, tenureYears: "10" } }],
      ["besBasket.stateSymbol", "setting:besBasketTemplate", {
        besBasketTemplate: { ...base.besBasketTemplate!, stateSymbol: "AEA" },
      }, "Devlet katkısı fonu"],
    ];

    for (const [label, expectedKey, patch, expectedText] of cases) {
      const next: StoredAppState = { ...base, ...patch };
      const diff = computeBackupStateDiff(base, next);
      expect(diff.changed.some((e) => e.key === expectedKey), label).toBe(true);
      const rendered = renderChangedText(base, next);
      expect(rendered, label).not.toContain("Ayrıntısı değişti");
      if (expectedText) {
        expect(rendered, label).toContain(expectedText);
      }
    }
  });

  it("baştaki sıfır sayı sayılmaz: 01 ve 1 kimlikleri ile 001 ve 1 notları farklıdır; aynı adlı varlıklar portföyle ayrışır", () => {
    const base = makeTableBase();
    const twin = base.holdings[1]!;
    const quick = base.quickEntries![0]!;
    const state: StoredAppState = {
      ...base,
      holdings: [base.holdings[0]!, { ...twin, id: "01" }, { ...twin, id: "1", portfolioId: base.portfolios![0]!.id }],
      quickEntries: [{ ...quick, holdingId: "01" }],
      cashflows: [{ ...base.cashflows[0]!, note: "001" }],
    };
    const shown = renderChangedText(state, {
      ...state,
      quickEntries: [{ ...quick, holdingId: "1" }],
      cashflows: [{ ...base.cashflows[0]!, note: "1" }],
    });
    expect(shown).toContain(`Gram Altın · Özel Portföy → ALTIN — Gram Altın · ${base.portfolios![0]!.name}`);
    expect(shown).toContain("Not: 001 → 1");
  });

  it("uzun ay geçmişinde yalnız eklenen ve çıkan aylar yazar; çok ay varsa ilk üçü ve kalan sayısı", () => {
    const base = makeTableBase();
    const contract = base.besContracts![0]!;
    const history = Array.from({ length: 36 }, (_, i) => `${2023 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);
    const withMonths = (processedMonths: string[]): StoredAppState => ({
      ...base,
      besContracts: [{ ...contract, recurringPlan: { ...contract.recurringPlan, processedMonths } }],
    });
    const oneMore = renderChangedText(withMonths(history), withMonths([...history, "2026-01"]));
    expect(oneMore).toContain("İşlenen aylar: 36 ay → 37 ay (eklenen: Ocak 2026)");
    expect(oneMore).not.toContain("2023");
    const cleared = renderChangedText(withMonths(history), withMonths([]));
    expect(cleared).toContain("36 ay → 0 ay (çıkan: Ocak 2023, Şubat 2023, Mart 2023 ve 33 ay daha)");
  });

  it("C5: teknik kimlikler (idempotencyKey, monthKey) fark çıkarır; deletedAt taşıyan kayıt Listeden kalkacak'ta çıkar", () => {
    const base = makeTableBase();
    const besp = base.besPendingContributions![0]!;

    const diffIdem = computeBackupStateDiff(base, {
      ...base,
      besPendingContributions: [{ ...besp, idempotencyKey: "k-2" }],
    });
    expect(diffIdem.changed.map((e) => e.key)).toEqual(["besp:besp-1"]);

    const diffMonth = computeBackupStateDiff(base, {
      ...base,
      besPendingContributions: [{ ...besp, monthKey: "2026-11" }],
    });
    expect(diffMonth.changed.map((e) => e.key)).toEqual(["besp:besp-1"]);

    // deletedAt tasiyan kayit yok sayilir -> cihazda gorunuyorsa Listeden kalkacak'ta cikar
    const diffDeleted = computeBackupStateDiff(base, {
      ...base,
      debts: [{ ...base.debts![0]!, deletedAt: "2026-12-20T10:00:00.000Z" }, base.debts![1]!],
      termDeposits: [{ ...base.termDeposits![0]!, deletedAt: "2026-12-20T10:00:00.000Z" }, base.termDeposits![1]!],
    });
    expect(diffDeleted.removed.map((e) => e.key).sort()).toEqual(["debt:debt-1", "td:td-1"]);
    expect(diffDeleted.changed).toHaveLength(0);
  });
});
