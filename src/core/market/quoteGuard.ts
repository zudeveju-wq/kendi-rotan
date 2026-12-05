import Decimal from "decimal.js";

const MIN_RATIO = new Decimal("0.2");
const MAX_RATIO = new Decimal("5");

/** Onceki fiyata gore 5 kattan buyuk veya %80'den derin sapmayi reddeder. Ilk kayitta false. */
export function isExtremePriceDeviation(
  previous: string | number | null | undefined,
  next: string,
): boolean {
  if (previous === null || previous === undefined || previous === "") {
    return false;
  }
  try {
    const prev = new Decimal(String(previous).trim().replace(",", "."));
    const nxt = new Decimal(next);
    if (!prev.isFinite() || !nxt.isFinite() || prev.lte(0) || nxt.lte(0)) {
      return false;
    }
    const ratio = nxt.div(prev);
    return ratio.lt(MIN_RATIO) || ratio.gt(MAX_RATIO);
  } catch {
    return false;
  }
}
