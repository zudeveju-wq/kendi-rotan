// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RestoreDiffList } from "@/components/backup/RestoreDiffList";
import { computeBackupStateDiff } from "@/components/backup/backupDiffEngine";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { makeRichState } from "./helpers/yedekFarkOrnekVeri";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(current: StoredAppState, incoming: Partial<StoredAppState>, isPrivate = false): string {
  const diff = computeBackupStateDiff(current, incoming);
  act(() => {
    root.render(
      createElement(
        PrivacyProvider,
        { key: String(isPrivate), defaultPrivate: isPrivate },
        createElement(RestoreDiffList, { diff, mode: "preview" }),
      ),
    );
  });
  for (const button of host.querySelectorAll<HTMLButtonElement>('[data-testid^="restore-diff-toggle-"]')) {
    act(() => button.click());
  }
  return host.textContent ?? "";
}

describe("KR-DRIVE-FARK-01 EK1/EK2 — alan ayrıntısı, gizlilik ve Türkçe etiketler", () => {
  it("B1: gizlilik açıkken ayar, birim fiyat, adet gizlenir; ham yedekteki yazılmayan yeniAlan gösterilmez (C7)", () => {
    const rich = makeRichState();
    const holding = rich.holdings[0]!;
    const holdingWithoutTrades = { ...holding, trades: undefined, corporateActions: undefined, unitPrice: "12345.00" };
    const base: StoredAppState = { ...rich, holdings: [holdingWithoutTrades] };
    const modified = {
      ...base,
      fireSettings: { ...base.fireSettings, annualExpense: "654321" },
      besSettings: { ...base.besSettings!, annualGrossMinimumWage: "543210" },
      holdings: [{ ...holdingWithoutTrades, unitPrice: "76543.00" }],
      yeniAlan: { tutar: "987654" },
    } as StoredAppState;

    const diff = computeBackupStateDiff(base, modified);
    expect(diff.otherChanges).toHaveLength(0);

    const visible = render(base, modified);
    expect(visible).toContain("654.321");
    expect(visible).toContain("543.210");
    expect(visible).toContain("Alış fiyatı");
    expect(visible).toContain("76.543");
    expect(visible).not.toContain("987654");

    const hidden = render(base, modified, true);
    expect(hidden).toContain("Yıllık gider");
    expect(hidden).toContain("Alış fiyatı");
    expect(hidden).toContain("****");
    for (const secret of ["654", "543", "76.543", "12.345", "987654", "600.000", "600000"]) {
      expect(hidden, secret).not.toContain(secret);
    }
    // Eklenen alım işleminde adet de gizlenir
    expect(render(createDefaultState(), rich)).toContain("10 adet");
    expect(render(createDefaultState(), rich, true)).not.toContain("10 adet");
  });

  it("B2: tutar aynıyken değişen alan adı ve eski → yeni değeri yazar; hiçbir satır kendini tekrarlamaz", () => {
    const rich = makeRichState();
    const holding = rich.holdings[0]!;
    const deposit = rich.termDeposits![0]!;
    const contract = rich.besContracts![0]!;
    const debt = { ...rich.debts![0]!, monthlyPayment: "5000.00", totalInstallments: 60, remainingInstallments: 50 };
    const base: StoredAppState = { ...rich, debts: [debt] };
    const withPlan = (plan: Partial<typeof contract.recurringPlan>) => ({
      besContracts: [{ ...contract, recurringPlan: { ...contract.recurringPlan, ...plan } }],
    });
    const cases: Array<[string, Partial<StoredAppState>, string[]]> = [
      ["varlık maliyeti", { holdings: [{ ...holding, trades: undefined, corporateActions: undefined, costTry: "900.00" }] }, ["Maliyet: "]],
      ["portföy türü", { portfolios: rich.portfolios!.map((p) => (p.id === "pf-ozel" ? { ...p, portfolioType: "kripto" as const } : p)) }, ["Portföy türü: Uzun Vade → Kripto"]],
      ["şablon günü", { recurringTemplates: [{ ...rich.recurringTemplates![0]!, dayOfMonth: 12 }] }, ["Ayın günü: 10 → 12"]],
      ["borç taksiti", { debts: [{ ...debt, remainingInstallments: 49 }] }, ["Kalan taksit: 50 → 49"]],
      ["mevduat oranı", { termDeposits: [{ ...deposit, annualGrossRate: "40.00" }] }, ["Faiz oranı: %45 → %40"]],
      ["BES günü", withPlan({ dayOfMonth: 7 }), ["Ödeme günü: 5 → 7"]],
      ["BES iki alan", withPlan({ dayOfMonth: 7, paused: true }), ["Ödeme günü: 5 → 7", "ve 1 alan daha"]],
      ["gider kategorisi", { cashflows: [{ ...rich.cashflows[0]!, category: "TRANSPORT" }] }, ["Kategori: Gıda → Ulaşım"]],
      ["temettü tarihi", { dividends: [{ ...rich.dividends![0]!, payDate: "2026-11-20" }] }, ["Ödeme tarihi: 2026-11-15 → 2026-11-20"]],
      ["BES ödeme durumu", { besPendingContributions: [{ ...rich.besPendingContributions![0]!, status: "SETTLED" as const }] }, ["Durum: Fona geçmesi bekleniyor → Fona geçti"]],
      ["hızlı giriş tarihi", { quickEntries: [{ ...rich.quickEntries![0]!, tradeDate: "2026-12-04" }] }, ["Tarih: 2026-12-02 → 2026-12-04"]],
    ];
    for (const [name, patch, expected] of cases) {
      const shown = render(base, { ...base, ...patch });
      for (const part of expected) expect(shown, name).toContain(part);
      for (const row of host.querySelectorAll('[data-testid="restore-diff-group-changed"] li')) {
        const [before, after] = (row.lastElementChild?.textContent ?? "").replace(/^[^:]+: /, "").split(" → ");
        expect(before, name).not.toBe(after);
      }
    }
  });

  it("B3: ekranda program kodu yok, Türkçe karşılığı var", () => {
    const shown = render(createDefaultState(), makeRichState());
    for (const code of ["PENDING", "bonus", "uzun_vade"]) expect(shown).not.toContain(code);
    for (const label of ["Fona geçmesi bekleniyor", "Bedelsiz", "Uzun Vade"]) expect(shown).toContain(label);
  });
});
