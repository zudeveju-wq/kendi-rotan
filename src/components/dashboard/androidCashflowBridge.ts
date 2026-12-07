"use client";

import { useEffect } from "react";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { toDecimal } from "@/core/finance";
import { convertTryToDisplay, type DisplayCurrency } from "./usePortfolioStore";
import type { ActiveMonthCashflowSummary } from "./dashboardInsights";

export interface AndroidCashflowSummaryPayload {
  month: string;
  currency: DisplayCurrency;
  masked: boolean;
  totalIncome: string | null;
  totalExpense: string | null;
  netCashflow: string | null;
  savingsRatePct: string | null;
}

interface KendiRotanAndroidBridge {
  updateCashflowSummary?: (jsonPayload: string) => void;
}

interface WindowWithAndroidBridge extends Window {
  KendiRotanAndroid?: KendiRotanAndroidBridge;
}

/**
 * Android ana ekran widget'i icin aylik gelir-gider ozetini olusturur.
 * Kasa kilitliyken veya Gizlilik Modu acikken tutarlari null (maskeli) dondurur.
 */
export function buildAndroidCashflowSummaryPayload(input: {
  monthFlow: ActiveMonthCashflowSummary;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  masked: boolean;
}): AndroidCashflowSummaryPayload {
  const { monthFlow, displayCurrency, usdTryRate, masked } = input;
  const month = monthFlow.activeMonth;
  if (masked) {
    return {
      month,
      currency: displayCurrency,
      masked: true,
      totalIncome: null,
      totalExpense: null,
      netCashflow: null,
      savingsRatePct: null,
    };
  }

  const totalExpenseTry = toDecimal(monthFlow.totalIncome)
    .minus(toDecimal(monthFlow.netCashflow))
    .toFixed(2);

  return {
    month,
    currency: displayCurrency,
    masked: false,
    totalIncome: convertTryToDisplay(monthFlow.totalIncome, displayCurrency, usdTryRate),
    totalExpense: convertTryToDisplay(totalExpenseTry, displayCurrency, usdTryRate),
    netCashflow: convertTryToDisplay(monthFlow.netCashflow, displayCurrency, usdTryRate),
    savingsRatePct: monthFlow.savingsRatePct,
  };
}

/**
 * Android WebView JavascriptInterface koprusu mevcutsa ozet JSON'unu iletir.
 */
export function publishAndroidCashflowSummary(payload: AndroidCashflowSummaryPayload): void {
  if (typeof window === "undefined") {
    return;
  }
  const bridge = (window as WindowWithAndroidBridge).KendiRotanAndroid;
  if (typeof bridge?.updateCashflowSummary !== "function") {
    return;
  }
  try {
    bridge.updateCashflowSummary(JSON.stringify(payload));
  } catch {
    // Native bridge hatasi web deneyimini bozmaz
  }
}

export function useAndroidCashflowWidgetBridge(input: {
  hydrated: boolean;
  isVaultLocked: boolean;
  monthFlow: ActiveMonthCashflowSummary;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
}): void {
  const { isPrivacyMode } = usePrivacy();
  const { hydrated, isVaultLocked, monthFlow, displayCurrency, usdTryRate } = input;

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const payload = buildAndroidCashflowSummaryPayload({
      monthFlow,
      displayCurrency,
      usdTryRate,
      masked: isVaultLocked || isPrivacyMode,
    });
    publishAndroidCashflowSummary(payload);
  }, [hydrated, isVaultLocked, isPrivacyMode, monthFlow, displayCurrency, usdTryRate]);
}
