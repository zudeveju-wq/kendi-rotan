import { describe, expect, it } from "vitest";
import {
  expenseCategoryColor,
  incomeCategoryColor,
} from "../src/components/fire/cashflowLabels";
import type { CashflowCategory } from "../src/core/finance";

const BUILTIN_EXPENSE_CATEGORIES: CashflowCategory[] = [
  "HOUSING",
  "FOOD",
  "TRANSPORT",
  "UTILITIES",
  "HEALTH",
  "EDUCATION",
  "ENTERTAINMENT",
  "INVESTMENT",
  "LOAN_INSTALLMENT",
  "CREDIT_CARD",
  "OTHER_EXPENSE",
];

const BUILTIN_INCOME_CATEGORIES: CashflowCategory[] = [
  "SALARY",
  "DIVIDEND",
  "FREELANCE",
  "RENTAL",
  "OTHER_INCOME",
];

describe("Kategori Dağılımı renk ayrımı", () => {
  it("tüm yerleşik gider kategorileri birbirinden benzersiz renkler döndürür", () => {
    const colors = BUILTIN_EXPENSE_CATEGORIES.map((category) =>
      expenseCategoryColor(category, []),
    );
    expect(new Set(colors).size).toBe(BUILTIN_EXPENSE_CATEGORIES.length);
  });

  it("tüm yerleşik gelir kategorileri birbirinden benzersiz renkler döndürür", () => {
    const colors = BUILTIN_INCOME_CATEGORIES.map((category) =>
      incomeCategoryColor(category, []),
    );
    expect(new Set(colors).size).toBe(BUILTIN_INCOME_CATEGORIES.length);
  });

  it("Konut/Kira, Yatırım ve Gıda birbirinden farklı renkler alır", () => {
    const housing = expenseCategoryColor("HOUSING", []);
    const investment = expenseCategoryColor("INVESTMENT", []);
    const food = expenseCategoryColor("FOOD", []);
    expect(housing).not.toBe(investment);
    expect(housing).not.toBe(food);
    expect(investment).not.toBe(food);
  });
});
