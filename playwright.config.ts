import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  // KR-E2E-BAKIM-01 (ii) karantina listesi — silinmez; kaybolan kapsam ve geri dönüş koşulları:
  testIgnore: [
    // faz8-kontrast-karantina.spec.ts: Kapsam: tüm sekmelerde WCAG AA kontrast (test d ve i, faz8'den taşındı; a,b,c,f,g,h aktif).
    // Geri dönüş: koyu temada Bütçe & Hedef ".kr-tone-accent" (Tekrarlayan) kontrastı >= 4.5:1 (şu an 4.12:1) düzeltilince.
    "**/faz8-kontrast-karantina.spec.ts",
    // faz9b-recovery-drill.spec.ts: Kapsam: sıfır cihazdan kurtarma tatbikatı (kendi-rotan/recovery/v1 + hızlı snapshot).
    // Geri dönüş: kurtarma kodu/kasa arayüzü (VaultRecoverySetupPreview) ve hızlı snapshot akışı yeniden bağlanınca veya kaldırılma kararı yazılınca.
    "**/faz9b-recovery-drill.spec.ts",
    // faz13b-kasa-kilidi.spec.ts: Kapsam: otomatik/manuel kasa kilidi (vault-autolock-*, faz13b'den taşındı; CSP/COOP aktif).
    // Geri dönüş: otomatik kasa kilidi arayüzü yeniden bağlanınca veya kapsam kararı verilince.
    "**/faz13b-kasa-kilidi.spec.ts",
    // faz13d-izleme-listesi.spec.ts: Kapsam: portfolio-watchlist-chart (Test 2, faz13d'den taşındı; Test 1 & 3 aktif).
    // Geri dönüş: commit 64d8854 (B2-A Özet) ile çıkan PortfolioWatchlistChart.tsx yeniden bağlanınca veya kaldırma kararı (iii) yazılınca.
    "**/faz13d-izleme-listesi.spec.ts",
    // faz16f-karantina.spec.ts: Kapsam: eski Neon vault-autosync-checkbox + BES v1 paneli (Test 1b) ve DONUT-FOCUS category modu (Test 2b, faz16f'den taşındı; 1a ve Test 2 aktif).
    // Geri dönüş: eski BES v1 / Neon kasa akışı için kaldırma kararı (iii) yazılınca; 2b için SORUN_KAYDI DONUT-FOCUS kararı verilince.
    "**/faz16f-karantina.spec.ts",
    // full-app-simulation-karantina.spec.ts: Kapsam: Test 1, 2, 3, 5 (karşılıksız vault-*/currency-toggle/watchlist/snapshot; Test 4 aktif).
    // Not: TrCalculatorsPanel ToolsTabSections.tsx:255 (tools-group-data) içinde bağlıdır.
    // Geri dönüş: eksik kasa/snapshot/watchlist kararları netleşince veya kapsam dışı kalanlar için kaldırma kararı verilince.
    "**/full-app-simulation-karantina.spec.ts",
  ],
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  maxFailures: process.env.CI ? 0 : 5,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: process.env.PW_TRACE === "on" ? "on" : "retain-on-failure",
  },
  projects: [
    {
      name: "mobile-390x844",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "desktop-1440x900",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  globalSetup: "./e2e/playwrightServerLifecycle.ts",
});
