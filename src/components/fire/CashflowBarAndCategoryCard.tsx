"use client";

import React from "react";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import type { CashflowSummary, MonthlyCashflowSummary } from "@/core/finance";
import { CashflowCategoryBreakdownCard } from "./CashflowCategoryBreakdownCard";
import { CashflowComboChartCard } from "./CashflowComboChartCard";
import type { CustomCashflowCategory } from "./customCashflowCategories";

export interface CashflowBarAndCategoryCardProps {
  monthlySummaries: MonthlyCashflowSummary[];
  selectedMonth: string;
  selectedMonthSummary: CashflowSummary;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onSelectMonth?: (month: string) => void;
  forcePrivate?: boolean;
}

/**
 * Seçili ayın Kategori Dağılımı ve Aylık Nakit Akışı Birleşik Grafiği (Combo Chart) kapsayıcısı.
 */
export function CashflowBarAndCategoryCard({
  monthlySummaries,
  selectedMonth,
  selectedMonthSummary,
  customCategories = [],
  onSelectMonth,
  forcePrivate,
}: CashflowBarAndCategoryCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <CashflowCategoryBreakdownCard
        selectedMonth={selectedMonth}
        selectedMonthSummary={selectedMonthSummary}
        customCategories={customCategories}
        masked={masked}
      />
      <CashflowComboChartCard
        monthlySummaries={monthlySummaries}
        selectedMonth={selectedMonth}
        selectedMonthSummary={selectedMonthSummary}
        onSelectMonth={onSelectMonth}
        masked={masked}
      />
    </div>
  );
}
