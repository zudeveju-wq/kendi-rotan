import { expect, test, type Page } from "@playwright/test";

const THEMES = [
  { id: "dark", name: "Koyu tema", attr: "dark" },
  { id: "light", name: "Sıcak açık tema", attr: "light" },
  { id: "system", name: "Sistem teması", attr: "dark" },
] as const;

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function prevMonthIso(today: Date): string {
  const d = new Date(today.getFullYear(), today.getMonth() - 1, 15);
  return isoDate(d);
}

function syntheticState(today: Date) {
  const todayIso = isoDate(today);
  const ym = todayIso.slice(0, 7);
  const prevIso = prevMonthIso(today);
  return {
    version: 1,
    deviceId: "22222222-2222-4222-8222-222222222222",
    vaultVersion: 1,
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [],
    netWorthSnapshots: [],
    customCashflowCategories: [],
    cashflows: [
      {
        id: `debt-pay:cc-p32:${ym}`,
        flowType: "VARIABLE_EXPENSE",
        category: "CREDIT_CARD",
        amount: "250.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Sentetik Kart",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
      {
        id: "cf-exp-food",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "600.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Market",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
      {
        id: "cf-exp-housing",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "300.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Aidat",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
      {
        id: "cf-exp-other",
        flowType: "VARIABLE_EXPENSE",
        category: "OTHER_EXPENSE",
        amount: "90.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Diger",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
      {
        id: "cf-exp-health",
        flowType: "VARIABLE_EXPENSE",
        category: "HEALTH",
        amount: "10.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Eczane",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
      {
        id: "cf-inc-salary",
        flowType: "INCOME",
        category: "SALARY",
        amount: "8000.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Maas",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
      {
        id: "cf-inc-div",
        flowType: "INCOME",
        category: "DIVIDEND",
        amount: "2000.00",
        currency: "TRY",
        flowDate: todayIso,
        isRecurring: false,
        note: "Temettu",
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
      {
        id: "cf-prev-inc",
        flowType: "INCOME",
        category: "SALARY",
        amount: "1000.00",
        currency: "TRY",
        flowDate: prevIso,
        isRecurring: false,
        note: "Onceki ay",
        updatedAt: "2026-11-15T00:00:00.000Z",
      },
      {
        id: "cf-prev-exp",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "2500.00",
        currency: "TRY",
        flowDate: prevIso,
        isRecurring: false,
        note: "Onceki ay gider",
        updatedAt: "2026-11-15T00:00:00.000Z",
      },
    ],
    debts: [
      {
        id: "cc-p32",
        title: "Sentetik Kart",
        kind: "credit_card",
        currency: "TRY",
        remainingAmount: "750.00",
        includeInNetWorth: true,
        autoPayEnabled: false,
        autoPostToCashflow: false,
        processedMonths: [ym],
        status: "active",
        dueDay: 20,
        updatedAt: "2026-12-13T00:00:00.000Z",
      },
    ],
  };
}

async function openBudget(page: Page) {
  await page.getByRole("button", { name: "Bütçe & Hedef", exact: true }).click();
  await expect(page.getByTestId("debt-row-cc-p32")).toBeVisible();
}

async function paintTheme(page: Page, theme: (typeof THEMES)[number]) {
  if (theme.id === "system") {
    await page.emulateMedia({ colorScheme: "dark" });
  }
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  await page.getByRole("radio", { name: theme.name }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme.attr);
  await openBudget(page);
}

async function measureProgressAndText(page: Page) {
  return page.getByTestId("debt-partial-progress-cc-p32").evaluate((wrap) => {
    function readColor(cssColor: string) {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return { r: 0, g: 0, b: 0, a: 0 };
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return { r: d[0] ?? 0, g: d[1] ?? 0, b: d[2] ?? 0, a: d[3] ?? 0 };
    }
    function lum(c: { r: number; g: number; b: number }) {
      const ch = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
    }
    function contrast(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) {
      const l1 = lum(a);
      const l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    const bar = wrap.querySelector<HTMLElement>('[role="progressbar"]');
    const fill = bar?.firstElementChild as HTMLElement | null;
    const textEl = wrap.querySelector<HTMLElement>("p");
    const barBox = bar?.getBoundingClientRect();
    const fillBox = fill?.getBoundingClientRect();
    const fillBg = fill ? readColor(getComputedStyle(fill).backgroundColor) : { r: 0, g: 0, b: 0, a: 0 };
    const trackBg = bar ? readColor(getComputedStyle(bar).backgroundColor) : { r: 0, g: 0, b: 0, a: 0 };
    const textFg = textEl ? readColor(getComputedStyle(textEl).color) : { r: 0, g: 0, b: 0, a: 0 };
    const card = wrap.closest("li");
    const cardBg = card ? readColor(getComputedStyle(card).backgroundColor) : { r: 0, g: 0, b: 0, a: 255 };
    return {
      barH: barBox?.height ?? 0,
      fillRatio: barBox && barBox.width > 0 && fillBox ? fillBox.width / barBox.width : 0,
      barContrast: contrast(fillBg, trackBg),
      textContrast: contrast(textFg, cardBg),
      valuetext: bar?.getAttribute("aria-valuetext") ?? null,
    };
  });
}

async function expectCategoryBarRatio(
  catCard: ReturnType<Page["getByTestId"]>,
  category: string,
  expectedRatio: number,
) {
  const row = catCard.locator(`[data-category="${category}"]`);
  await expect(row).toBeVisible();
  const measured = await row.evaluate((li) => {
    const fill = li.querySelector<HTMLElement>("div.h-full");
    const track = fill?.parentElement ?? null;
    const fillBox = fill?.getBoundingClientRect();
    const trackBox = track?.getBoundingClientRect();
    return {
      styleWidth: fill?.style.width ?? "",
      fillH: fillBox?.height ?? 0,
      trackW: trackBox?.width ?? 0,
      fillW: fillBox?.width ?? 0,
    };
  });
  expect(measured.fillH, `${category} height`).toBeGreaterThan(0);
  expect(measured.trackW, `${category} trackW`).toBeGreaterThan(0);
  const actualRatio = measured.fillW / measured.trackW;
  const tol = Math.max(0.005, 1.5 / measured.trackW);
  expect(
    Math.abs(actualRatio - expectedRatio),
    `${category} ratio=${actualRatio} expected=${expectedRatio} measured=${JSON.stringify(measured)}`,
  ).toBeLessThanOrEqual(tol);
}

test("Paket 3.2: kısmi ödeme çubuğu, kategori oranları ve nakit akışı gizlilik modu", async ({ page }) => {
  test.setTimeout(30_000);
  const today = new Date();
  const prevYm = prevMonthIso(today).slice(0, 7);
  await page.addInitScript((raw) => {
    if (window.sessionStorage.getItem("__p32_init") === "1") return;
    window.sessionStorage.setItem("__p32_init", "1");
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

  for (const theme of THEMES) {
    await paintTheme(page, theme);
    const measured = await measureProgressAndText(page);
    expect(measured.barH, JSON.stringify({ theme: theme.id, measured })).toBeGreaterThanOrEqual(5.5);
    expect(measured.barH).toBeLessThanOrEqual(6.5);
    expect(measured.fillRatio).toBeGreaterThan(0.23);
    expect(measured.fillRatio).toBeLessThan(0.27);
    expect(measured.valuetext).toBe("%25 ödendi");
    expect(measured.barContrast, JSON.stringify({ theme: theme.id, measured })).toBeGreaterThanOrEqual(3);
    expect(measured.textContrast, JSON.stringify({ theme: theme.id, measured })).toBeGreaterThanOrEqual(4.5);

    const docOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(docOverflow).toBeLessThanOrEqual(1);
  }

  // Kategori Dağılımı: Giderler ve Gelirler (gerçek piksel dolgu/kapsayıcı oranı, pozitif yükseklik)
  const catCard = page.getByTestId("cashflow-category-breakdown-card");
  await expectCategoryBarRatio(catCard, "FOOD", 0.48);
  await expectCategoryBarRatio(catCard, "HOUSING", 0.24);
  await expectCategoryBarRatio(catCard, "OTHER_EXPENSE", 0.072);
  await expectCategoryBarRatio(catCard, "HEALTH", 0.008);

  await catCard.getByRole("button", { name: "Gelirler" }).click();
  await expectCategoryBarRatio(catCard, "SALARY", 0.8);
  await expectCategoryBarRatio(catCard, "DIVIDEND", 0.2);
  await catCard.getByRole("button", { name: "Giderler" }).click();

  // Normal modda nakit akışı grafiği görünür
  const chartCard = page.getByTestId("cashflow-bar-chart-card");
  await expect(chartCard.locator("svg")).toBeVisible();
  await expect(chartCard.getByTestId("cashflow-net-trend-line")).toBeVisible();

  // Gizlilik modunu aç
  const toggle = page.getByTestId("privacy-toggle-button");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  // Kısmi ödeme çubuğu ve oran DOM'dan çıktı, rozet ve 2 MaskedAmount ayrı doğrulandı
  const partialRow = page.getByTestId("debt-row-cc-p32");
  await expect(partialRow.locator('[role="progressbar"]')).toHaveCount(0);
  await expect(partialRow).not.toContainText("%25");
  await expect(partialRow).toContainText("◐ Kısmi ödendi");
  const maskedAmounts = partialRow.locator('[data-privacy-masked="true"]');
  await expect(maskedAmounts).toHaveCount(2);
  await expect(maskedAmounts.nth(0)).toHaveText("****");
  await expect(maskedAmounts.nth(0)).toHaveAttribute("aria-label", "Gizli tutar");
  await expect(maskedAmounts.nth(1)).toHaveText("****");
  await expect(maskedAmounts.nth(1)).toHaveAttribute("aria-label", "Gizli tutar");

  // Kategori çubukları gizlide de gerçek piksel oranını ve pozitif yüksekliğini korur
  await expectCategoryBarRatio(catCard, "FOOD", 0.48);
  await expectCategoryBarRatio(catCard, "HEALTH", 0.008);
  await catCard.getByRole("button", { name: "Gelirler" }).click();
  await expectCategoryBarRatio(catCard, "SALARY", 0.8);
  await expectCategoryBarRatio(catCard, "DIVIDEND", 0.2);
  await catCard.getByRole("button", { name: "Giderler" }).click();

  // Nakit akışı grafiği yerine açıklama var, SVG/nokta/eksen yok
  await expect(chartCard).toContainText("Grafik gizlilik modunda gizlendi.");
  await expect(chartCard.locator("svg")).toHaveCount(0);
  await expect(chartCard.locator('[data-testid^="cashflow-net-node-"]')).toHaveCount(0);
  await expect(chartCard.locator('[data-testid="cashflow-net-trend-line"]')).toHaveCount(0);

  // Gizlilik modunda mevcut ay seçici ile önceki aya geç, sonra F5 kalıcılığını doğrula
  await page.getByTestId("month-prev-btn").click();
  await expect(page.getByTestId("budget-month-picker")).toHaveValue(prevYm);
  await expect(chartCard).toContainText("Grafik gizlilik modunda gizlendi.");
  await expect(chartCard.locator("svg")).toHaveCount(0);

  // F5 sonrası kalıcılık
  await page.reload();
  await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
  await expect(page.getByTestId("privacy-toggle-button")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("debt-row-cc-p32").locator('[role="progressbar"]')).toHaveCount(0);
  await expect(page.getByTestId("cashflow-bar-chart-card")).toContainText("Grafik gizlilik modunda gizlendi.");
  await expect(page.getByTestId("cashflow-bar-chart-card").locator("svg")).toHaveCount(0);

  // Gizlilik modundayken önceki aya geç -> gizliliği kapat -> seçili ay ve gerçek grafik geri gelsin
  await page.getByTestId("month-prev-btn").click();
  await expect(page.getByTestId("budget-month-picker")).toHaveValue(prevYm);
  await page.getByTestId("privacy-toggle-button").click();
  await expect(page.getByTestId("privacy-toggle-button")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("budget-month-picker")).toHaveValue(prevYm);
  await expect(page.getByTestId("debt-row-cc-p32").locator('[role="progressbar"]')).toHaveCount(1);
  await expect(page.getByTestId("cashflow-bar-chart-card").locator("svg")).toBeVisible();
  await expect(page.getByTestId(`cashflow-month-group-${prevYm}`)).toBeVisible();
  await expect(page.getByTestId("cashflow-combo-selected-summary")).toContainText("1.000,00 TL");
  await expect(page.getByTestId("cashflow-combo-selected-summary")).toContainText("2.500,00 TL");
  await expect(page.getByTestId("cashflow-combo-selected-summary")).toContainText("-1.500,00 TL");
});
