// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import {
  applyRecurringTemplateRevision,
  createRecurringTemplate,
  materializeRecurringForMonth,
  mergeManualAndRecurringCashflows,
} from "@/core/finance";
import { createBackupEnvelope, parseAndValidateBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup, decryptEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe("KR-KASA-TUTAR-01-R3 · Hata yolları, kalıcılık ve şifreli/şifresiz yedek gidiş dönüşü", () => {
  const roots: Root[] = [];

  beforeEach(() => {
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
          updatedAt: "2026-12-14T10:00:00.000Z",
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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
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

  it("geçerli manuel girdi + yalnız şablonu geçersiz kılan veri iki demo kararında ve normal modda yarım kayıt üretmez", async () => {
    const showToast = vi.fn();
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    await mountHarness((next) => {
      ctx = next;
    }, showToast);

    const validCashflow = {
      flowType: "VARIABLE_EXPENSE" as const,
      category: "FOOD",
      amount: "123,45",
      currency: "TRY" as const,
      flowDate: "2026-12-14",
      isRecurring: true,
      note: "Geçerli Manuel",
    };
    const invalidTemplateOnly = {
      title: "Geçersiz Gün Şablonu",
      flowType: "VARIABLE_EXPENSE" as const,
      category: "FOOD",
      amount: "123,45",
      currency: "TRY" as const,
      dayOfMonth: 45, // Yalnız şablonu geçersiz kılar; manuel tarih geçerli
      startMonth: "2026-12",
      note: "Geçersiz Gün Şablonu",
    };

    const demoCfCount = ctx.store.state.cashflows.length;
    const demoTplCount = (ctx.store.state.recurringTemplates ?? []).length;

    // Demo modunda (Temiz Başla / Yanına Ekle onayı hiç açılmamalı)
    expect(() =>
      ctx.feedback.addCashflowWithRecurringTemplate(validCashflow, invalidTemplateOnly),
    ).toThrow(/1-31/);
    expect(ctx.feedback.demoConfirmOpen).toBe(false);
    expect(ctx.store.isDemoData).toBe(true);
    expect(ctx.store.state.cashflows).toHaveLength(demoCfCount);
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(demoTplCount);
    expect(showToast).not.toHaveBeenCalled();

    // Doğrudan store düzeyinde iki demo seçeneği de (clearDemoFirst true/false) yarım kayıt bırakmaz
    expect(() =>
      ctx.store.addCashflowWithRecurringTemplate(validCashflow, invalidTemplateOnly, { clearDemoFirst: true }),
    ).toThrow(/1-31/);
    expect(ctx.store.isDemoData).toBe(true);
    expect(ctx.store.state.cashflows).toHaveLength(demoCfCount);

    expect(() =>
      ctx.store.addCashflowWithRecurringTemplate(validCashflow, invalidTemplateOnly, { clearDemoFirst: false }),
    ).toThrow(/1-31/);
    expect(ctx.store.isDemoData).toBe(true);
    expect(ctx.store.state.cashflows).toHaveLength(demoCfCount);

    // Normal modda da yarım kayıt ve başarı bildirimi olmaz
    act(() => ctx.store.clearAllData());
    showToast.mockClear();
    expect(() =>
      ctx.feedback.addCashflowWithRecurringTemplate(validCashflow, {
        ...invalidTemplateOnly,
        dayOfMonth: 14,
        startMonth: "2026-11", // İlk kayıt ayı ile çelişir
      }),
    ).toThrow(/uyuşmalıdır/);
    expect(ctx.store.state.cashflows).toHaveLength(0);
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(0);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("kalıcılık (localStorage.setItem) hatasında yarım kayıt, demo değişimi ve başarı mesajı olmaz", async () => {
    const showToast = vi.fn();
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    await mountHarness((next) => {
      ctx = next;
    }, showToast);

    const demoCfCount = ctx.store.state.cashflows.length;
    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });

    const cf = {
      flowType: "VARIABLE_EXPENSE" as const,
      category: "FOOD",
      amount: "123,45",
      currency: "TRY" as const,
      flowDate: "2026-12-14",
      isRecurring: true,
      note: "Kota Testi",
    };
    const tpl = {
      title: "Kota Testi",
      flowType: "VARIABLE_EXPENSE" as const,
      category: "FOOD",
      amount: "123,45",
      currency: "TRY" as const,
      dayOfMonth: 14,
      startMonth: "2026-12",
      note: "Kota Testi",
    };

    act(() => {
      ctx.feedback.addCashflowWithRecurringTemplate(cf, tpl);
    });
    expect(ctx.feedback.demoConfirmOpen).toBe(true);
    act(() => ctx.feedback.confirmCleanStart());

    expect(ctx.store.isDemoData).toBe(true);
    expect(ctx.store.state.cashflows).toHaveLength(demoCfCount);
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(0);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("depolamasına yazılamadı"), "warning");
    expect(showToast).not.toHaveBeenCalledWith(expect.any(String), "success");
    setItemSpy.mockRestore();
  });

  it("revizyon bağı korur, Object.hasOwn ile prototip alanını yoksayar, yerel yüklemede bozuk/çelişkili bağı reddeder", () => {
    const linked = createRecurringTemplate({
      id: "tpl-rev-1",
      title: "İnternet",
      flowType: "FIXED_EXPENSE",
      category: "BILLS",
      amount: "123.45",
      currency: "TRY",
      dayOfMonth: 14,
      startMonth: "2026-12",
      firstOccurrenceCashflowId: "cf-first-1",
    });
    const revised = applyRecurringTemplateRevision(linked, "2027-01", "199.90");
    expect(revised.firstOccurrenceCashflowId).toBe("cf-first-1");
    expect(materializeRecurringForMonth([revised], "2026-12")).toHaveLength(0);
    expect(materializeRecurringForMonth([revised], "2027-01")[0]?.amount).toBe("199.90");

    // Eski bağsız şablon + prototip kirliliği Object.hasOwn ile yoksayılır
    const proto = { firstOccurrenceCashflowId: "cf-proto-pollution" };
    const unlinkedInput = Object.assign(Object.create(proto), {
      id: "tpl-unlinked-1",
      title: "Eski Kira",
      flowType: "FIXED_EXPENSE" as const,
      category: "HOUSING",
      amount: "10000.00",
      currency: "TRY" as const,
      dayOfMonth: 5,
      startMonth: "2026-12",
    });
    const unlinked = createRecurringTemplate(unlinkedInput);
    expect(Object.hasOwn(unlinked, "firstOccurrenceCashflowId")).toBe(false);
    expect(materializeRecurringForMonth([unlinked], "2026-12")).toHaveLength(1);

    // Yerel yükleme: bozuk bağ ve çelişkili bağ reddedilir (null)
    const baseState: StoredAppState = {
      ...createDefaultState(),
      isDemoData: false,
      holdings: [],
      cashflows: [
        {
          id: "cf-first-1",
          flowType: "FIXED_EXPENSE",
          category: "BILLS",
          amount: "123.45",
          currency: "TRY",
          flowDate: "2026-12-14",
          isRecurring: true,
          note: "İnternet",
        },
      ],
      recurringTemplates: [linked],
    };
    const okParsed = parseStoredAppState(JSON.stringify(baseState), createDefaultState());
    expect(okParsed?.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe("cf-first-1");

    // Silinmiş ilk kayıt tek başına bozukluk değildir
    const deletedFirstState = { ...baseState, cashflows: [] };
    const okDeletedFirst = parseStoredAppState(JSON.stringify(deletedFirstState), createDefaultState());
    expect(okDeletedFirst?.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe("cf-first-1");

    // Bozuk biçim ("rec:...") → null
    const badFormat = {
      ...baseState,
      recurringTemplates: [{ ...linked, firstOccurrenceCashflowId: "rec:tpl-rev-1:2026-12" }],
    };
    expect(parseStoredAppState(JSON.stringify(badFormat), createDefaultState())).toBeNull();

    // Çelişkili bağ: aynı ilk kayda 2 şablon → null
    const dupLink = {
      ...baseState,
      recurringTemplates: [linked, { ...linked, id: "tpl-rev-2" }],
    };
    expect(parseStoredAppState(JSON.stringify(dupLink), createDefaultState())).toBeNull();

    // Çelişkili bağ: mevcut kaydın ayı startMonth ile uyuşmuyor → null
    const wrongMonth = {
      ...baseState,
      recurringTemplates: [{ ...linked, startMonth: "2026-11" }],
    };
    expect(parseStoredAppState(JSON.stringify(wrongMonth), createDefaultState())).toBeNull();
  });

  it("şifresiz ve şifreli sentetik yedek gidiş dönüşünde bağı korur (ilk kayıt silinmişken de) ve bozuk yedeği reddeder", async () => {
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    await mountHarness((next) => {
      ctx = next;
    });
    act(() => ctx.store.clearAllData());

    const created = act(() => {
      return ctx.store.addCashflowWithRecurringTemplate(
        {
          flowType: "VARIABLE_EXPENSE",
          category: "FOOD",
          amount: "123,45",
          currency: "TRY",
          flowDate: "2026-12-14",
          isRecurring: true,
          note: "Yedek Testi",
        },
        {
          title: "Yedek Testi",
          flowType: "VARIABLE_EXPENSE",
          category: "FOOD",
          amount: "123,45",
          currency: "TRY",
          dayOfMonth: 14,
          startMonth: "2026-12",
          note: "Yedek Testi",
        },
      );
    });
    void created;
    const firstId = ctx.store.state.cashflows[0]!.id;

    // 1) Şifresiz yedek gidiş dönüşü (ilk kayıt mevcut)
    const plainEnv = await createBackupEnvelope(ctx.store.state);
    const parsedPlain = await parseAndValidateBackupEnvelope(JSON.stringify(plainEnv));
    expect(parsedPlain.payload.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);

    // 2) İlk kayıt silinmişken şifreli sentetik yedek gidiş dönüşü
    act(() => ctx.store.removeCashflow(firstId));
    expect(ctx.store.state.cashflows).toHaveLength(0);
    const encPkg = await createEncryptedDriveBackup(ctx.store.state, "SentetikParola123!");
    const decrypted = await decryptEncryptedDriveBackup(JSON.stringify(encPkg), "SentetikParola123!");
    expect(decrypted.payload.cashflows).toHaveLength(0);
    expect(decrypted.payload.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);

    // Temiz store'a geri yükle → Aralık 0,00, Ocak 123,45
    act(() => ctx.store.clearAllData());
    let restored = false;
    act(() => {
      restored = ctx.store.restoreState(decrypted.payload);
    });
    expect(restored).toBe(true);
    expect(ctx.store.state.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);
    expect(mergeManualAndRecurringCashflows([], ctx.store.state.recurringTemplates ?? [], ["2026-12"])).toHaveLength(0);
    expect(mergeManualAndRecurringCashflows([], ctx.store.state.recurringTemplates ?? [], ["2027-01"])).toHaveLength(1);

    // 3) Bozuk bağlı yedek reddedilir ve mevcut durum ezilmez
    const brokenPayload = {
      ...plainEnv.payload,
      recurringTemplates: [
        {
          ...plainEnv.payload.recurringTemplates![0]!,
          firstOccurrenceCashflowId: "bozuk-kimlik",
        },
      ],
    };
    const brokenEnv = await createBackupEnvelope(brokenPayload as StoredAppState).catch(() => null);
    expect(brokenEnv).toBeNull();
    let brokenRestored = true;
    act(() => {
      brokenRestored = ctx.store.restoreState(brokenPayload as Partial<StoredAppState>);
    });
    expect(brokenRestored).toBe(false);
    expect(ctx.store.state.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain(firstId);
  });
});
