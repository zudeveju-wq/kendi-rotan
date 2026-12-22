import type { Page } from "@playwright/test";

export async function seedSamplePortfolio(page: Page): Promise<void> {
  const ym = new Date().toISOString().slice(0, 7);
  const seed = {
    version: 1,
    deviceId: "11111111-1111-4111-8111-111111111111",
    vaultVersion: 0,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    holdings: [
      { id: "h-seed-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1", marketValueTry: "120000", costTry: "120000", portfolioId: "portfolio-default" },
      { id: "h-seed-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY", quantity: "1000", marketValueTry: "320000", costTry: "250000", portfolioId: "portfolio-default" },
      { id: "h-seed-3", symbol: "AFT", name: "Ak Portföy Yeni Teknolojiler", assetClass: "FUND", subType: "MENKUL_KIYMET", currency: "TRY", quantity: "500", marketValueTry: "210000", costTry: "180000", portfolioId: "portfolio-default" },
      { id: "h-seed-4", symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "US_EQUITY", currency: "USD", quantity: "12", marketValueTry: "600000", costTry: "510000", portfolioId: "portfolio-default" },
    ],
    cashflows: [
      { id: "cf-seed-1", flowType: "INCOME", category: "SALARY", amount: "85000", currency: "TRY", flowDate: `${ym}-15`, isRecurring: true },
      { id: "cf-seed-2", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "22000", currency: "TRY", flowDate: `${ym}-05`, isRecurring: true },
      { id: "cf-seed-3", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "13000", currency: "TRY", flowDate: `${ym}-20` },
    ],
    netWorthSnapshots: [],
    fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
  };
  await page.addInitScript((payload) => {
    if (!window.localStorage.getItem("kendi_rotan_state_v1")) {
      window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(payload));
    }
  }, seed);
}
