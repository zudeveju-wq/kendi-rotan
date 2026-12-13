import { expect, test, type Locator, type Page } from "@playwright/test";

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
  test.setTimeout(180_000);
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
  await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();
  await openBudget(page);

  const implicit = await badgeTexts(page.getByTestId("debt-row-cc-implicit"));
  expect(implicit.filter((text) => text === "Kredi Kartı"), implicit.join(" | ")).toHaveLength(1);
  expect(implicit).toContain("Sentetik Banka");
  expect(implicit).toContain("Bugün son gün");

  const explicit = await badgeTexts(page.getByTestId("debt-row-cc-explicit"));
  expect(explicit.filter((text) => text === "Kredi Kartı"), explicit.join(" | ")).toHaveLength(1);
  expect(explicit).toContain("2 gün kaldı");
  await expect(page.getByTestId("debt-row-cc-explicit")).toHaveAttribute("data-debt-state", "due_soon");

  const food = await badgeTexts(page.getByTestId("debt-row-cc-food"));
  expect(food).toContain("Kredi Kartı");
  expect(food).toContain("Gıda");
  expect(food.filter((text) => text === "Kredi Kartı"), food.join(" | ")).toHaveLength(1);
  await expect(page.getByTestId("debt-row-cc-food")).toHaveAttribute("data-debt-state", "auto_scheduled");

  const custom = await badgeTexts(page.getByTestId("debt-row-cc-custom"));
  expect(custom.filter((text) => text === "Kredi Kartı"), custom.join(" | ")).toHaveLength(2);

  const partial = await badgeTexts(page.getByTestId("debt-row-cc-partial"));
  expect(partial.filter((text) => text === "Kredi Kartı")).toHaveLength(1);
  expect(partial).toContain("Sentetik Banka");
  expect(partial).toContain("◐ Kısmi ödendi");
  await expect(page.getByTestId("debt-row-cc-partial")).toHaveAttribute("data-debt-state", "partial");

  const paid = await badgeTexts(page.getByTestId("debt-row-inst-paid"));
  expect(paid).toContain("Taksit");
  expect(paid).toContain("Kredi / Taksit");
  expect(paid).toContain("✓ Bu ay ödendi");
  await expect(page.getByTestId("debt-row-inst-paid")).toHaveAttribute("data-debt-state", "paid_this_month");

  const loan = await badgeTexts(page.getByTestId("debt-row-loan-open"));
  expect(loan).toContain("Kredi");
  expect(loan).toContain("Kredi / Taksit");
  expect(loan).toContain("Örnek Kurum");

  const other = await badgeTexts(page.getByTestId("debt-row-other-custom"));
  expect(other).toContain("Diğer");
  expect(other.filter((text) => text === "Diğer"), other.join(" | ")).toHaveLength(2);

  await expect(page.getByTestId("debt-row-cc-implicit")).toContainText("1.111,11");

  for (const theme of THEMES) {
    await paintTheme(page, theme);
    const measured = await measurePartialBadge(page);
    console.log(`CONTRAST ${viewport?.width} ${theme.id} ${JSON.stringify(measured)}`);
    expect(measured.fontPx).toBeGreaterThanOrEqual(11);
    expect(measured.fontPx).toBeLessThan(18);
    expect(measured.ratio, JSON.stringify(measured)).toBeGreaterThanOrEqual(4.5);
    await expectDebtLayout(page);
  }

  await page.getByTestId("privacy-toggle-button").click();
  const leaked = await page.getByTestId("debt-section").evaluate((section, amounts) => {
    const labels = Array.from(section.querySelectorAll("[aria-label]")).map(
      (node) => node.getAttribute("aria-label") ?? "",
    );
    const blob = `${section.textContent ?? ""}\n${labels.join("\n")}`;
    return amounts.filter((amount) => blob.includes(amount));
  }, [...AMOUNTS]);
  expect(leaked).toEqual([]);
  await expect(page.getByTestId("debt-row-cc-partial").locator("[aria-label='Gizli tutar']").first()).toBeVisible();
});

async function expectDebtLayout(page: Page) {
  const layout = await page.getByTestId("debt-section").evaluate((section) => {
    const badButtons: Array<{ text: string; w: number; h: number }> = [];
    for (const button of Array.from(section.querySelectorAll("button"))) {
      const style = getComputedStyle(button);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const box = button.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.width < 48 || box.height < 48) {
        badButtons.push({ text: (button.textContent ?? "").trim().slice(0, 40), w: box.width, h: box.height });
      }
    }
    const rows = Array.from(section.querySelectorAll("li[data-testid^='debt-row-']"));
    const tabular = rows.every((row) =>
      Array.from(row.querySelectorAll(".kr-tabular")).every((node) =>
        getComputedStyle(node).fontVariantNumeric.includes("tabular-nums"),
      ),
    );
    const rowOverflow = rows.some((row) => row.scrollWidth - row.clientWidth > 1);
    return {
      badButtons,
      tabular,
      rowOverflow,
      sectionOverflow: section.scrollWidth - section.clientWidth > 1,
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(layout.badButtons).toEqual([]);
  expect(layout.tabular).toBe(true);
  expect(layout.rowOverflow).toBe(false);
  expect(layout.sectionOverflow).toBe(false);
  expect(layout.docOverflow).toBeLessThanOrEqual(1);
}

async function measurePartialBadge(page: Page) {
  const badge = page.getByTestId("debt-row-cc-partial").locator("span.rounded-full", { hasText: "Kısmi ödendi" });
  await badge.scrollIntoViewIfNeeded();
  return badge.evaluate((el) => {
    function readColor(cssColor: string) {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return { r: 0, g: 0, b: 0, a: 0 };
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0, 0, 0, 0)";
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const data = ctx.getImageData(0, 0, 1, 1).data;
      return { r: data[0] ?? 0, g: data[1] ?? 0, b: data[2] ?? 0, a: data[3] ?? 0 };
    }
    function over(
      src: { r: number; g: number; b: number; a: number },
      dst: { r: number; g: number; b: number; a: number },
    ) {
      const a = src.a / 255;
      const da = dst.a / 255;
      const outA = a + da * (1 - a);
      if (outA === 0) return { r: 0, g: 0, b: 0, a: 0 };
      const mix = (sc: number, dc: number) => Math.round((sc * a + dc * da * (1 - a)) / outA);
      return { r: mix(src.r, dst.r), g: mix(src.g, dst.g), b: mix(src.b, dst.b), a: Math.round(outA * 255) };
    }
    function channel(value: number) {
      const s = value / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }
    function contrast(fg: { r: number; g: number; b: number }, bg: { r: number; g: number; b: number }) {
      const l1 = 0.2126 * channel(fg.r) + 0.7152 * channel(fg.g) + 0.0722 * channel(fg.b);
      const l2 = 0.2126 * channel(bg.r) + 0.7152 * channel(bg.g) + 0.0722 * channel(bg.b);
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      return (lighter + 0.05) / (darker + 0.05);
    }
    function stackBehind(node: Element) {
      const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
      let parent = node.parentElement;
      while (parent) {
        layers.push(readColor(getComputedStyle(parent).backgroundColor));
        parent = parent.parentElement;
      }
      let acc = { r: 0, g: 0, b: 0, a: 255 };
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        const layer = layers[index];
        if (layer) acc = over(layer, acc);
      }
      return acc;
    }
    const behind = stackBehind(el);
    const fg = readColor(getComputedStyle(el).color);
    const bg = readColor(getComputedStyle(el).backgroundColor);
    const composited = over(bg, behind);
    const card = el.closest("li");
    const cardBg = card ? readColor(getComputedStyle(card).backgroundColor) : behind;
    const pageBg = readColor(getComputedStyle(document.documentElement).backgroundColor);
    return {
      ratio: contrast(fg, composited),
      fontPx: Number.parseFloat(getComputedStyle(el).fontSize),
      fg,
      bg,
      composited,
      cardBg,
      pageBg,
      cardAlpha: cardBg.a,
    };
  });
}
