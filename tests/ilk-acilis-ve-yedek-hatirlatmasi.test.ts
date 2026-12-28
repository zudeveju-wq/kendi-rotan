// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { DebtSection } from "@/components/debt/DebtSection";
import { OnboardingGuideCard } from "@/components/help/OnboardingGuideCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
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

function makeOverviewProps(overrides?: {
  hasHoldings?: boolean;
  hasCashflows?: boolean;
  hasBackup?: boolean;
  onOpenTradeSheet?: () => void;
  onOpenCashflowSheet?: () => void;
  onOpenBackupSettings?: () => void;
}) {
  return {
    financialXRay: {
      netWorthTry: "0.00",
      ownContributionTry: "0.00",
      marketGrowthTry: "0.00",
      usdBasedReturnPct: "0.00",
      realReturnPct: "0.00",
      inflationRatePct: "0.00",
      fireTargetTry: "1000000.00",
      fireProgressPct: "0.00",
      yearsToFire: null,
      contributionSharePct: "0.00",
      growthSharePct: "0.00",
      isBeatingInflation: false,
      monthlyContributionTry: "0.00",
      totalCostTry: "0.00",
      totalValueTry: "0.00",
      nominalReturnPct: "0.00",
    },
    displayCurrency: "TRY" as const,
    usdTryRate: "36.00",
    displayNetCashflow: "0.00",
    savingsRatePct: "0.00",
    holdings: overrides?.hasHoldings ? ([{ id: "h1" }] as never) : [],
    allocation: summarizeAssetAllocation([]),
    onOpenPortfolioTab: vi.fn(),
    onOpenFireTab: vi.fn(),
    onOpenTradeSheet: overrides?.onOpenTradeSheet,
    onOpenCashflowSheet: overrides?.onOpenCashflowSheet,
    onOpenBackupSettings: overrides?.onOpenBackupSettings,
    hasCashflows: overrides?.hasCashflows ?? false,
    hasBackup: overrides?.hasBackup ?? false,
    cashflows: [],
    debts: [],
  };
}

describe("KR-DEMO-KALDIR-02 · İlk açılış kartı ve boş ekranlar (K1, K2, K4, K9, K10)", () => {
  const roots: Root[] = [];

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("K1: temiz profilde kart Net Varlık'tan önce gelir ve 0/3 gösterir", async () => {
    const node = createElement(
      PrivacyProvider,
      { defaultPrivate: false },
      createElement(OverviewTab, makeOverviewProps() as never),
    );
    roots.push(await render(node));
    const card = document.querySelector('[data-testid="onboarding-guide-card"]');
    const hero = document.querySelector(".kr-hero-grid");
    expect(card).not.toBeNull();
    expect(hero).not.toBeNull();
    const pos = card!.compareDocumentPosition(hero!);
    expect(pos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const progress = document.querySelector('[data-testid="onboarding-progress"]');
    expect(progress?.textContent).toContain("0/3");
  });

  it("K2: rehber açılıp kapandığında yedek yoksa 3. adım tamamlanmaz", async () => {
    const onOpenBackupSettings = vi.fn();
    roots.push(
      await render(
        createElement(OnboardingGuideCard, {
          hasHoldings: false,
          hasCashflows: false,
          hasBackup: false,
          onOpenBackupSettings,
          onOpenPortfolioTab: vi.fn(),
          onOpenFireTab: vi.fn(),
        }),
      ),
    );
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-testid="onboarding-open-guide-link"]')
        ?.click();
    });
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).not.toBeNull();
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="how-to-use-close"]')?.click();
    });
    const step = document.querySelector('[data-testid="onboarding-step-guide"]');
    expect(step?.getAttribute("data-completed")).toBe("false");
    expect(document.querySelector('[data-testid="onboarding-progress"]')?.textContent).toContain(
      "0/3",
    );
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-testid="onboarding-step-guide-action"]')
        ?.click();
    });
    expect(onOpenBackupSettings).toHaveBeenCalledTimes(1);
  });

  it("K4: üç adım tamamsa ilk açılış kartı görünmez", async () => {
    const props = makeOverviewProps({ hasHoldings: true, hasCashflows: true, hasBackup: true });
    roots.push(
      await render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(OverviewTab, props as never),
        ),
      ),
    );
    expect(document.querySelector('[data-testid="onboarding-guide-card"]')).toBeNull();
  });

  it("K9: D4 boş durum bağlantıları doğru formları tetikler", async () => {
    const onOpenTradeSheet = vi.fn();
    const onOpenCashflowSheet = vi.fn();
    const props = makeOverviewProps({ onOpenTradeSheet, onOpenCashflowSheet });
    roots.push(
      await render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(OverviewTab, props as never),
        ),
      ),
    );
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-testid="overview-allocation-add-btn"]')
        ?.click();
      document
        .querySelector<HTMLButtonElement>('[data-testid="recent-records-add-btn"]')
        ?.click();
    });
    expect(onOpenTradeSheet).toHaveBeenCalledTimes(1);
    expect(onOpenCashflowSheet).toHaveBeenCalledTimes(1);

    roots.push(
      await render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(DebtSection, {
            debts: [],
            usdTryRate: "36.00",
            includeDebtsInNetWorth: true,
            onAddDebt: vi.fn(),
            onUpdateDebt: vi.fn(),
            onPayDebt: vi.fn(),
            onCloseDebtEarly: vi.fn(),
            onDeleteDebt: vi.fn(),
          }),
        ),
      ),
    );
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="debt-empty-add-btn"]')?.click();
    });
    expect(document.querySelector('[data-testid="debt-form-sheet"]')).not.toBeNull();
  });

  it("K10: src/ içinde 'örnek veri' kullanıcı metni ve eski rehber anahtarı yoktur", () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          srcFiles.push(full);
        }
      }
    };
    walk(path.join(ROOT, "src"));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (file.endsWith("demoDataMode.ts")) continue;
      expect(content.toLowerCase(), file).not.toContain("örnek veri");
      expect(content, file).not.toContain("kr_onboarding_guide_opened_v1");
    }
  });
});
