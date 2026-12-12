"use client";

import React from "react";
import {
  PRIVACY_MASK,
  formatMoney,
  formatPercentageMetric,
  formatUnitPrice,
  type CurrencyCode,
  type DecimalInput,
} from "@/core/finance";
import { usePrivacy } from "./PrivacyProvider";

export interface MaskedAmountProps {
  amount: DecimalInput;
  currency?: CurrencyCode;
  className?: string;
  /** Override verilirse baglam yerine bu deger kullanilir (test ve SSR kolayligi). */
  forcePrivate?: boolean;
}

/**
 * Parasal tutari deterministic bicimde formatlar; gizlilik modu acikken DOM'a ham sayi sizdirmadan "****" olarak render eder.
 */
export function MaskedAmount({
  amount,
  currency = "TRY",
  className,
  forcePrivate,
}: MaskedAmountProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  if (masked) {
    return (
      <span
        className={["whitespace-nowrap", className].filter(Boolean).join(" ")}
        data-privacy-masked="true"
        aria-label="Gizli tutar"
      >
        {PRIVACY_MASK}
      </span>
    );
  }

  return (
    <span className={["whitespace-nowrap", className].filter(Boolean).join(" ")} data-privacy-masked="false">
      {formatMoney(amount, currency, false)}
    </span>
  );
}

export interface MaskedUnitPriceProps extends MaskedAmountProps {
  maxDigits?: number;
}

/**
 * Birim fiyat ve ağırlıklı ortalama birim maliyeti (WAC) 2 ondalığa yuvarlamadan
 * hassas biçimde (örn. 0,9985 USD / 0,0866 USD / 0,10981 USD) render eder;
 * gizlilik modu açıkken DOM'a ham sayı sızdırmadan "****" gösterir.
 */
export function MaskedUnitPrice({
  amount,
  currency = "TRY",
  className,
  forcePrivate,
  maxDigits = 8,
}: MaskedUnitPriceProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  if (masked) {
    return (
      <span
        className={className}
        data-privacy-masked="true"
        aria-label="Gizli birim fiyat"
      >
        {PRIVACY_MASK}
      </span>
    );
  }

  return (
    <span className={className} data-privacy-masked="false">
      {formatUnitPrice(amount, currency, false, maxDigits)}
    </span>
  );
}

export interface MaskedMetricProps {
  value: DecimalInput;
  isPercentage?: boolean;
  maskWhenPrivate?: boolean;
  className?: string;
  forcePrivate?: boolean;
}

/**
 * Hassas metrikleri veya yuzdeleri gizlilik moduna gore maskeler.
 */
export function MaskedMetric({
  value,
  isPercentage = false,
  maskWhenPrivate = true,
  className,
  forcePrivate,
}: MaskedMetricProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = (forcePrivate ?? isPrivacyMode) && maskWhenPrivate;

  if (masked) {
    return (
      <span
        className={className}
        data-privacy-masked="true"
        aria-label="Gizli metrik"
      >
        {PRIVACY_MASK}
      </span>
    );
  }

  const display = isPercentage
    ? formatPercentageMetric(value, false, false)
    : String(value);

  return (
    <span className={className} data-privacy-masked="false">
      {display}
    </span>
  );
}
