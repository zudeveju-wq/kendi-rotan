import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectDebtLayout, measurePartialBadge } from "./borc-rozetleri.olcum";

const AMOUNTS = [
  "1.111,11",
  "2.222,22",
  "3.333,33",
  "4.444,44",
  "2.500,00",
  "400,00",
  "5.555,55",
  "500,00",
  "6.666,66",
  "7.777,77",
  "700,00",
  "800,00",
] as const;

const ROW_AMOUNT_COUNTS = [
  ["cc-implicit", 1],
  ["cc-explicit", 1],
  ["cc-food", 1],
  ["cc-custom", 1],
  ["cc-partial", 2],
  ["inst-paid", 2],
  ["loan-open", 2],
  ["other-custom", 2],
] as const;

const THEMES = [
  { id: "dark", name: "Koyu tema", attr: "dark", oledCanvas: true },
  { id: "light", name: "Sıcak açık tema", attr: "light", oledCanvas: false },
  { id: "system", name: "Sistem teması", attr: "dark", oledCanvas: true },
] as const;

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function debtBase(id: string, title: string, kind: string, amount: string, extra: Record<string, unknown>) {
  return {
    id,
    title,
    kind,
    currency: "TRY",
    remainingAmount: amount,
    includeInNetWorth: true,
    autoPayEnabled: false,
    autoPostToCashflow: false,
    processedMonths: [],
    status: "active",
    updatedAt: "2026-12-13T00:00:00.000Z",
    ...extra,
  };
}

function syntheticState(today: Date) {
  const todayIso = isoDate(today);
  const soon = addDays(today, 2);
  const later = addDays(today, 10);
  const ym = todayIso.slice(0, 7);
  return {
    version: 1,
    deviceId: "11111111-1111-4111-8111-111111111111",
    vaultVersion: 1,
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [],
    netWorthSnapshots: [],
    customCashflowCategories: [
      {
        id: "cat_ozel_kk",
        name: "Kredi Kartı",
        flow: "EXPENSE",
        color: "oklch(0.60 0.16 292)",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "cat_diger_ozel",
        name: "Diğer",
        flow: "EXPENSE",
        color: "oklch(0.58 0.14 198)",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    cashflows: [
      {
        id: `debt-pay:cc-partial:${ym}`,
        flowType: "VARIABLE_EXPENSE",
        category: "CREDIT_CARD",
        amount: "400.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Sentetik kısmi ödeme",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
    ],
    debts: [
      debtBase("cc-implicit", "Sentetik örtük kart", "credit_card", "1111.11", {
        institution: "Sentetik Banka",
        dueDay: Number(todayIso.slice(8, 10)),
        firstDueDate: todayIso,
      }),
      debtBase("cc-explicit", "Sentetik açık kart", "credit_card", "2222.22", {
        categoryId: "CREDIT_CARD",
        dueDay: soon.getDate(),
        firstDueDate: isoDate(soon),
      }),
      debtBase("cc-food", "Sentetik market kartı", "credit_card", "3333.33", {
        categoryId: "FOOD",
        dueDay: later.getDate(),
        firstDueDate: isoDate(later),
      }),
      debtBase("cc-custom", "Sentetik özel kart", "credit_card", "4444.44", {
        categoryId: "cat_ozel_kk",
        dueDay: later.getDate(),
        firstDueDate: isoDate(later),
      }),
      debtBase("cc-partial", "Sentetik kısmi kart", "credit_card", "2500.00", {
        institution: "Sentetik Banka",
        dueDay: later.getDate(),
        processedMonths: [ym],
      }),
      debtBase("inst-paid", "Sentetik taksit", "installment", "5555.55", {
        monthlyPayment: "500.00",
        totalInstallments: 12,
        remainingInstallments: 8,
        dueDay: later.getDate(),
        processedMonths: [ym],
      }),
      debtBase("loan-open", "Sentetik kredi", "loan", "6666.66", {
        institution: "Örnek Kurum",
        monthlyPayment: "700.00",
        dueDay: later.getDate(),
        firstDueDate: isoDate(later),
      }),
      debtBase("other-custom", "Sentetik diğer borç", "other", "7777.77", {
        categoryId: "cat_diger_ozel",
        monthlyPayment: "800.00",
        dueDay: later.getDate(),
        firstDueDate: isoDate(later),
      }),
    ],
  };
}

async function badgeTexts(row: Locator): Promise<string[]> {
  return (await row.locator("span.rounded-full").allTextContents()).map((text) => text.replace(/\s+/g, " ").trim());
}

function exactBadge(row: Locator, text: string): Locator {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return row.locator("span.rounded-full").filter({ hasText: new RegExp(`^${escaped}$`) });
}

async function expectVisibleBadges(row: Locator, expected: ReadonlyArray<readonly [string, number]>) {
  for (const [text, count] of expected) {
    const nodes = exactBadge(row, text);
    await expect(nodes).toHaveCount(count);
    for (let index = 0; index < count; index += 1) {
      await expect(nodes.nth(index)).toBeVisible();
      await expect(nodes.nth(index)).toHaveText(text);
    }
  }
}

async function expectInstallmentsVisible(page: Page) {
  await expect(page.getByTestId("debt-row-loan-open").getByText("700,00")).toBeVisible();
  await expect(page.getByTestId("debt-row-other-custom").getByText("800,00")).toBeVisible();
}

async function expectAmountFields(page: Page, masked: boolean) {
  for (const [id, count] of ROW_AMOUNT_COUNTS) {
    const fields = page.getByTestId(`debt-row-${id}`).locator("[data-privacy-masked]");
    await expect(fields).toHaveCount(count);
    for (let index = 0; index < count; index += 1) {
      const field = fields.nth(index);
      await expect(field).toBeVisible();
      if (masked) {
        await expect(field).toHaveText("****");
        await expect(field).toHaveAttribute("aria-label", "Gizli tutar");
      } else {
        await expect(field).not.toHaveText("****");
      }
    }
  }
}

async function openBudget(page: Page) {
  await page.getByRole("button", { name: "Bütçe & Hedef", exact: true }).click();
  await expect(page.getByTestId("debt-section")).toBeVisible();
  await page.getByTestId("debt-row-cc-partial").scrollIntoViewIfNeeded();
}

async function paintTheme(page: Page, theme: (typeof THEMES)[number]) {
  if (theme.id === "system") {
    await page.emulateMedia({ colorScheme: "dark" });
  }
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  await page.getByRole("radio", { name: theme.name }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme.attr);
  if (theme.oledCanvas) {
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor))
      .toBe("rgb(0, 0, 0)");
  }
  await openBudget(page);
}

test("sentetik borç kartı rozetleri, kontrast, taşma ve gizlilik", async ({ page }) => {
  test.setTimeout(30_000);
  const viewport = page.viewportSize();
  expect([390, 1440]).toContain(viewport?.width);
  const today = new Date();
  await page.addInitScript((raw) => {
    window.localStorage.clear();
    window.localStorage.setItem("kendi_rotan_state_v1", raw);
    window.localStorage.setItem("kendi_rotan_active_tab", "fire");
    window.localStorage.setItem("kendi_rotan_theme", "dark");
    window.localStorage.setItem("kr_onboarding_dismissed_v1", "1");
    window.localStorage.setItem("kendi_rotan_privacy", "0");
  }, JSON.stringify(syntheticState(today)));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
  await openBudget(page);

  const implicitRow = page.getByTestId("debt-row-cc-implicit");
  const implicit = await badgeTexts(implicitRow);
  expect(implicit.filter((text) => text === "Kredi Kartı"), implicit.join(" | ")).toHaveLength(1);
  expect(implicit).toContain("Sentetik Banka");
  expect(implicit).toContain("Bugün son gün");
  await expectVisibleBadges(implicitRow, [
    ["Kredi Kartı", 1],
    ["Sentetik Banka", 1],
    ["Bugün son gün", 1],
  ]);

  const explicitRow = page.getByTestId("debt-row-cc-explicit");
  const explicit = await badgeTexts(explicitRow);
  expect(explicit.filter((text) => text === "Kredi Kartı"), explicit.join(" | ")).toHaveLength(1);
  expect(explicit).toContain("2 gün kaldı");
  await expect(explicitRow).toHaveAttribute("data-debt-state", "due_soon");
  await expectVisibleBadges(explicitRow, [
    ["Kredi Kartı", 1],
    ["2 gün kaldı", 1],
  ]);

  const foodRow = page.getByTestId("debt-row-cc-food");
  const food = await badgeTexts(foodRow);
  expect(food).toContain("Kredi Kartı");
  expect(food).toContain("Gıda");
  expect(food.filter((text) => text === "Kredi Kartı"), food.join(" | ")).toHaveLength(1);
  await expect(foodRow).toHaveAttribute("data-debt-state", "auto_scheduled");
  await expectVisibleBadges(foodRow, [
    ["Kredi Kartı", 1],
    ["Gıda", 1],
  ]);

  const customRow = page.getByTestId("debt-row-cc-custom");
  const custom = await badgeTexts(customRow);
  expect(custom.filter((text) => text === "Kredi Kartı"), custom.join(" | ")).toHaveLength(2);
  await expectVisibleBadges(customRow, [["Kredi Kartı", 2]]);

  const partialRow = page.getByTestId("debt-row-cc-partial");
  const partial = await badgeTexts(partialRow);
  expect(partial.filter((text) => text === "Kredi Kartı")).toHaveLength(1);
  expect(partial).toContain("Sentetik Banka");
  expect(partial).toContain("◐ Kısmi ödendi");
  await expect(partialRow).toHaveAttribute("data-debt-state", "partial");
  await expectVisibleBadges(partialRow, [
    ["Kredi Kartı", 1],
    ["Sentetik Banka", 1],
    ["◐ Kısmi ödendi", 1],
  ]);

  const paidRow = page.getByTestId("debt-row-inst-paid");
  const paid = await badgeTexts(paidRow);
  expect(paid).toContain("Taksit");
  expect(paid).toContain("Kredi / Taksit");
  expect(paid).toContain("✓ Bu ay ödendi");
  await expect(paidRow).toHaveAttribute("data-debt-state", "paid_this_month");
  await expectVisibleBadges(paidRow, [
    ["Taksit", 1],
    ["Kredi / Taksit", 1],
    ["✓ Bu ay ödendi", 1],
  ]);

  const loanRow = page.getByTestId("debt-row-loan-open");
  const loan = await badgeTexts(loanRow);
  expect(loan).toContain("Kredi");
  expect(loan).toContain("Kredi / Taksit");
  expect(loan).toContain("Örnek Kurum");
  await expectVisibleBadges(loanRow, [
    ["Kredi", 1],
    ["Kredi / Taksit", 1],
    ["Örnek Kurum", 1],
  ]);

  const otherRow = page.getByTestId("debt-row-other-custom");
  const other = await badgeTexts(otherRow);
  expect(other).toContain("Diğer");
  expect(other.filter((text) => text === "Diğer"), other.join(" | ")).toHaveLength(2);
  await expectVisibleBadges(otherRow, [["Diğer", 2]]);

  await expect(implicitRow).toContainText("1.111,11");
  await expectInstallmentsVisible(page);
  await expectAmountFields(page, false);

  for (const theme of THEMES) {
    await paintTheme(page, theme);
    await expectVisibleBadges(page.getByTestId("debt-row-cc-partial"), [["◐ Kısmi ödendi", 1]]);
    const measured = await measurePartialBadge(page);
    console.log(`CONTRAST ${viewport?.width} ${theme.id} ${JSON.stringify(measured)}`);
    expect(measured.fontPx).toBeGreaterThanOrEqual(11);
    expect(measured.fontPx).toBeLessThan(18);
    expect(measured.ratio, JSON.stringify(measured)).toBeGreaterThanOrEqual(4.5);
    await expectDebtLayout(page);
  }

  const privacyToggle = page.getByTestId("privacy-toggle-button");
  await privacyToggle.click();
  await expect(privacyToggle).toHaveAttribute("aria-pressed", "true");
  const leaked = await page.getByTestId("debt-section").evaluate((section, amounts) => {
    const labels = Array.from(section.querySelectorAll("[aria-label]")).map(
      (node) => node.getAttribute("aria-label") ?? "",
    );
    const blob = `${section.textContent ?? ""}\n${labels.join("\n")}`;
    return amounts.filter((amount) => blob.includes(amount));
  }, [...AMOUNTS]);
  expect(leaked).toEqual([]);
  await expectAmountFields(page, true);

  await privacyToggle.click();
  await expect(privacyToggle).toHaveAttribute("aria-pressed", "false");
  await expectInstallmentsVisible(page);
  await expectAmountFields(page, false);
});
