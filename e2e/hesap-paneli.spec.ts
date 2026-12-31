import { expect, test, type Locator, type Page } from "@playwright/test";

const SHOT_DIR = ".work/hesap-paneli";

function buildSeedState(todayIso: string, withBigDeposit = false) {
  const month = todayIso.slice(0, 7);
  const startDate = new Date(`${todayIso}T00:00:00.000Z`);
  startDate.setUTCDate(startDate.getUTCDate() - 46);
  const maturityDate = new Date(startDate);
  maturityDate.setUTCDate(maturityDate.getUTCDate() + 92);
  const bigStart = new Date(`${todayIso}T00:00:00.000Z`);
  bigStart.setUTCDate(bigStart.getUTCDate() - 180);
  const bigEnd = new Date(bigStart);
  bigEnd.setUTCDate(bigEnd.getUTCDate() + 365);
  const tradeDate = new Date(`${todayIso}T00:00:00.000Z`);
  tradeDate.setUTCDate(tradeDate.getUTCDate() - 20);
  const iso = (d: Date) => d.toISOString().slice(0, 10);

  return {
    version: 1,
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate: "43.00",
    eurTryRate: "46.00",
    holdings: [
      {
        id: "h-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "1000",
        unitPrice: "500.00",
        averageCostTry: "400.00",
        costTry: "400000.00",
        marketValueTry: "500000.00",
        tradeDate: iso(tradeDate),
      },
    ],
    dividends: [],
    debts: [
      {
        id: "debt-1",
        title: "Kredi",
        kind: "loan",
        currency: "TRY",
        remainingAmount: "60000.00",
        includeInNetWorth: true,
        autoPayEnabled: false,
        autoPostToCashflow: false,
        processedMonths: [],
        status: "active",
      },
    ],
    includeDebtsInNetWorth: true,
    termDeposits: [
      {
        id: "td-k5",
        bankName: "Örnek Banka",
        currency: "TRY",
        principal: "100000.00",
        annualGrossRate: "40",
        withholdingTaxRate: "17.5",
        startDate: iso(startDate),
        maturityDate: iso(maturityDate),
        status: "active",
      },
      ...(withBigDeposit
        ? [{
            id: "td-big", bankName: "Uzun Vadeli Banka", currency: "TRY", principal: "1234567.89",
            annualGrossRate: "40", withholdingTaxRate: "17.5", startDate: iso(bigStart), maturityDate: iso(bigEnd), status: "active",
          }]
        : []),
    ],
    cashflows: [
      {
        id: "cf-inc",
        flowType: "FIXED_INCOME",
        category: "SALARY",
        amount: "45000.00",
        currency: "TRY",
        flowDate: `${month}-05`,
        isRecurring: false,
        note: "Maaş",
      },
      {
        id: "cf-exp",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "19250.50",
        currency: "TRY",
        flowDate: `${month}-10`,
        isRecurring: false,
        note: "Harcama",
      },
    ],
    recurringTemplates: [],
    fireSettings: {
      annualExpense: "420000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
    besSettings: {
      tenureYears: "4",
      isRetired: false,
      annualGrossMinimumWage: "396360",
    },
    customCashflowCategories: [],
    netWorthSnapshots: [],
    quickEntries: [],
  };
}

async function setupRoutesAndSeed(page: Page, theme: "light" | "dark", withBigDeposit = false) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const d1 = new Date(`${todayIso}T00:00:00.000Z`);
  d1.setUTCDate(d1.getUTCDate() - 20);
  const d1Iso = d1.toISOString().slice(0, 10);

  await page.route("**/api/market-prices**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/market-prices" && u.search === "") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          fx: { usdTry: "43.00", eurTry: "46.00", asOf: `${todayIso}T10:00:00.000Z` },
          assets: [{ symbol: "THYAO.IS", price: "500.00", currency: "TRY", prevClose: "490.00" }],
          updatedAt: `${todayIso}T10:00:00.000Z`,
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        found: true,
        points: [
          { time: d1Iso, open: 100, high: 100, low: 100, close: 100, value: 100 },
          { time: todayIso, open: 105, high: 105, low: 105, close: 105, value: 105 },
        ],
        changes: {},
      }),
    });
  });

  const seed = buildSeedState(todayIso, withBigDeposit);
  await page.addInitScript(
    ({ stateJson, themeAttr }) => {
      window.localStorage.setItem("kendi_rotan_state_v1", stateJson);
      window.localStorage.setItem("kendi_rotan_theme", themeAttr);
      window.localStorage.removeItem("kendi_rotan_active_tab");
    },
    { stateJson: JSON.stringify(seed), themeAttr: theme },
  );
}

async function assertTouchAndNoOverflow(page: Page, btn: Locator) {
  const box = await btn.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(48);
  expect(box!.height).toBeGreaterThanOrEqual(48);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
}

async function measureBadgeContrastAndSize(page: Page, btnTestId: string) {
  const metrics = await page.getByTestId(btnTestId).evaluate((btn) => {
    const badge = btn.querySelector(".kr-info-badge") as HTMLElement | null;
    if (!badge) return null;
    const cs = getComputedStyle(badge);
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    const toRgba = (s: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = s;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    let bg = [255, 255, 255];
    const chain: HTMLElement[] = [];
    for (let el: HTMLElement | null = badge; el; el = el.parentElement) chain.unshift(el);
    for (const el of chain) {
      const c = toRgba(getComputedStyle(el).backgroundColor);
      const a = c[3];
      if (a > 0) bg = [c[0] * a + bg[0] * (1 - a), c[1] * a + bg[1] * (1 - a), c[2] * a + bg[2] * (1 - a)];
    }
    const fg = toRgba(cs.color);
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return { width: badge.getBoundingClientRect().width, height: badge.getBoundingClientRect().height, ratio, color: cs.color, bg: cs.backgroundColor };
  });
  expect(metrics).not.toBeNull();
  expect(metrics!.width).toBeCloseTo(28, 0);
  expect(metrics!.height).toBeCloseTo(28, 0);
  expect(metrics!.ratio, `${btnTestId} color=${metrics!.color} bg=${metrics!.bg}`).toBeGreaterThanOrEqual(4.5);
}

async function openSettledAndShot(page: Page, btn: Locator, sheetTestId: string, shotPath?: string) {
  await assertTouchAndNoOverflow(page, btn);
  await btn.click();
  const sheet = page.getByTestId(sheetTestId);
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(240);
  await assertPanelRowsNoOverlap(page, sheetTestId);
  if (shotPath) await page.screenshot({ path: shotPath });
  return sheet;
}

async function assertPanelRowsNoOverlap(page: Page, sheetTestId: string) {
  const issues = await page.getByTestId(sheetTestId).evaluate((dialog) => {
    const dRect = dialog.getBoundingClientRect();
    const textRects = (el: Element) => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width > 0 && r.height > 0) rects.push(r);
        }
      }
      return rects;
    };
    const problems: string[] = [];
    for (const row of dialog.querySelectorAll(".kr-exp-row")) {
      const dtEl = row.querySelector(".kr-exp-dt");
      const ddEl = row.querySelector(".kr-exp-dd");
      if (!dtEl || !ddEl) continue;
      const dtRects = textRects(dtEl);
      const ddRects = textRects(ddEl);
      for (const a of dtRects) {
        if (a.left < dRect.left - 1 || a.right > dRect.right + 1) problems.push(`dt-out:${a.left.toFixed(1)},${a.right.toFixed(1)}`);
        for (const b of ddRects) {
          if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) {
            problems.push(`text-overlap:${a.right.toFixed(1)}>${b.left.toFixed(1)}`);
          }
        }
      }
      for (const b of ddRects) {
        if (b.left < dRect.left - 1 || b.right > dRect.right + 1) problems.push(`dd-out:${b.left.toFixed(1)},${b.right.toFixed(1)}`);
      }
    }
    return problems;
  });
  expect(issues, `Panel satır metin taşma/çakışma: ${issues.join(", ")}`).toEqual([]);
}

async function openAndVerifyCloseWays(page: Page, btn: Locator, sheetTestId: string) {
  await assertTouchAndNoOverflow(page, btn);
  await btn.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByTestId(sheetTestId);
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(sheet).toBeVisible();
  await page.getByTestId(`${sheetTestId}-close`).click();
  await expect(sheet).toBeHidden();
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(sheet).toBeVisible();
  await page.getByTestId(`${sheetTestId}-backdrop`).click({ position: { x: 5, y: 5 } });
  await expect(sheet).toBeHidden();
}

for (const vp of [
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`K12/T1/T7/T9: ${vp.name}px ${theme} temada 5 panel, kontrast, kapatma ve görüntüler`, async ({ page }, testInfo) => {
      test.skip(vp.name === "390" && testInfo.project.name.includes("desktop"), "Masaüstü projesinde 390px atlanır");
      test.skip(vp.name === "1440" && testInfo.project.name.includes("mobile"), "Mobil projesinde 1440px atlanır");

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await setupRoutesAndSeed(page, theme);
      await page.goto("/");

      await expect(page.getByTestId("financial-xray-card")).toBeVisible();
      await measureBadgeContrastAndSize(page, "xray-net-worth-info-btn");
      await measureBadgeContrastAndSize(page, "compass-fire-info-btn");
      if (vp.name === "390") {
        await page.getByTestId("financial-xray-card").scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOT_DIR}/buttons-${theme}.png` });
      }

      const cardNetWorth = (await page.locator('[data-testid="financial-xray-card"] .kr-hero-balance').innerText()).trim();
      const cardSavingsPct = (await page.getByTestId("financial-xray-card").innerText()).match(/[-]?%[\d.,]+/)?.[0] ?? "";
      const cardCompassPct = (await page.locator('[data-testid="overview-compass-card"] .kr-gauge-value').innerText()).trim();
      const cardCompassRunway = (await page.getByTestId("overview-compass-card").innerText()).match(/\d+\s+Yıl\s+\d+\s+Ay/)?.[0] ?? "";

      const p1Btn = page.getByTestId("xray-net-worth-info-btn");
      await openAndVerifyCloseWays(page, p1Btn, "explanation-sheet-netWorth");
      const s1 = await openSettledAndShot(page, p1Btn, "explanation-sheet-netWorth", `${SHOT_DIR}/${vp.name}-${theme}-p1.png`);
      await expect(s1).toContainText("544.158,90");
      await expect(s1).toContainText(cardNetWorth);
      await page.keyboard.press("Escape");

      const s2a = await openSettledAndShot(page, page.getByTestId("xray-savings-rate-info-btn"), "explanation-sheet-savingsRate", vp.name === "390" ? `${SHOT_DIR}/390-${theme}-p2.png` : undefined);
      await expect(s2a).toContainText("%57,22");
      expect(cardSavingsPct).toBeTruthy();
      await expect(s2a).toContainText(cardSavingsPct);
      await page.keyboard.press("Escape");

      const s3 = await openSettledAndShot(page, page.getByTestId("compass-fire-info-btn"), "explanation-sheet-fireGoal", vp.name === "390" ? `${SHOT_DIR}/390-${theme}-p3.png` : undefined);
      await expect(s3).toContainText("18 Yıl 7 Ay");
      await expect(s3).toContainText(cardCompassPct);
      expect(cardCompassRunway).toBeTruthy();
      await expect(s3).toContainText(cardCompassRunway);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: /Varlıklarım/i }).first().click();
      await measureBadgeContrastAndSize(page, "term-deposit-info-btn-td-k5");
      const cardTdValue = (await page.getByTestId("term-deposit-row-td-k5").innerText()).match(/[\d.]+,\d{2}\s*TL/)?.[0] ?? "";
      const s5 = await openSettledAndShot(page, page.getByTestId("term-deposit-info-btn-td-k5"), "explanation-sheet-termDeposit", vp.name === "390" ? `${SHOT_DIR}/390-${theme}-p5.png` : undefined);
      await expect(s5).toContainText("104.158,90");
      expect(cardTdValue).toBeTruthy();
      await expect(s5).toContainText(cardTdValue);
      await page.keyboard.press("Escape");

      const p4Btn = page.getByTestId("benchmark-info-btn");
      await expect(p4Btn).toBeVisible();
      const s4 = await openSettledAndShot(page, p4Btn, "explanation-sheet-benchmark", vp.name === "390" || theme === "light" ? `${SHOT_DIR}/${vp.name}-${theme}-p4.png` : undefined);
      const portPct = await page.getByTestId("benchmark-portfolio-pct").innerText();
      const benchPct = await page.getByTestId("benchmark-target-pct").innerText();
      const alphaPct = await page.getByTestId("benchmark-alpha-pct").innerText();
      for (const txt of [portPct, benchPct, alphaPct]) {
        const pctToken = txt.match(/[-]?%[\d.,]+/)?.[0];
        expect(pctToken).toBeTruthy();
        await expect(s4).toContainText(pctToken!);
      }
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: /Bütçe/i }).first().click();
      const s2b = await openSettledAndShot(page, page.getByTestId("budget-savings-info-btn"), "explanation-sheet-savingsRate");
      await expect(s2b).toContainText("%57,22");
      await page.keyboard.press("Escape");
    });
  }
}

for (const width of [360, 412] as const) {
  test(`T8/T11: ${width}px genişlikte 5 panel açılır, etiket-tutar çakışmaz ve taşmaz`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.includes("desktop"), "Masaüstü projesinde 360/412px atlanır");
    await page.setViewportSize({ width, height: 820 });
    await setupRoutesAndSeed(page, "light", true);
    await page.goto("/");

    for (const [btnId, sheetId] of [
      ["xray-net-worth-info-btn", "explanation-sheet-netWorth"],
      ["xray-savings-rate-info-btn", "explanation-sheet-savingsRate"],
      ["compass-fire-info-btn", "explanation-sheet-fireGoal"],
    ] as const) {
      await openSettledAndShot(page, page.getByTestId(btnId), sheetId);
      await page.keyboard.press("Escape");
    }
    await page.getByRole("button", { name: /Varlıklarım/i }).first().click();
    await openSettledAndShot(page, page.getByTestId("term-deposit-info-btn-td-k5"), "explanation-sheet-termDeposit");
    await page.keyboard.press("Escape");
    const bigSheet = await openSettledAndShot(page, page.getByTestId("term-deposit-info-btn-td-big"), "explanation-sheet-termDeposit");
    await expect(bigSheet).toContainText("1.234.567,89");
    await expect(bigSheet).toContainText("180/365 gün");
    await page.keyboard.press("Escape");
    await openSettledAndShot(page, page.getByTestId("benchmark-info-btn"), "explanation-sheet-benchmark");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Bütçe/i }).first().click();
    await openSettledAndShot(page, page.getByTestId("budget-savings-info-btn"), "explanation-sheet-savingsRate");
    await page.keyboard.press("Escape");
  });
}
