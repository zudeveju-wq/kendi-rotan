// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { createDefaultState, STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { hydrateStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import {
  createCashflowEntry,
  formatMoney,
  mergeManualAndRecurringCashflows,
  summarizeCashflows,
} from "@/core/finance";
import { createBackupEnvelope, parseAndValidateBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup, decryptEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function readBudgetMetric(labelText: string): string {
  const header = document.body.querySelector('[data-testid="monthly-budget-header"]');
  if (!header) return "";
  const cards = Array.from(header.querySelectorAll("div.rounded-md"));
  for (const card of cards) {
    const label = card.querySelector("p")?.textContent?.trim() ?? "";
    if (label.toLocaleLowerCase("tr-TR") === labelText.toLocaleLowerCase("tr-TR")) {
      return card.querySelectorAll("p")[1]?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    }
  }
  return "";
}

function stubMarketPricesFetch(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        usdTryRate: "36.00",
        eurTryRate: "39.00",
        updatedAt: "2026-12-14T10:00:00.000Z",
        prices: {},
      }),
    }),
  );
}

describe("KR-KASA-TUTAR-01-R3-EK · Bağlı ilk kaydın tarih sınırı ve kalıcılık", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00.000Z"));
    window.localStorage.clear();
    stubMarketPricesFetch();
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function mountHarness(
    onUpdate: (ctx: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    }) => void,
    showToast = vi.fn(),
  ): Promise<Root> {
    function Harness() {
      const store = usePortfolioStore();
      const feedback = useDashboardFeedbackActions(store, showToast);
      useEffect(() => {
        onUpdate({ store, feedback });
      });
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => {
      root.render(React.createElement(Harness));
    });
    await act(async () => {
      await Promise.resolve();
    });
    return root;
  }

  function makeLinkedDecExpense() {
    return {
      cf: {
        flowType: "VARIABLE_EXPENSE" as const,
        category: "FOOD",
        amount: "123,45",
        currency: "TRY" as const,
        flowDate: "2026-12-14",
        isRecurring: true,
        note: "Aylık Abonelik",
      },
      tpl: {
        title: "Aylık Abonelik",
        flowType: "VARIABLE_EXPENSE" as const,
        category: "FOOD",
        amount: "123,45",
        currency: "TRY" as const,
        dayOfMonth: 14,
        startMonth: "2026-12",
        note: "Aylık Abonelik",
      },
    };
  }

  function summarizeMonth(
    store: ReturnType<typeof usePortfolioStore>,
    month: string,
  ): { expense: string; net: string; count: number } {
    const manual = store.state.cashflows.map((c) => createCashflowEntry(c));
    const merged = mergeManualAndRecurringCashflows(manual, store.state.recurringTemplates ?? [], [month]);
    const entries = merged.filter((item) => item.flowDate.startsWith(month));
    const sum = summarizeCashflows(entries, { currency: "TRY" });
    return { expense: sum.totalExpense, net: sum.netCashflow, count: entries.length };
  }

  it("bağlı ilk kaydı başka aya (2027-01-14 ve 2026-11-14) taşımayı reddeder; depolama, kontrol kaydı, F5 ve yedekler sağlam kalır", async () => {
    const showToast = vi.fn();
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    const root1 = await mountHarness((next) => {
      ctx = next;
    }, showToast);

    const { cf, tpl } = makeLinkedDecExpense();
    await act(async () => {
      ctx.feedback.addCashflowWithRecurringTemplate(cf, tpl);
    });
    await act(async () => {
      ctx.feedback.confirmCleanStart();
    });
    await act(async () => {
      ctx.feedback.addCashflow({
        flowType: "VARIABLE_EXPENSE",
        category: "TRANSPORT",
        amount: "50,00",
        currency: "TRY",
        flowDate: "2026-12-10",
        isRecurring: false,
        note: "Bağımsız Kontrol",
      });
    });

    const firstId = ctx.store.state.cashflows.find((c) => c.note === "Aylık Abonelik")!.id;
    const controlId = ctx.store.state.cashflows.find((c) => c.note === "Bağımsız Kontrol")!.id;
    const tplId = ctx.store.state.recurringTemplates![0]!.id;
    const rawBefore = window.localStorage.getItem(STORAGE_KEY);
    expect(rawBefore).not.toBeNull();
    showToast.mockClear();

    // Sonraki ay (14 Ocak 2027) ve önceki ay (14 Kasım 2026) reddedilir
    for (const invalidDate of ["2027-01-14", "2026-11-14"]) {
      expect(() => ctx.feedback.updateCashflow(firstId, { flowDate: invalidDate, amount: "234,56" })).toThrow(
        /Aralık 2026/,
      );
      expect(showToast).not.toHaveBeenCalled();
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawBefore);
      expect(ctx.store.state.cashflows.find((c) => c.id === firstId)?.flowDate).toBe("2026-12-14");
      expect(ctx.store.state.cashflows.find((c) => c.id === firstId)?.amount).toBe("123.45");
      expect(ctx.store.state.cashflows.find((c) => c.id === controlId)?.amount).toBe("50.00");
    }

    // F5 / yeniden yükleme karantinaya düşmeden iki kaydı ve bağı korur
    const hydrated = hydrateStoredAppState(createDefaultState());
    expect(hydrated.corrupt).toBe(false);
    expect(hydrated.state?.cashflows.map((c) => c.id)).toEqual([firstId, controlId]);
    expect(hydrated.state?.recurringTemplates?.[0]?.id).toBe(tplId);
    expect(hydrated.state?.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);

    await act(async () => {
      root1.unmount();
    });
    await mountHarness((next) => {
      ctx = next;
    });
    expect(ctx.store.state.cashflows.find((c) => c.id === firstId)?.flowDate).toBe("2026-12-14");
    expect(ctx.store.state.cashflows.find((c) => c.id === controlId)?.amount).toBe("50.00");
    expect(ctx.store.state.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);

    // Şifresiz ve şifreli dosya yedeği gidiş-dönüşü kimlik ve bağı korur
    const plainEnv = await createBackupEnvelope(ctx.store.state);
    const parsedPlain = await parseAndValidateBackupEnvelope(JSON.stringify(plainEnv));
    expect(parsedPlain.payload.cashflows.map((c) => c.id)).toEqual([firstId, controlId]);
    expect(parsedPlain.payload.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);

    const encPkg = await createEncryptedDriveBackup(ctx.store.state, "SentetikParola123!");
    const decrypted = await decryptEncryptedDriveBackup(JSON.stringify(encPkg), "SentetikParola123!");
    expect(decrypted.payload.cashflows.map((c) => c.id)).toEqual([firstId, controlId]);
    expect(decrypted.payload.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);
  });

  it("aynı ay içinde 20 Aralık 234,56 kabul edilir, dayOfMonth 14 kalır, Ocak tek 123,45 sürer; pasif şablon ve bağsız kayıt kuralları çalışır", async () => {
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    await mountHarness((next) => {
      ctx = next;
    });

    const { cf, tpl } = makeLinkedDecExpense();
    await act(async () => {
      ctx.feedback.addCashflowWithRecurringTemplate(cf, tpl);
    });
    await act(async () => {
      ctx.feedback.confirmCleanStart();
    });
    await act(async () => {
      ctx.feedback.addCashflow({
        flowType: "VARIABLE_EXPENSE",
        category: "TRANSPORT",
        amount: "50,00",
        currency: "TRY",
        flowDate: "2026-12-10",
        isRecurring: false,
        note: "Bağımsız Kontrol",
      });
    });

    const firstId = ctx.store.state.cashflows.find((c) => c.note === "Aylık Abonelik")!.id;
    const controlId = ctx.store.state.cashflows.find((c) => c.note === "Bağımsız Kontrol")!.id;
    const tplId = ctx.store.state.recurringTemplates![0]!.id;

    // 20 Aralık 234,56 kabul edilir; şablon tekrar günü (14) değişmez
    await act(async () => {
      ctx.feedback.updateCashflow(firstId, { flowDate: "2026-12-20", amount: "234,56" });
    });
    expect(ctx.store.state.cashflows.find((c) => c.id === firstId)?.flowDate).toBe("2026-12-20");
    expect(ctx.store.state.cashflows.find((c) => c.id === firstId)?.amount).toBe("234.56");
    expect(ctx.store.state.recurringTemplates?.[0]?.dayOfMonth).toBe(14);
    expect(ctx.store.state.recurringTemplates?.[0]?.startMonth).toBe("2026-12");
    expect(summarizeMonth(ctx.store, "2026-12")).toEqual({ expense: "284.56", net: "-284.56", count: 2 });
    expect(summarizeMonth(ctx.store, "2027-01")).toEqual({ expense: "123.45", net: "-123.45", count: 1 });

    // Silme, geri alma ve bağımsız aynı tutarlı işlem korunur
    await act(async () => {
      ctx.feedback.removeCashflow(firstId);
    });
    expect(summarizeMonth(ctx.store, "2026-12")).toEqual({ expense: "50.00", net: "-50.00", count: 1 });
    await act(async () => {
      ctx.store.undoLastDelete();
    });
    expect(ctx.store.state.cashflows.some((c) => c.id === firstId)).toBe(true);
    await act(async () => {
      ctx.feedback.addCashflow({
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "234,56",
        currency: "TRY",
        flowDate: "2026-12-20",
        isRecurring: false,
        note: "Bağımsız Aynı Tutar",
      });
    });
    expect(summarizeMonth(ctx.store, "2026-12")).toEqual({ expense: "519.12", net: "-519.12", count: 3 });

    // Şablon pasif olsa bile bağlı ilk kaydın başka aya taşınması reddedilir
    await act(async () => {
      ctx.store.toggleRecurringTemplate(tplId);
    });
    expect(ctx.store.state.recurringTemplates?.[0]?.active).toBe(false);
    expect(() => ctx.feedback.updateCashflow(firstId, { flowDate: "2027-01-14" })).toThrow(/Aralık 2026/);

    // Bağsız kontrol kaydının ay değişimi serbest kalır
    await act(async () => {
      ctx.feedback.updateCashflow(controlId, { flowDate: "2027-01-14" });
    });
    expect(ctx.store.state.cashflows.find((c) => c.id === controlId)?.flowDate).toBe("2027-01-14");
  });

  it("CashflowEditSheet tarih hatasını erişilebilir gösterir, girdileri korur, tarih düzelince uyarıyı kaldırır ve tam tutarı doğrular", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(React.createElement(Faz3Dashboard as React.FC<{ initialTab?: "fire" }>, { initialTab: "fire" }));
    });
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="budget-add-cashflow-btn"]')!.click();
    });
    await act(async () => {
      setInputValue(document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!, "123,45");
      setInputValue(document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-note-input"]')!, "İlk Ay Gideri");
      document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!.click();
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!.click();
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="demo-confirm-clean-start"]')!.click();
    });

    // Tam parasal alan doğrulaması (işaret ve kuruş dahil, alt dize değil)
    expect(readBudgetMetric("Gider")).toBe(formatMoney("123.45", "TRY", false));
    expect(readBudgetMetric("Net Nakit Akışı")).toBe(formatMoney("-123.45", "TRY", false));

    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as {
      cashflows: Array<{ id: string }>;
    };
    const firstId = stored.cashflows[0]!.id;

    await act(async () => {
      document.body.querySelector<HTMLButtonElement>(`[data-testid="cashflow-edit-${firstId}"]`)!.click();
    });

    const amountInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-amount"]')!;
    const dateInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-date"]')!;
    const noteInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-sheet"] input[type="text"]')!;
    const saveBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-edit-save"]')!;

    await act(async () => {
      setInputValue(amountInput, "234,56");
      setInputValue(noteInput, "Güncel Not");
      setInputValue(dateInput, "2027-01-14");
    });
    await act(async () => {
      saveBtn.click();
    });

    // Form açık, erişilebilir uyarı tarih alanına bağlı ve girdiler korunmuş
    expect(document.body.querySelector('[data-testid="cashflow-edit-sheet"]')).not.toBeNull();
    expect(dateInput.getAttribute("aria-invalid")).toBe("true");
    const describedById = dateInput.getAttribute("aria-describedby");
    expect(describedById).toBeTruthy();
    const dateAlert = document.getElementById(describedById!);
    expect(dateAlert?.getAttribute("role")).toBe("alert");
    expect(dateAlert?.textContent).toContain("Aralık 2026");
    expect(amountInput.value).toBe("234,56");
    expect(noteInput.value).toBe("Güncel Not");

    // Tarih Aralık 2026 içine düzelince uyarı kalkar ve tek seferde kaydedilir
    await act(async () => {
      setInputValue(dateInput, "2026-12-20");
    });
    expect(dateInput.getAttribute("aria-invalid")).toBe("false");
    expect(document.getElementById(describedById!)).toBeNull();

    await act(async () => {
      saveBtn.click();
    });
    expect(document.body.querySelector('[data-testid="cashflow-edit-sheet"]')).toBeNull();
    expect(readBudgetMetric("Gider")).toBe(formatMoney("234.56", "TRY", false));
    expect(readBudgetMetric("Net Nakit Akışı")).toBe(formatMoney("-234.56", "TRY", false));
  });
});
