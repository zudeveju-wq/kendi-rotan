import Decimal from "decimal.js";

export interface PartialProgress {
  widthPct: string;
  label: string;
  valueNow: number;
}

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const NINETY_NINE = new Decimal(99);
const HUNDRED = new Decimal(100);

function formatPlainDecimalPct(value: Decimal): string {
  const fixed = value.toFixed();
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

/**
 * Kısmi kredi kartı ödeme oranını tek bir Decimal kaynaktan parametresiz toFixed() ile CSS ve ARIA sınırları için üretir.
 * Sabit 8 basamak yuvarlaması veya sahte minimum genişlik uygulanmaz.
 */
export function computePartialProgress(
  paidDec: Decimal,
  remainingDec: Decimal,
): PartialProgress | null {
  const totalPeriodDec = paidDec.plus(remainingDec);
  if (!paidDec.gt(ZERO) || !remainingDec.gt(ZERO) || !totalPeriodDec.gt(ZERO)) return null;
  const rawPct = paidDec.div(totalPeriodDec).mul(HUNDRED);
  const clampedPct = rawPct.lt(ZERO) ? ZERO : rawPct.gt(HUNDRED) ? HUNDRED : rawPct;
  const label =
    clampedPct.gt(ZERO) && clampedPct.lt(ONE)
      ? "<%1 ödendi"
      : clampedPct.gt(NINETY_NINE) && clampedPct.lt(HUNDRED)
        ? ">%99 ödendi"
        : `%${clampedPct.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString()} ödendi`;
  const pctText = formatPlainDecimalPct(clampedPct);
  return {
    widthPct: `${pctText}%`,
    label,
    valueNow: Number(pctText),
  };
}
