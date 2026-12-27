// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { computeBackupStateDiff } from "@/components/backup/backupDiffEngine";
import type { BackupDiffEntry } from "@/components/backup/backupDiffTypes";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { buildDurableRestoredState } from "@/components/dashboard/portfolioStoreStorage";
import { makeRichState } from "./helpers/yedekFarkOrnekVeri";

describe("KR-DRIVE-FARK-01 — Fark Motoru Kabul Testleri (L1, L3, L4)", () => {
  it("L1: buildDurableRestoredState ile hesaplar; yedekte olmayan portföy ve FIRE ayarı 'kalkacak' denmez", () => {
    const device: StoredAppState = {
      ...createDefaultState(),
      portfolios: [
        ...(createDefaultState().portfolios ?? []),
        { id: "pf-ozel", name: "Özel Portföy", portfolioType: "uzun_vade" },
      ],
      fireSettings: { annualExpense: "780000", withdrawalRate: "0.035", expectedRealReturn: "0.06" },
      cashflows: [
        { id: "cf-ortak", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "10.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Ortak" },
        { id: "cf-cihaz", flowType: "VARIABLE_EXPENSE", category: "TRANSPORT", amount: "12.00", currency: "TRY", flowDate: "2026-12-02", isRecurring: false, note: "Yalnız Cihaz" },
        { id: "cf-kira", flowType: "VARIABLE_EXPENSE", category: "HOUSING", amount: "20000.00", currency: "TRY", flowDate: "2026-12-03", isRecurring: false, note: "Kira" },
      ],
    };

    // Yedekte portfolios ve fireSettings alanlari BILEREK yok (D1)
    const incomingBackup: Partial<StoredAppState> = {
      version: 1,
      holdings: [],
      cashflows: [
        { id: "cf-ortak", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "10.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Ortak" },
        { id: "cf-yedek", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "14.00", currency: "TRY", flowDate: "2026-12-04", isRecurring: false, note: "Yalnız Yedek" },
        { id: "cf-kira", flowType: "VARIABLE_EXPENSE", category: "HOUSING", amount: "22000.00", currency: "TRY", flowDate: "2026-12-03", isRecurring: false, note: "Kira" },
      ],
      netWorthSnapshots: [],
    };

    const diff = computeBackupStateDiff(device, incomingBackup);
    expect(diff.added.map((e) => e.amount?.amount)).toEqual(["14.00"]);
    expect(diff.removed.map((e) => e.amount?.amount)).toEqual(["12.00"]);
    expect(diff.changed).toHaveLength(1);
    expect(diff.changed[0]?.previousAmount?.amount).toBe("20000.00");
    expect(diff.changed[0]?.amount?.amount).toBe("22000.00");
    expect(diff.removed.some((e) => e.kind === "portfolio" || e.kind === "setting")).toBe(false);
    expect(diff.changed.some((e) => e.key === "setting:fireSettings")).toBe(false);

    // Onay sonrasi gercek cihaz durumu tam bu listeye uyar
    const restored = buildDurableRestoredState(device, incomingBackup);
    expect(restored.cashflows.map((c) => c.id).sort()).toEqual(["cf-kira", "cf-ortak", "cf-yedek"]);
    expect(restored.cashflows.find((c) => c.id === "cf-kira")?.amount).toBe("22000.00");
    expect(restored.portfolios?.some((p) => p.id === "pf-ozel")).toBe(true);
    expect(restored.fireSettings.annualExpense).toBe("780000");
  });

  it("L3: Madde 2'deki her tür ekleme, silme ve değişiklikte kendi türüyle çıkar; 'Diğer değişiklikler' kullanılmaz", () => {
    const empty = createDefaultState();
    const rich = makeRichState();

    // Beklenen satirlar elle yazildi: [anahtar, tur, ad, tutar]
    const expectedRows = [
      ["besc:bes-1", "bes_contract", "Anadolu Hayat — Ana Sözleşme", "50000.00"],
      ["besp:besp-1", "bes_pending", "Anadolu Hayat (Ana Sözleşme) — Fona geçmesi bekleniyor", "2000.00"],
      ["cashflow:cf-1", "cashflow", "Gıda (Market)", "100.00"],
      ["cat:cat-1", "custom_category", "Evcil Hayvan", undefined],
      ["corp:h-1:ca-1", "corporate_action", "THYAO.IS (Bedelsiz)", undefined],
      ["debt:debt-1", "debt", "Konut Kredisi (Garanti)", "250000.00"],
      ["div:div-1", "dividend", "TUPRS.IS", "250.00"],
      ["holding:h-1", "holding", "THYAO.IS — THYAO.IS Şirketi", "1000.00"],
      ["port:pf-ozel", "portfolio", "Özel Portföy", undefined],
      ["qe:qe-1", "quick_entry", "Nakit Ekleme", "500.00"],
      ["rec:rec-1", "recurring_template", "İnternet", "450.00"],
      ["snap:2026-11", "snapshot", "2026-11 Net Varlık", "400000.00"],
      ["snap:2026-12", "snapshot", "2026-12 Net Varlık", "430000.00"],
      ["td:td-1", "term_deposit", "İş Bankası (%45)", "100000.00"],
      ["trade:h-1:tr-1", "holding_trade", "THYAO.IS Alış", "800.00"],
    ];
    const toRows = (entries: BackupDiffEntry[]) =>
      entries.map((e) => [e.key, e.kind, e.name, e.amount?.amount]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));

    // 1) Ekleme: her tur, adi ve tutariyla
    const addDiff = computeBackupStateDiff(empty, rich);
    expect(toRows(addDiff.added)).toEqual(expectedRows);
    expect(addDiff.removed).toHaveLength(0);
    expect(addDiff.otherChanges).toHaveLength(0);

    // 2) Silme: ayni satirlarin tamami kalkar
    const removeDiff = computeBackupStateDiff(rich, empty);
    expect(toRows(removeDiff.removed)).toEqual(expectedRows);
    expect(removeDiff.added).toHaveLength(0);
    expect(removeDiff.otherChanges).toHaveLength(0);

    // 3) Degisiklik: elle duzenlenen varlik degeri (updatedAt farkli) + borc + anlik goruntu + ayarlar
    const modified: StoredAppState = {
      ...rich,
      holdings: [
        {
          ...rich.holdings[0]!,
          marketValueTry: "1350.00",
          updatedAt: "2026-12-10T10:00:00.000Z",
        },
      ],
      debts: [{ ...rich.debts![0]!, remainingAmount: "210000.00" }],
      termDeposits: [{ ...rich.termDeposits![0]!, principal: "120000.00" }],
      netWorthSnapshots: [
        rich.netWorthSnapshots[0]!,
        { month: "2026-12", netWorth: "485000.00", currency: "TRY", fingerprint: "fp-12-new" },
      ],
      fireSettings: { ...rich.fireSettings, annualExpense: "650000" },
      besSettings: { ...rich.besSettings!, tenureYears: "10" },
      besBasketTemplate: {
        funds: [{ symbol: "AH5", weightPercent: "60" }, { symbol: "AEA", weightPercent: "40" }],
        includeStateContribution: true,
        stateSymbol: "AED",
      },
      includeDebtsInNetWorth: false,
    };
    const changeDiff = computeBackupStateDiff(rich, modified);
    const changedKeys = new Set(changeDiff.changed.map((e) => e.key));
    expect(changedKeys.has("holding:h-1")).toBe(true);
    expect(changedKeys.has("debt:debt-1")).toBe(true);
    expect(changedKeys.has("td:td-1")).toBe(true);
    expect(changedKeys.has("snap:2026-12")).toBe(true);
    expect(changedKeys.has("setting:fireSettings")).toBe(true);
    expect(changedKeys.has("setting:besSettings")).toBe(true);
    expect(changedKeys.has("setting:besBasketTemplate")).toBe(true);
    expect(changedKeys.has("setting:includeDebtsInNetWorth")).toBe(true);
    expect(changeDiff.otherChanges).toHaveLength(0);
  });

  it("L3 (değişiklik): kalan her türde yalnız o kayıt değişir; eski ve yeni değer doğru görünür", () => {
    const rich = makeRichState();
    const holding = rich.holdings[0]!;
    const trade = holding.trades![0]!;
    const action = holding.corporateActions![0]!;
    const template = rich.recurringTemplates![0]!;
    const cases: Array<[string, Partial<StoredAppState>, string, string]> = [
      ["cashflow:cf-1", { cashflows: [{ ...rich.cashflows[0]!, amount: "175.00" }] }, "100.00", "175.00"],
      ["trade:h-1:tr-1", { holdings: [{ ...holding, trades: [{ ...trade, unitPrice: "90.00" }] }] }, "800.00", "900.00"],
      ["corp:h-1:ca-1", { holdings: [{ ...holding, corporateActions: [{ ...action, ratioNumerator: "3" }] }] }, "1/2", "3/2"],
      ["besc:bes-1", { besContracts: [{ ...rich.besContracts![0]!, participantPrincipalTry: "52000.00" }] }, "50000.00", "52000.00"],
      ["besp:besp-1", { besPendingContributions: [{ ...rich.besPendingContributions![0]!, amountTry: "2500.00" }] }, "2000.00", "2500.00"],
      ["rec:rec-1", { recurringTemplates: [{ ...template, revisions: [{ effectiveFromMonth: "2026-01", amount: "500.00" }] }] }, "450.00", "500.00"],
      ["div:div-1", { dividends: [{ ...rich.dividends![0]!, grossAmount: "300.00" }] }, "250.00", "300.00"],
      ["port:pf-ozel", { portfolios: rich.portfolios!.map((p) => (p.id === "pf-ozel" ? { ...p, name: "Yeni Portföy" } : p)) }, "Özel Portföy", "Yeni Portföy"],
      ["cat:cat-1", { customCashflowCategories: [{ ...rich.customCashflowCategories![0]!, name: "Kedi" }] }, "Evcil Hayvan", "Kedi"],
      ["qe:qe-1", { quickEntries: [{ ...rich.quickEntries![0]!, amount: "600.00" }] }, "500.00", "600.00"],
    ];
    for (const [key, patch, before, after] of cases) {
      const diff = computeBackupStateDiff(rich, { ...rich, ...patch });
      // Alis fiyati degisince varligin maliyeti de degisir; o satir da beklenir
      const expectedKeys = key.startsWith("trade:") ? ["holding:h-1", key] : [key];
      expect(diff.changed.map((e) => e.key), key).toEqual(expectedKeys);
      const entry = diff.changed.find((e) => e.key === key)!;
      const field = entry.fieldChanges?.[0];
      expect(entry.previousAmount?.amount ?? (field?.previous.type === "text" && field.previous.text), key).toBe(before);
      expect(entry.amount?.amount ?? (field?.next.type === "text" && field.next.text), key).toBe(after);
      expect([diff.added.length, diff.removed.length, diff.otherChanges.length], key).toEqual([0, 0, 0]);
    }
  });

  it("L4: yalnız otomatik fiyat, kur, görüntü para birimi, silme kaydı ve '100'↔'100.00' farkında görünür fark yok", () => {
    const base = makeRichState();
    const noisy: StoredAppState = {
      ...base,
      displayCurrency: "USD",
      usdTryRate: "44.50",
      deviceId: "11111111-1111-4111-8111-111111111111",
      deletedRecords: { "cashflow:cf-eski": "2026-12-05T10:00:00.000Z" },
      holdings: [
        {
          ...base.holdings[0]!,
          // Otomatik piyasa fiyati: marketValueTry degisir ama updatedAt ayni kalir
          marketValueTry: "1999.99",
          priceSource: "yahoo",
          priceAsOf: "2026-12-20T12:00:00.000Z",
        },
      ],
      cashflows: [
        {
          ...base.cashflows[0]!,
          amount: "100",
          updatedAt: "2026-12-22T09:00:00.000Z",
        },
      ],
    };

    const diff = computeBackupStateDiff(base, noisy);
    expect(diff.hasVisibleChanges).toBe(false);
    expect(diff.added).toHaveLength(0);
    expect(diff.removed).toHaveLength(0);
    expect(diff.changed).toHaveLength(0);
    expect(diff.otherChanges).toHaveLength(0);
    expect(diff.unchangedCount).toBeGreaterThan(0);
  });

  it("K8: sayısal karşılaştırma yalnız izinli alanlarda Decimal kullanır; kimlik ve not kırpılmış metin olarak karşılaştırılır", () => {
    const base = makeRichState();
    const holding = base.holdings[0]!;
    const trade = holding.trades![0]!;
    const besc = base.besContracts![0]!;

    // 1) dis islem no "1" -> "1.0": metin alani, fark var
    const extDiff = computeBackupStateDiff(
      { ...base, holdings: [{ ...holding, trades: [{ ...trade, externalId: "1" }] }] },
      { ...base, holdings: [{ ...holding, trades: [{ ...trade, externalId: "1.0" }] }] },
    );
    expect(extDiff.changed.some((e) => e.key === "trade:h-1:tr-1"), "externalId 1->1.0").toBe(true);

    // 2) not "1" -> "1.0": metin alani, fark var
    const noteDiff = computeBackupStateDiff(
      { ...base, cashflows: [{ ...base.cashflows[0]!, note: "1" }] },
      { ...base, cashflows: [{ ...base.cashflows[0]!, note: "1.0" }] },
    );
    expect(noteDiff.changed.some((e) => e.key === "cashflow:cf-1"), "note 1->1.0").toBe(true);

    // 3) komisyon "01.00" -> "1.00": sayisal alan, fark yok
    const feeDiff = computeBackupStateDiff(
      { ...base, holdings: [{ ...holding, trades: [{ ...trade, feeAmount: "01.00" }] }] },
      { ...base, holdings: [{ ...holding, trades: [{ ...trade, feeAmount: "1.00" }] }] },
    );
    expect(feeDiff.hasVisibleChanges, "feeAmount 01.00->1.00").toBe(false);

    // 4) adet "1" -> "1.0": sayisal alan, fark yok
    const qtyDiff = computeBackupStateDiff(
      { ...base, holdings: [{ ...holding, trades: [{ ...trade, quantity: "1" }] }] },
      { ...base, holdings: [{ ...holding, trades: [{ ...trade, quantity: "1.0" }] }] },
    );
    expect(qtyDiff.hasVisibleChanges, "quantity 1->1.0").toBe(false);

    // 5) ic ice tutar "100" -> "100.00": sayisal alan, fark yok
    const nestedDiff = computeBackupStateDiff(
      { ...base, besContracts: [{ ...besc, recurringPlan: { ...besc.recurringPlan, amountTry: "100" } }] },
      { ...base, besContracts: [{ ...besc, recurringPlan: { ...besc.recurringPlan, amountTry: "100.00" } }] },
    );
    expect(nestedDiff.hasVisibleChanges, "recurringPlan.amountTry 100->100.00").toBe(false);

    // 6) tutar "100" -> "100.01": sayisal alan, fark var
    const amtDiff = computeBackupStateDiff(
      { ...base, cashflows: [{ ...base.cashflows[0]!, amount: "100" }] },
      { ...base, cashflows: [{ ...base.cashflows[0]!, amount: "100.01" }] },
    );
    expect(amtDiff.changed.some((e) => e.key === "cashflow:cf-1"), "amount 100->100.01").toBe(true);
  });
});
