import { expect, test, type Page } from "@playwright/test";

const STORAGE_KEY = "kendi_rotan_state_v1";

interface StoredCashflow {
  id: string;
  flowType: string;
  amount: string;
  flowDate?: string;
  note?: string;
}

interface StoredTemplate {
  id: string;
  note?: string;
  dayOfMonth?: number;
  startMonth?: string;
  firstOccurrenceCashflowId?: string;
  revisions: Array<{ amount: string }>;
}

interface StoredSnapshot {
  isDemoData?: boolean;
  cashflows: StoredCashflow[];
  recurringTemplates: StoredTemplate[];
}

async function readStore(page: Page): Promise<StoredSnapshot> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { cashflows: [], recurringTemplates: [] };
    const parsed = JSON.parse(raw) as Partial<StoredSnapshot>;
    return {
      isDemoData: parsed.isDemoData,
      cashflows: Array.isArray(parsed.cashflows) ? parsed.cashflows : [],
      recurringTemplates: Array.isArray(parsed.recurringTemplates) ? parsed.recurringTemplates : [],
    };
  }, STORAGE_KEY);
}

async function openTab(page: Page, label: RegExp): Promise<void> {
  const tab = page.getByRole("tab", { name: label }).first();
  if (await tab.isVisible().catch(() => false)) {
    await tab.click();
  } else {
    await page.getByRole("button", { name: label }).first().click();
  }
}

async function openBudgetTab(page: Page): Promise<void> {
  await openTab(page, /Bütçe/i);
  await expect(page.getByTestId("budget-add-cashflow-btn")).toBeVisible({ timeout: 10000 });
}

async function readBudgetMetric(page: Page, labelText: string): Promise<string> {
  return page.evaluate((target) => {
    const header = document.querySelector('[data-testid="monthly-budget-header"]');
    if (!header) return "";
    const cards = Array.from(header.querySelectorAll("div.rounded-md"));
    for (const card of cards) {
      const label = card.querySelector("p")?.textContent?.trim() ?? "";
      if (label.toLocaleLowerCase("tr-TR") === target.toLocaleLowerCase("tr-TR")) {
        return card.querySelectorAll("p")[1]?.textContent?.replace(/\s+/g, " ").trim() ?? "";
      }
    }
    return "";
  }, labelText);
}

async function expectSelectedMonth(page: Page, expectedYm: string, expectedLabel: string): Promise<void> {
  await expect(page.getByTestId("budget-month-picker")).toHaveValue(expectedYm);
  await expect(page.getByTestId("monthly-budget-header").locator("h2")).toContainText(expectedLabel);
}

async function stubAppRoutes(page: Page): Promise<void> {
  await page.route("**/api/market-prices**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        usdTryRate: "36.00",
        eurTryRate: "39.00",
        updatedAt: "2026-12-14T10:00:00.000Z",
        prices: {},
      }),
    }),
  );
}

async function expectNoOverflow(page: Page): Promise<void> {
  const overflowPx = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflowPx).toBeLessThanOrEqual(1);
}

async function expectMin48Box(locator: ReturnType<Page["getByTestId"]>): Promise<void> {
  await expect(locator).toBeVisible();
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(48);
  expect(box!.height).toBeGreaterThanOrEqual(48);
}

test.describe("KR-KASA-TUTAR-01-R3 · İlk ay tek sayım, gizlilik, düzenleme ve tema", () => {
  test("Temiz Başla aylık 123,45 tek sayım, F5, tarih sınırı, 234,56, sil/geri al, Ocak, aylık gelir, gizlilik ve tema", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-12-14T12:00:00.000Z") });
    await stubAppRoutes(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openBudgetTab(page);
    await expectSelectedMonth(page, "2026-12", "Aralık 2026");

    // 1) Demo modunda geçersiz 1.500 (aylık tekrar açıkken) → formda hata, demo onayı açılmaz
    await page.getByTestId("budget-add-cashflow-btn").click();
    const addSheet = page.locator('body > div > [data-testid="cashflow-add-sheet"]');
    await expect(addSheet).toBeVisible();
    await expectMin48Box(page.getByTestId("cashflow-submit-btn"));
    await expectNoOverflow(page);

    await page.getByTestId("cashflow-repeat-monthly").check();
    await page.getByTestId("cashflow-amount-input").fill("1.500");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect(addSheet).toBeVisible();
    await expect(page.getByTestId("demo-confirm-clean-start")).toHaveCount(0);
    const addAlert = addSheet.getByRole("alert");
    await expect(addAlert).toContainText("1500,00");
    await page.getByTestId("cashflow-amount-input").fill("987.654");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect(addAlert).not.toContainText("987.654");
    await expectNoOverflow(page);

    // 2) Geçerli 123,45 aylık gider → Vazgeç hiçbir şeyi değiştirmemeli
    await page.getByTestId("cashflow-amount-input").fill("123,45");
    await page.getByTestId("cashflow-note-input").fill("Demo Aylık Gider");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect(page.getByTestId("demo-confirm-cancel")).toBeVisible();
    await page.getByTestId("demo-confirm-cancel").click();
    await expect(page.getByTestId("demo-confirm-cancel")).toBeHidden();
    expect((await readStore(page)).cashflows.some((c) => c.note === "Demo Aylık Gider")).toBe(false);

    // 3) Temiz Başla → tek onayla tam 1 gider (123.45) + 1 bağlı şablon → görünür Gider 123,45, Net -123,45
    await page.getByTestId("budget-add-cashflow-btn").click();
    await page.getByTestId("cashflow-repeat-monthly").check();
    await page.getByTestId("cashflow-amount-input").fill("123,45");
    await page.getByTestId("cashflow-note-input").fill("Demo Temiz Gider");
    await page.getByTestId("cashflow-submit-btn").click();
    await page.getByTestId("demo-confirm-clean-start").click();

    await expect.poll(async () => (await readStore(page)).cashflows.length).toBe(1);
    const cleanStore = await readStore(page);
    expect(cleanStore.isDemoData).toBe(false);
    expect(cleanStore.cashflows[0]?.amount).toBe("123.45");
    expect(cleanStore.recurringTemplates).toHaveLength(1);
    expect(cleanStore.recurringTemplates[0]?.firstOccurrenceCashflowId).toBe(cleanStore.cashflows[0]?.id);
    const createdId = cleanStore.cashflows[0]!.id;
    const createdTplId = cleanStore.recurringTemplates[0]!.id;

    await expect.poll(() => readBudgetMetric(page, "Gider")).toBe("123,45 TL");
    await expect.poll(() => readBudgetMetric(page, "Net Nakit Akışı")).toBe("-123,45 TL");

    // F5 sonrası aynı kimlikler ve tek sayım
    await page.reload({ waitUntil: "domcontentloaded" });
    await openBudgetTab(page);
    await expectSelectedMonth(page, "2026-12", "Aralık 2026");
    const afterCleanReload = await readStore(page);
    expect(afterCleanReload.cashflows[0]?.id).toBe(createdId);
    expect(afterCleanReload.recurringTemplates[0]?.id).toBe(createdTplId);
    expect(afterCleanReload.recurringTemplates[0]?.firstOccurrenceCashflowId).toBe(createdId);
    await expect.poll(() => readBudgetMetric(page, "Gider")).toBe("123,45 TL");

    // 4) Düzenlemede boş ve 1.500 reddi, sonra bağlı ilk kaydın başka aya taşınma reddi, uyarı kalkışı ve 20 Aralık 234,56 + F5
    await page.getByTestId(`cashflow-edit-${createdId}`).click();
    const editSheet = page.locator('body > div > [data-testid="cashflow-edit-sheet"]');
    await expect(editSheet).toBeVisible();
    await expectMin48Box(page.getByTestId("cashflow-edit-save"));
    await page.getByTestId("cashflow-edit-amount").fill("");
    await page.getByTestId("cashflow-edit-save").click();
    await expect(editSheet.getByRole("alert")).toBeVisible();
    await page.getByTestId("cashflow-edit-amount").fill("1.500");
    await page.getByTestId("cashflow-edit-save").click();
    await expect(editSheet.getByRole("alert")).toContainText("1500,00");
    await expectNoOverflow(page);
    await page.keyboard.press("Escape");
    await expect(editSheet).toBeHidden();

    const rawBeforeDateReject = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    await page.getByTestId(`cashflow-edit-${createdId}`).click();
    await page.getByTestId("cashflow-edit-amount").fill("234,56");
    await editSheet.locator('input[type="text"]').fill("Demo Güncel Not");
    const editDateInput = page.getByTestId("cashflow-edit-date");
    for (const badDate of ["2027-01-14", "2026-11-14"]) {
      await editDateInput.fill(badDate);
      await page.getByTestId("cashflow-edit-save").click();
      await expect(editSheet).toBeVisible();
      await expect(editDateInput).toHaveAttribute("aria-invalid", "true");
      await expect(editDateInput).toHaveAttribute("aria-describedby", "cashflow-edit-date-error");
      const dateAlert = page.getByTestId("cashflow-edit-date-error");
      await expect(dateAlert).toHaveAttribute("role", "alert");
      await expect(dateAlert).toContainText("Aralık 2026");
      await expect(page.getByTestId("cashflow-edit-amount")).toHaveValue("234,56");
      await expect(editSheet.locator('input[type="text"]')).toHaveValue("Demo Güncel Not");
      await expectNoOverflow(page);
      expect(await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY)).toBe(rawBeforeDateReject);
    }

    await editDateInput.fill("2026-12-20");
    await expect(editDateInput).toHaveAttribute("aria-invalid", "false");
    await expect(page.getByTestId("cashflow-edit-date-error")).toHaveCount(0);
    await page.getByTestId("cashflow-edit-save").click();
    await expect(editSheet).toBeHidden();
    await expect.poll(() => readBudgetMetric(page, "Gider")).toBe("234,56 TL");
    await page.reload({ waitUntil: "domcontentloaded" });
    await openBudgetTab(page);
    await expectSelectedMonth(page, "2026-12", "Aralık 2026");
    const afterDateEdit = await readStore(page);
    expect(afterDateEdit.cashflows[0]?.id).toBe(createdId);
    expect(afterDateEdit.cashflows[0]?.amount).toBe("234.56");
    expect(afterDateEdit.cashflows[0]?.flowDate).toBe("2026-12-20");
    expect(afterDateEdit.cashflows[0]?.note).toBe("Demo Güncel Not");
    expect(afterDateEdit.recurringTemplates[0]?.dayOfMonth).toBe(14);
    expect(afterDateEdit.recurringTemplates[0]?.startMonth).toBe("2026-12");
    expect(afterDateEdit.recurringTemplates[0]?.firstOccurrenceCashflowId).toBe(createdId);

    // 5) Sil → görünür Gider tam 0,00 TL (geri doğmaz) → Geri Al → 234,56 TL; Sonraki ay (Ocak 2027) 123,45 TL
    await page.getByTestId(`cashflow-delete-${createdId}`).click();
    await expect.poll(() => readBudgetMetric(page, "Gider")).toBe("0,00 TL");
    await page.getByTestId("undo-delete-button").click();
    await expect.poll(() => readBudgetMetric(page, "Gider")).toBe("234,56 TL");
    expect((await readStore(page)).cashflows[0]?.id).toBe(createdId);

    await page.getByTestId("month-next-btn").click();
    await expectSelectedMonth(page, "2027-01", "Ocak 2027");
    await expect.poll(() => readBudgetMetric(page, "Gider")).toBe("123,45 TL");
    await page.getByTestId("month-prev-btn").click();
    await expectSelectedMonth(page, "2026-12", "Aralık 2026");
    await expect.poll(() => readBudgetMetric(page, "Gider")).toBe("234,56 TL");

    // 6) Normal tekil ekleme + aylık gelir (1.500,00) tek şablon ve ilk ay tek sayım
    await page.getByTestId("budget-add-cashflow-btn").click();
    await page.getByTestId("cashflow-amount-input").fill("50,00");
    await page.getByTestId("cashflow-note-input").fill("Tekil Gider R3");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect.poll(async () => (await readStore(page)).cashflows.length).toBe(2);

    await page.getByTestId("budget-add-cashflow-btn").click();
    await page.getByTestId("cashflow-quick-income-btn").click();
    await page.getByTestId("cashflow-repeat-monthly").check();
    await page.getByTestId("cashflow-amount-input").fill("1.500,00");
    await page.getByTestId("cashflow-note-input").fill("Aylık Gelir R3");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect.poll(async () => (await readStore(page)).cashflows.length).toBe(3);
    const afterIncome = await readStore(page);
    expect(afterIncome.recurringTemplates).toHaveLength(2);
    await expect.poll(() => readBudgetMetric(page, "Gelir")).toBe("1.500,00 TL");

    // 7) Gizlilikte 987.654 ve 987,654 sızıntısız reddi + alanı temizleyince uyarı kalkması + boş koruma
    await page.getByRole("button", { name: /Gizlilik/i }).first().click();
    await page.getByTestId(`cashflow-edit-${createdId}`).click();
    for (const secret of ["987.654", "987,654"]) {
      await page.getByTestId("cashflow-edit-amount").fill(secret);
      await page.getByTestId("cashflow-edit-save").click();
      const editAlert = page.getByTestId("cashflow-edit-sheet").getByRole("alert");
      await expect(editAlert).toContainText("1500,00");
      await expect(editAlert).not.toContainText(secret);
      await expectNoOverflow(page);
    }
    await page.getByTestId("cashflow-edit-amount").fill("");
    await expect(page.getByTestId("cashflow-edit-sheet").getByRole("alert")).toHaveCount(0);
    await page.getByTestId("cashflow-edit-save").click();
    await expect(page.getByTestId("cashflow-edit-sheet")).toBeHidden();
    expect((await readStore(page)).cashflows.find((c) => c.id === createdId)?.amount).toBe("234.56");

    // 8) Açık ve Koyu tema doğrulaması (Sistem teması OLED sayılmaz) ve taşma <= 1px
    await openTab(page, /Ayarlar/i);
    for (const themeLabel of [/Açık/i, /Koyu/i]) {
      const radio = page.getByRole("radio", { name: themeLabel }).first();
      await expect(radio).toBeVisible();
      await radio.click();
      await expect(radio).toHaveAttribute("aria-checked", "true");
      await expectNoOverflow(page);
    }
  });

  test("demo modunda Örneklerin Yanına Ekle tek onayla örnekleri korur + 1 bağlı gider/şablon ekler", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-12-14T12:00:00.000Z") });
    await stubAppRoutes(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openBudgetTab(page);

    await page.getByTestId("budget-add-cashflow-btn").click();
    await page.getByTestId("cashflow-repeat-monthly").check();
    await page.getByTestId("cashflow-amount-input").fill("123,45");
    await page.getByTestId("cashflow-note-input").fill("Demo Yanına Gider");
    await page.getByTestId("cashflow-submit-btn").click();
    await page.getByTestId("demo-confirm-keep-demo").click();

    await expect
      .poll(async () => (await readStore(page)).cashflows.some((c) => c.note === "Demo Yanına Gider"))
      .toBe(true);
    const keepStore = await readStore(page);
    expect(keepStore.isDemoData).toBe(false);
    const added = keepStore.cashflows.find((c) => c.note === "Demo Yanına Gider");
    const addedTpl = keepStore.recurringTemplates.find((t) => t.note === "Demo Yanına Gider");
    expect(added?.amount).toBe("123.45");
    expect(addedTpl?.revisions[0]?.amount).toBe("123.45");
    expect(addedTpl?.firstOccurrenceCashflowId).toBe(added?.id);

    await page.reload({ waitUntil: "domcontentloaded" });
    await openBudgetTab(page);
    const afterKeepReload = await readStore(page);
    expect(afterKeepReload.cashflows.find((c) => c.id === added?.id)?.amount).toBe("123.45");
    expect(afterKeepReload.recurringTemplates.find((t) => t.id === addedTpl?.id)?.firstOccurrenceCashflowId).toBe(
      added?.id,
    );
  });
});
