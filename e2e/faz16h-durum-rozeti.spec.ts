import { expect, test } from "@playwright/test";
import {
  assertCleanPage,
  bootApp,
  expectNoHorizontalOverflow,
  installSimulationMocks,
  watchPage,
} from "./full-app-simulation.support";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }, info) => {
  watchPage(page, info);
  await installSimulationMocks(page);
});

test.afterEach(async ({}, info) => {
  assertCleanPage(info);
});

test("durum rozeti tasma yapmaz ve yenileme hedefi 48px kalir", async ({ page }) => {
  await bootApp(page);
  const status = page.getByTestId("market-sync-status").first();
  const refresh = page.getByTestId("refresh-market-prices-button").first();
  await expect(status).toBeVisible();
  await expect(status).toHaveText(/^(Canlı|Piyasa Kapalı|Önbellek|Çevrimdışı) · \d{2}:\d{2}$/);
  await expect(refresh).toBeVisible();

  const box = await refresh.boundingBox();
  expect(box, "yenileme dugmesi olculmedi").not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(48);
  expect(box!.height).toBeGreaterThanOrEqual(48);

  const inside = await status.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= document.documentElement.clientWidth + 1;
  });
  expect(inside).toBe(true);
  await expectNoHorizontalOverflow(page);
});
