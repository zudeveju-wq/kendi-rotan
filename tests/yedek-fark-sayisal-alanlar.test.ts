// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { computeBackupStateDiff } from "@/components/backup/backupDiffEngine";
import {
  areRecordsSemanticallyEqual,
  DIFF_IGNORED_KEYS,
  DIFF_NUMERIC_KEYS,
} from "@/components/backup/backupDiffEquality";
import { makeRichState } from "./helpers/yedekFarkOrnekVeri";

/** Kayit tiplerinden elle cikarilmis beklenen sayisal alan tablosu (portfolio/customCategory bilerek bos). */
const EXPECTED_NUMERIC_KEYS: Record<keyof typeof DIFF_NUMERIC_KEYS, readonly string[]> = {
  cashflow: ["amount"],
  holding: ["marketValueTry", "quantity", "costTry", "unitPrice", "fxAtTradeDate", "costUsdHistorical"],
  holdingTrade: ["quantity", "unitPrice", "feeAmount", "fxAtTradeDate"],
  corporateAction: [
    "ratioNumerator",
    "ratioDenominator",
    "ratePct",
    "subscriptionPrice",
    "commission",
    "usdTryRate",
    "preQuantity",
    "postQuantity",
  ],
  debt: ["remainingAmount", "monthlyPayment", "totalInstallments", "remainingInstallments", "dueDay"],
  termDeposit: ["principal", "annualGrossRate", "withholdingTaxRate"],
  besContract: [
    "participantPrincipalTry",
    "statePrincipalTry",
    "pendingContributionTry",
    "recurringPlan.amountTry",
    "recurringPlan.dayOfMonth",
    "recurringPlan.settlementDays",
    "funds[].weightPercent",
  ],
  besPending: ["amountTry", "settlementDays"],
  recurringTemplate: ["dayOfMonth", "revisions[].amount"],
  dividend: ["grossAmount", "withholdingTax", "fxRateTry"],
  portfolio: [],
  customCategory: [],
  quickEntry: ["amount", "quantity", "unitPrice", "costTry", "fxAtTradeDate", "costUsdHistorical"],
  snapshot: ["netWorth"],
};

function setNestedField(obj: Record<string, unknown>, fieldPath: string, value: unknown): Record<string, unknown> {
  const clone = structuredClone(obj);
  if (fieldPath.includes("[].")) {
    const [arrKey, prop] = fieldPath.split("[].");
    clone[arrKey] = [{ [prop]: value }];
    return clone;
  }
  if (fieldPath.includes(".")) {
    const [parent, prop] = fieldPath.split(".");
    clone[parent] = { [prop]: value };
    return clone;
  }
  clone[fieldPath] = value;
  return clone;
}

describe("KR-KARMASIKLIK-01-EK3 — T2 Sayısal Alan Eşitliği ve Tam Kapsam", () => {
  const kinds = Object.keys(EXPECTED_NUMERIC_KEYS) as Array<keyof typeof EXPECTED_NUMERIC_KEYS>;

  it("DIFF_NUMERIC_KEYS tablosu elle yazılan beklenen listeyle tür ve alan bazında birebir eşleşir", () => {
    expect(Object.keys(DIFF_NUMERIC_KEYS).sort()).toEqual([...kinds].sort());
    for (const kind of kinds) {
      expect([...DIFF_NUMERIC_KEYS[kind]].sort(), `${kind} alani uyusmuyor`).toEqual(
        [...EXPECTED_NUMERIC_KEYS[kind]].sort(),
      );
    }
  });

  for (const kind of kinds) {
    const fields = EXPECTED_NUMERIC_KEYS[kind].filter((f) => !DIFF_IGNORED_KEYS[kind].has(f));
    if (fields.length === 0) continue;

    it(`D4 (${kind}): beklenen her sayısal alan ham değerlerde Decimal ile eşitlenir ve yuvarlanmaz`, () => {
      for (const field of fields) {
        const aEqual = setNestedField({}, field, "1,5");
        const bEqual = setNestedField({}, field, "1.50");
        expect(
          areRecordsSemanticallyEqual(aEqual, bEqual, DIFF_IGNORED_KEYS[kind], DIFF_NUMERIC_KEYS[kind]),
          `${kind}.${field} 1,5 vs 1.50 esit olmali`,
        ).toBe(true);

        const aPrec = setNestedField({}, field, "1.000000001");
        const bPrec = setNestedField({}, field, "1.000000002");
        expect(
          areRecordsSemanticallyEqual(aPrec, bPrec, DIFF_IGNORED_KEYS[kind], DIFF_NUMERIC_KEYS[kind]),
          `${kind}.${field} 1.000000001 vs 1.000000002 farkli olmali`,
        ).toBe(false);

        const aThousand = setNestedField({}, field, "1.000,50");
        const bPlain = setNestedField({}, field, "1000.50");
        expect(
          areRecordsSemanticallyEqual(aThousand, bPlain, DIFF_IGNORED_KEYS[kind], DIFF_NUMERIC_KEYS[kind]),
          `${kind}.${field} binlik ayiricili metin sayi sayilmamali`,
        ).toBe(false);
      }
    });
  }

  it("D3/D4 uçtan uca: kurumsal işlem ham alanı computeBackupStateDiff ile yuvarlamadan ve tek virgülle sınanır", () => {
    const base = makeRichState();
    const holding = base.holdings[0]!;
    const action = holding.corporateActions![0]!;

    const commaSame = computeBackupStateDiff(
      { ...base, holdings: [{ ...holding, corporateActions: [{ ...action, ratioNumerator: "1,5" }] }] },
      { ...base, holdings: [{ ...holding, corporateActions: [{ ...action, ratioNumerator: "1.5" }] }] },
    );
    expect(commaSame.hasVisibleChanges).toBe(false);

    const exactDiff = computeBackupStateDiff(
      { ...base, holdings: [{ ...holding, corporateActions: [{ ...action, subscriptionPrice: "1.000000001" }] }] },
      { ...base, holdings: [{ ...holding, corporateActions: [{ ...action, subscriptionPrice: "1.000000002" }] }] },
    );
    expect(exactDiff.changed.some((e) => e.key === "corp:h-1:ca-1")).toBe(true);
  });
});
