import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { FireMilestonesCard } from "@/components/fire/FireMilestonesCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK } from "@/core/finance";
import {
  calculateFireMilestones,
  compareFireWhatIf,
  extraSavingsFromSteps,
  realReturnFromSteps,
  returnStepsFromRatio,
} from "@/core/finance/fireMilestones";

const AS_OF = "2026-12-05";

const baseInput = {
  annualExpense: "120000",
  currentPortfolio: "1000000",
  monthlyContribution: "20000",
  withdrawalRate: "0.04",
  expectedRealReturn: "0",
};

describe("Faz 16C — FIRE ara kilometre taşları", () => {
  it("%25, %50, %75 ve %100 eşik tutarını, tamamlanma oranını ve ulaşım yılını hesaplar", () => {
    const plan = calculateFireMilestones(baseInput, AS_OF);

    expect(plan.milestones.map((item) => item.pct)).toEqual(["25", "50", "75", "100"]);
    expect(plan.milestones.map((item) => item.targetAmount)).toEqual([
      "750000.00",
      "1500000.00",
      "2250000.00",
      "3000000.00",
    ]);

    const quarter = plan.milestones[0];
    const half = plan.milestones[1];
    const threeQuarter = plan.milestones[2];
    const full = plan.milestones[3];

    expect(quarter?.isCompleted).toBe(true);
    expect(quarter?.completionPct).toBe("100.00");
    expect(quarter?.monthsRemaining).toBe(0);
    expect(quarter?.horizonLabel).toBe("Ulaşıldı");
    expect(quarter?.estimatedYear).toBe(2026);

    expect(half?.isCompleted).toBe(false);
    expect(half?.completionPct).toBe("66.67");
    expect(half?.monthsRemaining).toBe(25);
    expect(half?.yearsPart).toBe(2);
    expect(half?.monthsPart).toBe(1);
    expect(half?.horizonLabel).toBe("2 Yıl 1 Ay");
    expect(half?.estimatedYear).toBe(2029);

    expect(threeQuarter?.completionPct).toBe("44.44");
    expect(threeQuarter?.monthsRemaining).toBe(63);
    expect(threeQuarter?.horizonLabel).toBe("5 Yıl 3 Ay");
    expect(threeQuarter?.estimatedYear).toBe(2032);

    expect(full?.completionPct).toBe("33.33");
    expect(full?.monthsRemaining).toBe(100);
    expect(full?.horizonLabel).toBe("8 Yıl 4 Ay");
    expect(full?.estimatedYear).toBe(2035);
    expect(plan.monthsToFire).toBe(100);
  });

  it("sıfır katkı ve sıfır getiride tamamlanmamış taşları ulaşılamaz işaretler", () => {
    const plan = calculateFireMilestones(
      { ...baseInput, monthlyContribution: "0", expectedRealReturn: "0" },
      AS_OF,
    );
    expect(plan.milestones[1]?.reachable).toBe(false);
    expect(plan.milestones[1]?.monthsRemaining).toBeNull();
    expect(plan.milestones[1]?.horizonLabel).toBe("Ulaşılamaz");
    expect(plan.milestones[1]?.estimatedYear).toBeNull();
  });

  it("kaydırıcı adımlarından ek tasarruf ve reel getiri farkını hesaplar", () => {
    expect(extraSavingsFromSteps(0)).toBe("0.00");
    expect(extraSavingsFromSteps(1)).toBe("1000.00");
    expect(extraSavingsFromSteps(50)).toBe("50000.00");
    expect(realReturnFromSteps(0)).toBe("0.0200");
    expect(realReturnFromSteps(6)).toBe("0.0500");
    expect(realReturnFromSteps(26)).toBe("0.1500");
    expect(returnStepsFromRatio("0.05")).toBe(6);
    expect(() => extraSavingsFromSteps(51)).toThrow();

    const saved = compareFireWhatIf(
      {
        annualExpense: "120000",
        currentPortfolio: "2440000",
        monthlyContribution: "10000",
        withdrawalRate: "0.04",
        expectedRealReturn: "0",
      },
      extraSavingsFromSteps(10),
      "0",
      AS_OF,
    );
    expect(saved.baselineMonths).toBe(56);
    expect(saved.simulatedMonths).toBe(28);
    expect(saved.savedMonths).toBe(28);
    expect(saved.savedLabel).toBe("2 Yıl 4 Ay daha erken");

    const later = compareFireWhatIf(
      { ...baseInput, expectedRealReturn: "0.05" },
      extraSavingsFromSteps(0),
      realReturnFromSteps(0),
      AS_OF,
    );
    expect(later.savedMonths).toBeLessThan(0);
    expect(later.savedLabel.endsWith("daha geç")).toBe(true);

    const same = compareFireWhatIf(
      { ...baseInput, expectedRealReturn: "0.05" },
      extraSavingsFromSteps(0),
      realReturnFromSteps(returnStepsFromRatio("0.05")),
      AS_OF,
    );
    expect(same.savedMonths).toBe(0);
    expect(same.savedLabel).toBe("Aynı süre");
  });

  it("Gizlilik Modunda kilometre taşı tutarlarını **** olarak maskeler", () => {
    const props = {
      annualExpense: "120000",
      currentPortfolio: "1000000",
      monthlyContribution: "20000",
      expectedRealReturn: "0.05",
      withdrawalRate: "0.04",
      asOfIsoDate: AS_OF,
    };

    const openHtml = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(FireMilestonesCard, props)),
    );
    expect(openHtml).toContain("750.000,00 TL");
    expect(openHtml).toContain("3.000.000,00 TL");
    expect(openHtml).toContain("Tamamlandı");
    expect(openHtml).toContain("fire-extra-savings-slider");
    expect(openHtml).toContain("fire-return-slider");
    expect(openHtml).toContain("Sıfırla");
    expect(openHtml).toContain("Aynı süre");
    expect(openHtml).toContain('max="50"');
    expect(openHtml).toContain('max="26"');

    const privateHtml = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: true }, createElement(FireMilestonesCard, props)),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).toContain('data-privacy-masked="true"');
    expect(privateHtml).toContain("Tamamlandı");
    expect(privateHtml).not.toContain("750.000");
    expect(privateHtml).not.toContain("1.500.000");
    expect(privateHtml).not.toContain("2.250.000");
    expect(privateHtml).not.toContain("3.000.000");
    expect(privateHtml).not.toContain("3000000.00");
  });

  it("FIRE paneli kilometre taşı kartını ana kayıt formundan ayrı gösterir", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FireAndCashflowPanel, {
          annualExpense: "120000",
          expectedRealReturn: "0.05",
          currentPortfolio: "1000000",
          monthlyContribution: "20000",
          cashflows: [],
          initialSubTab: "goal",
          onUpdateFireSettings: noop,
          onAddCashflow: noop,
          onRemoveCashflow: noop,
          onUpdateCashflow: noop,
        }),
      ),
    );
    expect(html).toContain("fire-milestones-card");
    expect(html).toContain("fire-whatif-reset");
    expect(html).toContain("750.000,00 TL");
  });
});
