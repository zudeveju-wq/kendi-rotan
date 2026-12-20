import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const SW_PATH = path.resolve(__dirname, "../public/sw.js");
const OLD_SW_FIXTURE_PATH = path.resolve(__dirname, "fixtures/sw-main-80a42fa.js");
const NO_STORE = "private, no-cache, no-store, max-age=0, must-revalidate";

type HtmlPhase = "old" | "new" | "third";

test.use({ serviceWorkers: "allow" });

function htmlLabelFor(phase: HtmlPhase): string {
  if (phase === "old") return "ESKI SURUM";
  if (phase === "new") return "YENI SURUM";
  return "UCUNCU SURUM";
}

async function waitForNewSwActivationInPage(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg) throw new Error("registration yok");
    const prevActive = reg.active;

    const waitForActivation = (worker: ServiceWorker) =>
      new Promise<void>((resolve, reject) => {
        if (worker.state === "activated") {
          resolve();
          return;
        }
        if (worker.state === "redundant") {
          reject(new Error("Yeni SW activated olmadan redundant oldu"));
          return;
        }
        const onStateChange = () => {
          if (worker.state === "activated") {
            worker.removeEventListener("statechange", onStateChange);
            resolve();
          } else if (worker.state === "redundant") {
            worker.removeEventListener("statechange", onStateChange);
            reject(new Error("Yeni SW activated olmadan redundant oldu"));
          }
        };
        worker.addEventListener("statechange", onStateChange);
      });

    const waitForCandidate = new Promise<ServiceWorker>((resolve) => {
      const pick = () => {
        const current = reg.installing || reg.waiting;
        if (current && current !== prevActive) {
          resolve(current);
          return true;
        }
        if (reg.active && reg.active !== prevActive) {
          resolve(reg.active);
          return true;
        }
        return false;
      };
      if (!pick()) {
        const onUpdateFound = () => {
          if (pick()) {
            reg.removeEventListener("updatefound", onUpdateFound);
          }
        };
        reg.addEventListener("updatefound", onUpdateFound);
      }
    });

    await reg.update();
    const nextWorker = await waitForCandidate;
    await waitForActivation(nextWorker);
    return Boolean(reg.active && reg.active !== prevActive);
  });
}

test.describe("KR-PWA-MOBIL-01 · T11 Donmus SW kurtarma yolu (Chromium)", () => {
  // Not: T11'de cevrimdisi adimi yoktur; duzenekte sw.js iki kaynaktan (fikstur + disk) gelir ve
  // reg.update() yonlendirilemez. K1=b (gezinme onbellege yazmaz) birim T3 ve A-3 E2E ile kanitlidir.
  test("eski SW donmasindan update() ile controllerchange kendiliginden tetiklenir ve yeni gezinme taze sayfayi verir", async ({
    context,
    page,
  }) => {
    const fixedSw = fs.readFileSync(SW_PATH, "utf8");
    const oldSw = fs.readFileSync(OLD_SW_FIXTURE_PATH, "utf8");

    let swPhase: "old" | "new" = "old";
    let htmlPhase: HtmlPhase = "old";
    let navCount = 0;
    let installCount = 0;

    await context.route("**/sw.js*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript; charset=utf-8",
        headers: { "Cache-Control": "no-cache, no-store, must-revalidate" },
        body: swPhase === "old" ? oldSw : fixedSw,
      });
    });

    await context.route(
      (url) => url.origin === "http://127.0.0.1:3100" && url.pathname === "/",
      async (route) => {
        const baseLabel = htmlLabelFor(htmlPhase);
        const isNav = (route.request().headers()["accept"] ?? "").includes("text/html");
        if (isNav) navCount += 1;
        else installCount += 1;
        const label = isNav ? baseLabel : `KURULUM ${baseLabel}`;
        await route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          headers: { "Cache-Control": NO_STORE },
          body: `<!doctype html><html lang="tr"><head><meta charset="utf-8"></head><body><h1 id="ver">${label}</h1></body></html>`,
        });
      },
    );

    // (i) Gercek main (80a42fa) SW kurulur ve / kabugunu KURULUM ESKI SURUM olarak onbellege alir
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#ver")).toHaveText("ESKI SURUM");

    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.register("/sw.js?v=eski1234", {
        updateViaCache: "none",
      });
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
            once: true,
          });
        });
      }
      return Boolean(reg.active);
    });

    // Sunucu yeni surume gecse de eski SW acik gezinmeyi kurulum onbelleginde (KURULUM ESKI SURUM) dondurur
    htmlPhase = "new";
    const frozenProbe = await context.newPage();
    await frozenProbe.goto("/", { waitUntil: "domcontentloaded" });
    await expect(frozenProbe.locator("#ver")).toHaveText("KURULUM ESKI SURUM");
    await frozenProbe.close();

    // (ii) & (iii) Ayni adreste duzeltilmis SW sunulur; yenileme olmadan controllerchange ve etkinlesme olculur (A-9)
    swPhase = "new";
    const result = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      if (!reg) return { controllerChanged: false, activeReplaced: false };
      const prevActive = reg.active;

      const waitControllerChange = new Promise<boolean>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(true), {
          once: true,
        });
      });

      const waitForActivation = (worker: ServiceWorker) =>
        new Promise<void>((resolve, reject) => {
          if (worker.state === "activated") {
            resolve();
            return;
          }
          if (worker.state === "redundant") {
            reject(new Error("Yeni SW activated olmadan redundant oldu"));
            return;
          }
          const onStateChange = () => {
            if (worker.state === "activated") {
              worker.removeEventListener("statechange", onStateChange);
              resolve();
            } else if (worker.state === "redundant") {
              worker.removeEventListener("statechange", onStateChange);
              reject(new Error("Yeni SW activated olmadan redundant oldu"));
            }
          };
          worker.addEventListener("statechange", onStateChange);
        });

      const waitForCandidate = new Promise<ServiceWorker>((resolve) => {
        const pick = () => {
          const current = reg.installing || reg.waiting;
          if (current && current !== prevActive) {
            resolve(current);
            return true;
          }
          if (reg.active && reg.active !== prevActive) {
            resolve(reg.active);
            return true;
          }
          return false;
        };
        if (!pick()) {
          const onUpdateFound = () => {
            if (pick()) {
              reg.removeEventListener("updatefound", onUpdateFound);
            }
          };
          reg.addEventListener("updatefound", onUpdateFound);
        }
      });

      await reg.update();
      const nextWorker = await waitForCandidate;
      await waitForActivation(nextWorker);
      const controllerChanged = await waitControllerChange;
      return { controllerChanged, activeReplaced: Boolean(reg.active && reg.active !== prevActive) };
    });
    expect(result.activeReplaced).toBe(true);
    expect(result.controllerChanged).toBe(true);

    // (iv) SW baytlari degismeden sunucu ucuncu surume doner; gezinme agi izlemeli (KURULUM etiketi olmamali)
    htmlPhase = "third";
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#ver")).toHaveText("UCUNCU SURUM");
    const thirdNavText = await page.locator("#ver").textContent();
    expect(thirdNavText ?? "").not.toMatch(/^KURULUM/);

    // On kosul denetimi: route("/") Accept ayriminin iki sinifi da urettigini kanitlar
    expect(
      installCount,
      `T11 on kosul hatasi: en az 1 KURULUM istegi bekleniyordu (nav=${navCount}, install=${installCount})`,
    ).toBeGreaterThanOrEqual(1);
    expect(
      navCount,
      `T11 on kosul hatasi: en az 1 gezinme (accept: text/html) istegi bekleniyordu (nav=${navCount}, install=${installCount})`,
    ).toBeGreaterThanOrEqual(1);
  });

  test("A-3: etkinlesme olayla beklendikten sonra gezinme agi izler ve cevrimdisi kurulum kabugunu verir", async ({
    context,
    page,
  }) => {
    const fixedSw = fs.readFileSync(SW_PATH, "utf8");
    const oldSw = fs.readFileSync(OLD_SW_FIXTURE_PATH, "utf8");

    let swPhase: "old" | "new" = "old";
    let htmlPhase: HtmlPhase = "old";
    let offline = false;
    let navCount = 0;
    let installCount = 0;

    await context.route("**/sw.js*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript; charset=utf-8",
        headers: { "Cache-Control": "no-cache, no-store, must-revalidate" },
        body: swPhase === "old" ? oldSw : fixedSw,
      });
    });

    await context.route(
      (url) => url.origin === "http://127.0.0.1:3100" && url.pathname === "/",
      async (route) => {
        if (offline) {
          await route.abort("internetdisconnected");
          return;
        }
        const baseLabel = htmlLabelFor(htmlPhase);
        const isNav = (route.request().headers()["accept"] ?? "").includes("text/html");
        if (isNav) navCount += 1;
        else installCount += 1;
        const label = isNav ? baseLabel : `KURULUM ${baseLabel}`;
        await route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          headers: { "Cache-Control": NO_STORE },
          body: `<!doctype html><html lang="tr"><head><meta charset="utf-8"></head><body><h1 id="ver">${label}</h1></body></html>`,
        });
      },
    );

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js?v=eski1234", { updateViaCache: "none" });
      await navigator.serviceWorker.ready;
    });

    // Yeni SW kurulur (kurulum aninda sunucu YENI SURUM doner)
    swPhase = "new";
    htmlPhase = "new";
    const activeReplaced = await waitForNewSwActivationInPage(page);
    expect(activeReplaced).toBe(true);

    // SW baytlari degismeden sunucu ucuncu surume doner; gezinme agi izlemeli
    htmlPhase = "third";
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#ver")).toHaveText("UCUNCU SURUM");

    // Ag kesilince (K1=b) gezinme kurulum anindaki kabugu (KURULUM YENI SURUM) dondurmeli
    offline = true;
    await context.setOffline(true);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#ver")).toHaveText("KURULUM YENI SURUM");

    expect(
      installCount,
      `A-3 on kosul hatasi: en az 1 KURULUM istegi bekleniyordu (nav=${navCount}, install=${installCount})`,
    ).toBeGreaterThanOrEqual(1);
    expect(
      navCount,
      `A-3 on kosul hatasi: en az 1 gezinme (accept: text/html) istegi bekleniyordu (nav=${navCount}, install=${installCount})`,
    ).toBeGreaterThanOrEqual(1);
  });
});
