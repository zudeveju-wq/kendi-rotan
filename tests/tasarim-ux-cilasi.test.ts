// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardChrome } from "@/components/dashboard/DashboardChrome";
import { ManualCashflowSection } from "@/components/fire/ManualCashflowSection";
import { OnboardingGuideCard } from "@/components/help/OnboardingGuideCard";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { BesContractsSection } from "@/components/portfolio/BesContractsSection";
import type { BesContractsActions } from "@/components/portfolio/besUiHelpers";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { VaultConflictBanner } from "@/components/privacy/VaultConflictBanner";
import { VaultCredentialsForm } from "@/components/privacy/VaultCredentialsForm";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { summarizeAssetAllocation } from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ROOT = path.resolve(__dirname, "..");

async function render(node: ReactNode): Promise<Root> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return root;
}

describe("Tasarım / UX Cilası — İlk Açılış Rehberi, Başparmak Bölgesi ve Boş Durumlar", () => {
  const roots: Root[] = [];

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
    window.localStorage.clear();
  });

  it("OnboardingGuideCard adımları gösterir, aksiyonları tetikler ve kapatılınca kalıcı gizlenir", async () => {
    const onOpenTradeSheet = vi.fn();
    const onOpenCashflowSheet = vi.fn();

    roots.push(
      await render(
        createElement(OnboardingGuideCard, {
          hasHoldings: true,
          hasCashflows: false,
          onOpenTradeSheet,
          onOpenCashflowSheet,
          onOpenPortfolioTab: vi.fn(),
          onOpenFireTab: vi.fn(),
        }),
      ),
    );

    const card = document.querySelector('[data-testid="onboarding-guide-card"]');
    expect(card).not.toBeNull();
    expect(document.querySelector('[data-testid="onboarding-progress"]')?.textContent).toContain(
      "1/3 adım tamamlandı",
    );
    expect(
      document.querySelector('[data-testid="onboarding-step-asset"]')?.getAttribute("data-completed"),
    ).toBe("true");
    expect(
      document
        .querySelector('[data-testid="onboarding-step-cashflow"]')
        ?.getAttribute("data-completed"),
    ).toBe("false");

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="onboarding-step-asset-action"]')?.click();
      document
        .querySelector<HTMLButtonElement>('[data-testid="onboarding-step-cashflow-action"]')
        ?.click();
    });
    expect(onOpenTradeSheet).toHaveBeenCalledTimes(1);
    expect(onOpenCashflowSheet).toHaveBeenCalledTimes(1);

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="onboarding-step-guide-action"]')?.click();
    });
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).not.toBeNull();
    expect(window.localStorage.getItem("kr_onboarding_guide_opened_v1")).toBe("1");

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="how-to-use-close"]')?.click();
    });
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).toBeNull();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="onboarding-dismiss-btn"]')?.click();
    });
    expect(document.querySelector('[data-testid="onboarding-guide-card"]')).toBeNull();
    expect(window.localStorage.getItem("kr_onboarding_dismissed_v1")).toBe("1");
  });

  it("Boş durum kartları aksiyon düğmelerini ve açıklamaları render eder", async () => {
    const onAddAsset = vi.fn();
    const allocHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(AssetAllocationCard, {
          summary: summarizeAssetAllocation([]),
          onAddAsset,
        }),
      ),
    );
    expect(allocHtml).toContain('data-testid="asset-allocation-empty"');
    expect(allocHtml).toContain('data-testid="allocation-empty-add-btn"');

    const cashflowHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(ManualCashflowSection, {
          selectedMonth: "2026-12",
          selectedMonthEntries: [],
          allManualCashflows: [],
          onRemoveCashflow: vi.fn(),
          onUpdateCashflow: vi.fn(),
          onOpenAddSheet: vi.fn(),
        }),
      ),
    );
    expect(cashflowHtml).toContain('data-testid="cashflow-month-empty"');
    expect(cashflowHtml).toContain('data-testid="cashflow-empty-add-btn"');

    const besHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BesContractsSection, {
          contracts: [],
          pendingContributions: [],
          holdings: [],
          actions: {} as BesContractsActions,
        }),
      ),
    );
    expect(besHtml).toContain('data-testid="bes-contracts-empty"');
    expect(besHtml).toContain('data-testid="bes-empty-add-btn"');

    roots.push(
      await render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(PortfolioManagerCard, {
            holdings: [],
            usdTryRate: "36.00",
            onRemoveHolding: vi.fn(),
            onUpdateHolding: vi.fn(),
          }),
        ),
      ),
    );
    expect(document.querySelector('[data-testid="portfolio-empty-state"]')).not.toBeNull();
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="portfolio-empty-add-btn"]')?.click();
    });
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).not.toBeNull();
  });

  it("Mobil başparmak bölgesi ikonlu 4 sekme ve safe-area CSS kurallarını içerir", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(DashboardChrome, {
          activeTab: "portfoy",
          onSelectTab: vi.fn(),
          onAddTrade: vi.fn(),
          tradeEntryBlocked: false,
          displayCurrency: "TRY",
          onToggleCurrency: vi.fn(),
          syncBadge: null,
        }),
      ),
    );
    expect(html).toContain("kr-bottom-nav");
    expect(html).toContain("<svg");
    expect(html).toContain('aria-current="page"');

    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("backdrop-filter: blur(12px)");
    expect(css).toContain(".kr-empty-state");
    expect(css).toContain(".kr-onboarding-card");
    expect(css).toContain(".kr-accordion-trigger");
    expect(css).toContain(".kr-accordion-chevron");
    expect(css).toContain("padding-bottom: calc(0.25rem + env(safe-area-inset-bottom, 0px))");
  });

  it("VaultConflictBanner sade adımlı rehber sunar ve InlineConfirmButton 2 adımlı onay uygular", async () => {
    const onForcePushLocal = vi.fn();
    const bannerHtml = renderToStaticMarkup(
      createElement(VaultConflictBanner, {
        conflict: { currentVersion: 4, expectedVersion: 2, message: "conflict" },
        busy: false,
        merging: false,
        onRefreshFromServer: vi.fn(),
        onMergeAndSync: vi.fn(),
        onForcePushLocal,
      }),
    );
    expect(bannerHtml).toContain("İkisini Birleştir (Önerilen)");
    expect(bannerHtml).toContain("Buluttaki Güncel Veriyi Al");
    expect(bannerHtml).toContain("Bu Cihazdakini Koru");
    expect(bannerHtml).not.toContain("409");

    const onConfirm = vi.fn();
    roots.push(
      await render(
        createElement(InlineConfirmButton, {
          label: "Varlığı Sil",
          confirmLabel: "Emin misin? Varlığı Sil",
          cancelLabel: "Vazgeç",
          testId: "del-btn",
          confirmTestId: "del-confirm-btn",
          cancelTestId: "del-cancel-btn",
          onConfirm,
        }),
      ),
    );

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="del-btn"]')?.click();
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="del-confirm-btn"]')).not.toBeNull();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="del-cancel-btn"]')?.click();
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="del-btn"]')).not.toBeNull();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="del-btn"]')?.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="del-confirm-btn"]')?.click();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("VaultCredentialsForm anahtar hatasını doğrudan Kasa Anahtarı kutusunun altında işaretler", async () => {
    roots.push(
      await render(
        createElement(VaultCredentialsForm, {
          recoveryCode: "",
          passphrase: "",
          showPassphrase: false,
          copied: false,
          busyAction: null,
          onRecoveryCodeChange: vi.fn(),
          onPassphraseChange: vi.fn(),
          onToggleShowPassphrase: vi.fn(),
          onGenerateCode: vi.fn(),
          onCopyCode: vi.fn(),
          onSubmitSync: (e) => e.preventDefault(),
          onDownloadEncryptedBackup: vi.fn(),
          onOpenRecoveryCard: vi.fn(),
          errorMessage: "Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.",
        }),
      ),
    );

    const input = document.querySelector<HTMLInputElement>('[data-testid="vault-recovery-code-input"]');
    const inlineError = document.querySelector('[data-testid="vault-recovery-code-error"]');
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    expect(input?.className).toContain("kr-input-error");
    expect(inlineError?.textContent).toContain("XXXX-XXXX-XXXX-XXXX");
    expect(document.querySelector('[data-testid="vault-error-msg"]')).not.toBeNull();
  });
});
