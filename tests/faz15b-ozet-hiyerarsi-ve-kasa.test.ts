import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { VaultEmptySyncWarning } from "@/components/privacy/VaultSheetPanels";
import {
  VAULT_RESTORE_LEAD,
  deviceLacksPersonalData,
  reduceVaultSheetUi,
  shouldWarnBeforeVaultSync,
} from "@/components/privacy/vaultSheetUi";
import {
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  sanitizeSeriesPoints,
  summarizeAssetAllocation,
} from "@/core/finance";

const sheetProps = {
  state: createDefaultState(),
  onResetToDemo: () => {},
  onClearAll: () => {},
  onRestoreState: () => {},
};

describe("Faz 15B — Özet hiyerarşisi", () => {
  it("röntgen, dağılım, değer eğrisi, kapalı hızlı giriş ve alt blok sırasını korur", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "100000",
      totalCostTry: "80000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "1000000",
      fireProgressPct: "10.00",
      fireYearsPart: 8,
      fireMonthsPart: 2,
    });
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewTab, {
          financialXRay: xray,
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          displayNetCashflow: "12000",
          savingsRatePct: "25.00",
          quickEntrySlot: createElement("p", { "data-testid": "quick-entry-marker" }, "2 Dokunuşlu Giriş"),
          portfolioOhlcPoints: buildPortfolioValueHistory("100000", "80000", "1A"),
          portfolioTimeframe: "1A",
          onPortfolioTimeframeChange: () => {},
          fireSeries: sanitizeSeriesPoints([]),
          allocation: summarizeAssetAllocation([]),
          onOpenPortfolioTab: () => {},
          onOpenFireTab: () => {},
        }),
      ),
    );

    const order = [
      'data-testid="financial-xray-card"',
      'data-testid="asset-allocation-card"',
      'data-testid="overview-primary-visuals"',
      "Portföy Değer Eğrisi",
      'data-testid="overview-action-strip"',
      'data-testid="overview-secondary-block"',
      "crypto-watch-toggle",
      "Birikim Hedef Projeksiyonu",
    ].map((token) => html.indexOf(token));

    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("+ Varlık Ekle");
    expect(html).toContain("+ Gelir / Gider");
    expect(html).not.toContain("Gelir / Gider Ekle");
    expect(html).not.toContain("Detaylı İşlem");
    expect(html).not.toContain("quick-entry-marker");
    expect(html).toContain("lg:grid-cols-2");
    expect(html).not.toContain("stacked-allocation-card");
    expect(html).not.toContain('data-testid="holdings-market-list"');
    expect(html).not.toContain('data-testid="overview-holdings"');
    expect(html.match(/asset-allocation-card/g)).toHaveLength(1);
  });
});

describe("Faz 15B — Kasa sekmeleri ve poka-yoke", () => {
  it("boş veya örnek veride yapıştırılan anahtarı senkron yerine uyarıya alır ve sekmeyi geri yüklemeye geçirir", () => {
    const demo = createDefaultState();
    expect(deviceLacksPersonalData(demo)).toBe(true);
    expect(deviceLacksPersonalData({ ...demo, holdings: [] })).toBe(true);
    expect(
      deviceLacksPersonalData({
        ...demo,
        holdings: [...demo.holdings, { ...demo.holdings[0]!, id: "user-holding" }],
      }),
    ).toBe(false);
    expect(
      deviceLacksPersonalData({
        holdings: [{ id: "h-1" }],
        cashflows: [],
        netWorthSnapshots: [{}],
      }),
    ).toBe(false);

    expect(
      shouldWarnBeforeVaultSync({
        lacksPersonalData: true,
        isFreshGeneratedKey: false,
        recoveryCode: "ABCD-EFGH-JKLM-NPQR",
      }),
    ).toBe(true);
    expect(
      shouldWarnBeforeVaultSync({
        lacksPersonalData: true,
        isFreshGeneratedKey: true,
        recoveryCode: "ABCD-EFGH-JKLM-NPQR",
      }),
    ).toBe(false);
    expect(
      shouldWarnBeforeVaultSync({
        lacksPersonalData: true,
        isFreshGeneratedKey: false,
        recoveryCode: "   ",
      }),
    ).toBe(false);

    const warned = reduceVaultSheetUi(
      { tab: "sync", emptySyncWarning: false },
      { type: "sync-attempt", warn: true },
    );
    expect(warned).toEqual({ tab: "sync", emptySyncWarning: true });
    expect(reduceVaultSheetUi(warned, { type: "go-restore" })).toEqual({
      tab: "restore",
      emptySyncWarning: false,
    });
    expect(reduceVaultSheetUi(warned, { type: "select-tab", tab: "restore" }).tab).toBe("restore");

    const warningHtml = renderToStaticMarkup(
      createElement(VaultEmptySyncWarning, {
        busy: false,
        onGoRestore: () => {},
        onConfirmSync: () => {},
      }),
    );
    expect(warningHtml).toContain("Bu cihazda henüz kişisel veri yok.");
    expect(warningHtml).toContain("Kasayı Aç &amp; Geri Yükle");
    expect(warningHtml).toContain('data-testid="vault-empty-sync-go-restore"');
    expect(warningHtml).toContain("min-h-[48px]");
  });

  it("varsayılan sekme yedeklemedir; geri yükleme sekmesi anahtar üretmez", () => {
    const syncHtml = renderToStaticMarkup(createElement(PrivacyAndBackupSheet, sheetProps));
    expect(syncHtml).toContain('role="tablist"');
    expect(syncHtml).toContain("Yedekle &amp; Senkronize Et");
    expect(syncHtml).toContain("Kasayı Aç &amp; Geri Yükle");
    expect(syncHtml.indexOf('data-testid="vault-version-badge"')).toBeLessThan(
      syncHtml.indexOf('data-testid="vault-mode-tabs"'),
    );
    expect(syncHtml.indexOf('data-testid="vault-mode-tabs"')).toBeLessThan(
      syncHtml.indexOf('data-testid="vault-autolock-section"'),
    );
    expect(syncHtml).toContain('data-testid="vault-sync-btn"');
    expect(syncHtml).toContain('data-testid="vault-generate-code-btn"');
    expect(syncHtml).not.toContain('data-testid="vault-restore-btn"');
    expect(syncHtml).not.toContain('data-testid="vault-empty-sync-warning"');

    const restoreHtml = renderToStaticMarkup(
      createElement(PrivacyAndBackupSheet, { ...sheetProps, initialTab: "restore" }),
    );
    expect(restoreHtml).toContain(VAULT_RESTORE_LEAD);
    expect(restoreHtml).toContain('data-testid="vault-restore-btn"');
    expect(restoreHtml).toContain("Şifreli Dosyadan Geri Yükle (.json)");
    expect(restoreHtml).toContain("Eski Cihaz Kimliği ile Kurtar");
    expect(restoreHtml).not.toContain('data-testid="vault-generate-code-btn"');
    expect(restoreHtml).not.toContain('data-testid="vault-sync-btn"');
    expect(restoreHtml).toContain('data-testid="vault-autolock-section"');
    expect(restoreHtml.indexOf('data-testid="vault-recovery-code-input"')).toBeLessThan(
      restoreHtml.indexOf('data-testid="vault-restore-btn"'),
    );
  });
});
