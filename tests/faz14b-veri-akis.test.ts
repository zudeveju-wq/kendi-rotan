import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/core/market/historicalFxService", async () => {
  const actual = await vi.importActual<typeof import("@/core/market/historicalFxService")>(
    "@/core/market/historicalFxService",
  );
  return { ...actual, lookupHistoricalUsdTryRate: vi.fn() };
});

vi.mock("@/core/market/providerQuotes", () => ({
  fetchTcmbFxQuote: vi.fn(),
}));

import { GET as getFxRate } from "@/app/api/market-prices/fx-rate/route";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { createDefaultState, getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { resolveOpeningBudgetMonth } from "@/components/fire/cashflowLabels";
import { VaultCredentialsForm } from "@/components/privacy/VaultCredentialsForm";
import { VaultRestoreSection } from "@/components/privacy/VaultRestoreSection";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { createCashflowEntry } from "@/core/finance";
import {
  lookupHistoricalUsdTryRate,
  USD_TRY_FALLBACK_RATE,
} from "@/core/market/historicalFxService";
import { fetchTcmbFxQuote } from "@/core/market/providerQuotes";

const lookup = vi.mocked(lookupHistoricalUsdTryRate);
const liveFx = vi.mocked(fetchTcmbFxQuote);

function fxRequest(date: string) {
  return getFxRate(new Request(`http://localhost/api/market-prices/fx-rate?date=${date}`));
}

describe("Faz 14B — fx-rate hafta sonu 200", () => {
  beforeEach(() => {
    lookup.mockReset();
    liveFx.mockReset();
  });

  it("date=2026-12-05 için kayıt yoksa güncel kuru 200 ve isFallback döner", async () => {
    lookup.mockResolvedValue({
      found: false,
      requestedDate: "2026-12-05",
      rateDate: null,
      usdTry: null,
      source: null,
    });
    liveFx.mockResolvedValue({ price: "43.250000", currency: "TRY", priceSource: "tcmb" });

    const response = await fxRequest("2026-12-05");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      rate: "43.250000",
      effectiveDate: "2026-12-05",
      isFallback: true,
      found: true,
    });
  });

  it("date <= istenen tarih kuralıyla son kuru fallback saymadan döner", async () => {
    lookup.mockResolvedValue({
      found: true,
      requestedDate: "2026-12-05",
      rateDate: "2026-12-04",
      usdTry: "43.100000",
      source: "db",
    });

    const response = await fxRequest("2026-12-05");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      rate: "43.100000",
      effectiveDate: "2026-12-04",
      isFallback: false,
    });
    expect(liveFx).not.toHaveBeenCalled();
  });

  it("canlı kur da yoksa statik USD/TRY yedeğiyle 200 döner", async () => {
    lookup.mockResolvedValue({
      found: false,
      requestedDate: "2026-12-05",
      rateDate: null,
      usdTry: null,
      source: null,
    });
    liveFx.mockResolvedValue(null);

    const response = await fxRequest("2026-12-05");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      rate: USD_TRY_FALLBACK_RATE,
      effectiveDate: "2026-12-05",
      isFallback: true,
    });
  });

  it("geçersiz tarihi 400 ile reddeder", async () => {
    const response = await fxRequest("2026-13-40");
    expect(response.status).toBe(400);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("Faz 14B — iskelet, grafik maskesi, kasa ve bütçe", () => {
  it("gizlilik kapalıyken yüksüz piyasa fiyatı **** yerine çizgi ve iskelet gösterir", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(LightweightMarketChart, {
          title: "Piyasa Grafiği — BTC",
          points: [],
          timeframe: "1A",
          onTimeframeChange: () => {},
          loading: true,
        }),
      ),
    );
    expect(html).toContain('data-chart-state="loading"');
    expect(html).toContain("—");
    expect(html).not.toContain("****");
  });

  it("geçersiz kurtarma anahtarı uyarısını formun hemen altında gösterir", () => {
    const message = "Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.";
    const restoreHtml = renderToStaticMarkup(
      createElement(VaultRestoreSection, {
        deviceId: "00000000-0000-4000-8000-000000000001",
        restoreDeviceId: "",
        onRestoreDeviceIdChange: () => {},
        busy: false,
        restoringVault: false,
        restoringFile: false,
        fileInputRef: { current: null },
        onRestoreFromVault: () => {},
        onRestoreFileChange: () => {},
        errorMessage: message,
      }),
    );
    expect(restoreHtml.indexOf('role="alert"')).toBeGreaterThan(restoreHtml.indexOf("vault-restore-btn"));
    expect(restoreHtml.indexOf('role="alert"')).toBeLessThan(restoreHtml.indexOf("vault-advanced-details"));
    expect(restoreHtml).toContain("Örn: 550e8400-e29b-... (opsiyonel)");
    expect(restoreHtml).toContain("Şifreli Dosyadan Geri Yükle (.json)");
    expect(restoreHtml).toContain("Eski Cihaz Kimliği ile Kurtar");
    expect(restoreHtml).toContain("kr-btn-primary");
    expect(restoreHtml).not.toContain("`");

    const formHtml = renderToStaticMarkup(
      createElement(VaultCredentialsForm, {
        recoveryCode: "",
        passphrase: "",
        showPassphrase: false,
        copied: false,
        busyAction: null,
        onRecoveryCodeChange: () => {},
        onPassphraseChange: () => {},
        onToggleShowPassphrase: () => {},
        onGenerateCode: () => {},
        onCopyCode: () => {},
        onSubmitSync: (event) => event.preventDefault(),
        onDownloadEncryptedBackup: () => {},
        onOpenRecoveryCard: () => {},
        errorMessage: message,
      }),
    );
    expect(formHtml.indexOf('role="alert"')).toBeGreaterThan(formHtml.indexOf("vault-sync-btn"));
  });

  it("demo nakit akışını güncel aya hizalar, eski kayıtta son dolu ayı açar", () => {
    const todayMonth = getTodayIsoDate().slice(0, 7);
    const demo = createDefaultState();
    expect(demo.cashflows.every((cf) => cf.flowDate.startsWith(todayMonth))).toBe(true);

    expect(resolveOpeningBudgetMonth([], [], "2026-12")).toBe("2026-12");
    expect(
      resolveOpeningBudgetMonth([{ flowDate: "2026-01-15" }], [], "2026-12"),
    ).toBe("2026-01");
    expect(
      resolveOpeningBudgetMonth([], [{ startMonth: "2026-01", endMonth: null, active: true }], "2026-12"),
    ).toBe("2026-12");

    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FireAndCashflowPanel, {
          annualExpense: "420000",
          expectedRealReturn: "0.05",
          cashflows: [
            createCashflowEntry({
              id: "cf-old",
              flowType: "INCOME",
              category: "SALARY",
              amount: "1000",
              currency: "TRY",
              flowDate: "2026-01-15",
            }),
          ],
          onUpdateFireSettings: () => {},
          onAddCashflow: () => {},
          onRemoveCashflow: () => {},
          onUpdateCashflow: () => {},
        }),
      ),
    );
    expect(html).toContain('value="2026-01"');
    expect(html).toContain("lg:flex-nowrap");
    expect(html).toContain("budget-add-cashflow-btn");
    const css = fs.readFileSync(path.join(__dirname, "../src/app/globals.css"), "utf8");
    expect(css).toContain(".lg\\:flex-nowrap { flex-wrap: nowrap; }");
    expect(css).toContain(".input-field.w-auto");
    expect(css).toContain("scrollbar-width: none");
  });
});
