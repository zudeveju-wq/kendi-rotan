import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  assertCleanPage,
  bootApp,
  expectNoHorizontalOverflow,
  installSimulationMocks,
  openTab,
  watchPage,
} from "./full-app-simulation.support";

const THEMES = [
  { name: "Koyu tema", attr: "dark" },
  { name: "Sıcak açık tema", attr: "light" },
] as const;

const STEP_TITLES = [
  "Banka Şifresi Yok, Tam Kontrol",
  "Sıfır Bilgi (Zero-Knowledge) Güvenlik & Kurtarma Anahtarı",
  "Canlı Akış, Piyasa Durumları ve Gizlilik Modu",
  "Gerçek Maliyet Mührü ve FIRE Yolculuğu",
  "Telefona Uygulama Gibi Kurun (PWA)",
];

async function expectHelpTarget(page: Page) {
  const trigger = page.getByTestId("how-to-use-trigger");
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-label", "Nasıl Kullanılır?");
  const box = await trigger.boundingBox();
  expect(box, "Nasıl Kullanılır düğmesi ölçülemedi").not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(48);
  expect(box!.height).toBeGreaterThanOrEqual(48);
  return trigger;
}

test.beforeEach(async ({ page }, info) => {
  watchPage(page, info);
  await installSimulationMocks(page);
});

test.afterEach(async ({}, info) => {
  assertCleanPage(info);
});

test("Nasıl Kullanılır tetikleyicisi, 48px hedef, kontrast ve kapanış", async ({ page }) => {
  await bootApp(page);

  for (const theme of THEMES) {
    await page.getByRole("radio", { name: theme.name }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.attr);

    await openTab(page, "Portföy");
    const trigger = await expectHelpTarget(page);
    await trigger.click();

    const dialog = page.getByTestId("how-to-use-modal");
    await expect(dialog).toBeVisible();
    await expect.poll(async () =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('[data-testid="how-to-use-modal"]');
        return el ? getComputedStyle(el).opacity : "missing";
      }),
    ).toBe("1");
    for (const title of STEP_TITLES) {
      await expect(dialog.getByRole("heading", { name: title })).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);

    const results = await new AxeBuilder({ page })
      .include('[data-testid="how-to-use-modal"]')
      .withTags(["wcag2aa"])
      .analyze();
    const contrast = results.violations.filter((item) => item.id === "color-contrast");
    expect(contrast, `${theme.attr} kontrast: ${JSON.stringify(contrast)}`).toHaveLength(0);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await trigger.click();
    await page.getByTestId("how-to-use-close").click();
    await expect(dialog).toBeHidden();
  }
});
