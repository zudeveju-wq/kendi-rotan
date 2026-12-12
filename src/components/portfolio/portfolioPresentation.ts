import Decimal from "decimal.js";

export type PortfolioViewMode = "value" | "pnl";

export const DONUT_VISIBLE_LIMIT = 7;
export const DONUT_OTHER_KEY = "DIGER";
export const DONUT_OTHER_LABEL = "Diğer";

export interface DonutSliceSource {
  key: string;
  label: string;
  valueTry: string;
}

export interface DonutSlice {
  assetClass: string;
  label: string;
  valueTry: string;
  allocationPct: string;
}

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

function money(raw: string): Decimal {
  try {
    const dec = new Decimal(raw);
    return dec.isFinite() ? dec : ZERO;
  } catch {
    return ZERO;
  }
}

/** Sembol ile ad aynıysa veya ad boşsa tek sembol; farklıysa ad ayrıca gösterilir. */
export function portfolioHoldingTitle(
  symbol: string,
  name?: string | null,
): { symbol: string; secondaryName: string | null } {
  const cleanSymbol = symbol.trim();
  const cleanName = (name ?? "").trim();
  if (
    cleanName.length === 0 ||
    cleanName.toLocaleUpperCase("tr-TR") === cleanSymbol.toLocaleUpperCase("tr-TR")
  ) {
    return { symbol: cleanSymbol, secondaryName: null };
  }
  return { symbol: cleanSymbol, secondaryName: cleanName };
}

function sameLabel(a: string, b: string): boolean {
  return a.trim().toLocaleUpperCase("tr-TR") === b.trim().toLocaleUpperCase("tr-TR");
}

function cryptoBase(symbol: string): { title: string; pair: string } {
  const compact = symbol.trim().toLocaleUpperCase("tr-TR").replace(/[-/\s]/g, "");
  if (compact.endsWith("USDT") && compact.length > 4) return { title: compact.slice(0, -4), pair: "USDT" };
  if (compact.endsWith("USDC") && compact.length > 4) return { title: compact.slice(0, -4), pair: "USDC" };
  if (compact.endsWith("BUSD") && compact.length > 4) return { title: compact.slice(0, -4), pair: "BUSD" };
  return { title: compact, pair: "USDT" };
}

function echoesSymbol(name: string, symbol: string, title: string): boolean {
  const tokens = name
    .toLocaleUpperCase("tr-TR")
    .split(/[^A-Z0-9]+/u)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return true;
  const allowed = new Set([
    symbol.trim().toLocaleUpperCase("tr-TR"),
    title,
    `${title}USDT`,
    `${title}USDC`,
    `${title}.IS`,
    `${title}.US`,
  ]);
  return tokens.every((token) => allowed.has(token));
}

export interface HoldingDetailHeading {
  title: string;
  subtitle: string;
  chip: string | null;
}

/** Çekmece başlığı: ham parite tekrar etmez; alt satır ad veya sınıf/parite etiketidir. */
export function holdingDetailHeading(input: {
  symbol: string;
  name?: string | null;
  assetClass: string;
  subType?: string | null;
}): HoldingDetailHeading {
  const symbol = input.symbol.trim();
  const crypto = input.assetClass === "CRYPTO" ? cryptoBase(symbol) : null;
  const title = crypto ? crypto.title : holdingDisplaySymbol(symbol);
  const upper = symbol.toLocaleUpperCase("tr-TR");
  const pair = crypto
    ? `Kripto · ${crypto.pair}`
    : input.assetClass === "BIST"
      ? "BIST · TRY"
      : input.assetClass === "US_EQUITY"
        ? "ABD · USD"
        : input.assetClass === "FUND"
          ? input.subType === "EMEKLILIK"
            ? "BEFAS · TRY"
            : "Fon · TRY"
          : input.assetClass === "COMMODITY"
            ? upper.includes("GUMUS") || upper.includes("SILVER")
              ? "Emtia · TRY"
              : "Altın · TRY"
            : input.assetClass === "FX"
              ? "Döviz · TRY"
              : input.assetClass === "EUROBOND"
                ? "Eurobond · USD"
                : "Nakit · TRY";
  const name = (input.name ?? "").trim();
  const readable =
    name.length > 0 && !sameLabel(name, symbol) && !sameLabel(name, title) && !echoesSymbol(name, symbol, title);
  return { title, subtitle: readable ? name : pair, chip: readable ? pair : null };
}

/** Kripto 7/24 piyasada 24s; seanslı varlıklarda günlük etiket. */
export function dailyChangeLabel(assetClass: string): "24s Değişim" | "Günlük Değişim" {
  return assetClass === "CRYPTO" ? "24s Değişim" : "Günlük Değişim";
}

/** tr-TR gruplama. `trimTrailing` sondaki sıfırları atar; kur satırı sabit hane tutar. */
export function formatTrDecimal(raw: string, maxFraction = 8, trimTrailing = true): string {
  let dec: Decimal;
  try {
    dec = new Decimal(raw);
  } catch {
    return "0";
  }
  if (!dec.isFinite()) return "0";
  const digits = Math.max(0, Math.min(8, maxFraction));
  const fixed = dec.abs().toDecimalPlaces(digits, Decimal.ROUND_HALF_UP).toFixed(digits);
  const [intPart, fracRaw] = fixed.split(".");
  let frac = fracRaw ?? "";
  if (trimTrailing) frac = frac.replace(/0+$/, "");
  const grouped = (intPart ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const body = frac.length > 0 ? `${grouped},${frac}` : grouped;
  return dec.isNegative() ? `-${body}` : body;
}

export function formatTrQuantity(raw: string): string {
  return formatTrDecimal(raw, 8, true);
}

export function formatTrRate(raw: string): string {
  return formatTrDecimal(raw, 4, false);
}

export function unitPriceTry(marketValueTry: string, quantity: string): string {
  const qty = money(quantity);
  const value = money(marketValueTry);
  if (qty.lte(0)) return "0.0000";
  const unit = value.div(qty);
  const abs = unit.abs();
  if (abs.lt("0.0001")) {
    return unit.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
  }
  if (abs.lt("0.01")) {
    return unit.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
  }
  const fixed8 = unit.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
  const tailZeroCount = abs.lt(1) ? 2 : 4;
  if (fixed8.endsWith("0".repeat(tailZeroCount))) {
    const trimmed = fixed8.replace(/0+$/, "");
    const dotIdx = trimmed.indexOf(".");
    const sigDigits = dotIdx >= 0 ? trimmed.length - dotIdx - 1 : 0;
    const digits = Math.max(abs.lt(1) ? 4 : 2, sigDigits);
    return unit.toDecimalPlaces(digits, Decimal.ROUND_HALF_UP).toFixed(digits);
  }
  const fallbackScale = abs.lt(1) ? 4 : 2;
  return unit.toDecimalPlaces(fallbackScale, Decimal.ROUND_HALF_UP).toFixed(fallbackScale);
}

export function unrealizedPnl(marketValueTry: string, costTry: string): {
  pnlTry: string;
  pnlPct: string;
  positive: boolean;
} {
  const value = money(marketValueTry);
  const cost = money(costTry);
  const pnl = value.minus(cost);
  const pct = cost.gt(0) ? pnl.div(cost).mul(HUNDRED) : ZERO;
  return {
    pnlTry: pnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    pnlPct: pct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    positive: pnl.gte(0),
  };
}

/**
 * 8+ dilimde etiket çakışmasını keser: değere göre ilk 7 dilim kalır, kuyruk `Diğer` olur.
 */
export function buildDonutSlices(
  sources: ReadonlyArray<DonutSliceSource>,
  visibleLimit = DONUT_VISIBLE_LIMIT,
): DonutSlice[] {
  const ranked = sources
    .map((source) => ({ ...source, value: money(source.valueTry) }))
    .filter((source) => source.value.gt(0))
    .sort((a, b) => {
      const diff = b.value.minus(a.value);
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.label.localeCompare(b.label, "tr");
    });

  const total = ranked.reduce((acc, source) => acc.plus(source.value), ZERO);
  const rollup = ranked.length >= visibleLimit + 1;
  const head = rollup ? ranked.slice(0, visibleLimit) : ranked;
  const tail = rollup ? ranked.slice(visibleLimit) : [];
  const rows: Array<{ key: string; label: string; value: Decimal }> = head.map((source) => ({
    key: source.key,
    label: source.label,
    value: source.value,
  }));

  if (tail.length > 0) {
    rows.push({
      key: DONUT_OTHER_KEY,
      label: DONUT_OTHER_LABEL,
      value: tail.reduce((acc, source) => acc.plus(source.value), ZERO),
    });
  }

  return rows.map((row) => ({
    assetClass: row.key,
    label: row.label,
    valueTry: row.value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    allocationPct: total.gt(0)
      ? row.value.div(total).mul(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
      : "0.00",
  }));
}

/** BIST/kripto sonekini ayırır: THYAO.IS → THYAO, BTCUSDT → BTC. */
export function holdingDisplaySymbol(symbol: string): string {
  const trimmed = symbol.trim();
  const upper = trimmed.toUpperCase();
  if (upper.endsWith(".IS") || upper.endsWith(".US")) return trimmed.slice(0, -3);
  if (upper.endsWith("USDT") && upper.length > 4) return trimmed.slice(0, -4);
  return trimmed;
}

export function holdingQuoteSuffix(assetClass: string, currency: string): string {
  if (assetClass === "CRYPTO") return "/USDT";
  if (assetClass === "US_EQUITY" || currency === "USD") return "/USD";
  if (currency === "EUR") return "/EUR";
  return "/TRY";
}

export function tryToUsd(valueTry: string, usdTryRate: string): string {
  const fx = money(usdTryRate);
  if (!fx.gt(0)) return "0.00";
  return money(valueTry).div(fx).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export type MetricTone = "positive" | "negative" | "flat";

export function metricTone(raw: string): MetricTone {
  const dec = money(raw);
  if (dec.isZero()) return "flat";
  return dec.gt(0) ? "positive" : "negative";
}

export function signedPctLabel(raw: string): string {
  const dec = money(raw);
  const body = dec.abs().toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2).replace(".", ",");
  if (dec.isZero()) return `${body}%`;
  return `${dec.gt(0) ? "+" : "-"}${body}%`;
}

function sharePct(partTry: string, totalTry: string): string {
  const part = money(partTry);
  const total = money(totalTry);
  if (part.lte(0) || total.lte(0)) return "0.00";
  const pct = part.div(total).mul(HUNDRED);
  const clamped = pct.gt(HUNDRED) ? HUNDRED : pct;
  return clamped.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Tek bir varlığın toplam portföy içindeki ağırlığını (%) decimal.js ile hesaplar. */
export function holdingPortfolioSharePct(
  holdingValueTry: string,
  totalPortfolioValueTry: string,
): string {
  return sharePct(holdingValueTry, totalPortfolioValueTry);
}

/** Tek bir varlığın ait olduğu kategori içindeki ağırlığını (%) decimal.js ile hesaplar. */
export function holdingCategorySharePct(
  holdingValueTry: string,
  categoryTotalValueTry: string,
): string {
  return sharePct(holdingValueTry, categoryTotalValueTry);
}

/** Yüzde payını Türkçe ondalık biçiminde döndürür (`%25,00`). */
export function formatSharePctLabel(pct: string): string {
  return `%${money(pct).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2).replace(".", ",")}`;
}

/** Yüzde payını tek ondalıklı kompakt Türkçe biçimde döndürür (`25,0`). */
export function formatCompactPct(rawPct: string): string {
  return money(rawPct).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1).replace(".", ",");
}

export const STALE_PRICE_THRESHOLD_MS = 24 * 60 * 60 * 1000;
export const STALE_FUND_THRESHOLD_MS = 36 * 60 * 60 * 1000;
export const STALE_PRICE_LABEL = "Fiyat >24s eski";

const TR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** UTC+3 (Türkiye) takvimine göre Cumartesi 00:00–Pazar 24:00 arasını hariç tutarak iş günü süresini döndürür. */
function weekdayElapsedMs(startMs: number, endMs: number): number {
  if (endMs <= startMs) return 0;
  const startTr = startMs + TR_UTC_OFFSET_MS;
  const endTr = endMs + TR_UTC_OFFSET_MS;
  const fullWeeks = Math.floor((endTr - startTr) / WEEK_MS);
  let elapsed = fullWeeks * 5 * DAY_MS;
  let cursor = startTr + fullWeeks * WEEK_MS;
  while (cursor < endTr) {
    const dayStart = Math.floor(cursor / DAY_MS) * DAY_MS;
    const segEnd = Math.min(endTr, dayStart + DAY_MS);
    const dayOfWeek = new Date(dayStart).getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      elapsed += segEnd - cursor;
    }
    cursor = segEnd;
  }
  return elapsed;
}

function parseTimestampMs(raw: string | null | undefined): number | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Varlığın son piyasa fiyatı güncellemesi eşik süreden eski ise true döndürür.
 * Nakit (TL_CASH) asla stale sayılmaz; hafta sonu kapalı piyasalarda Cumartesi-Pazar hariç tutulur.
 */
export function isHoldingPriceStale24h(
  holding: { assetClass?: string; priceAsOf?: string | null; staleSince?: string | null },
  nowMs = Date.now(),
): boolean {
  if (holding.assetClass === "TL_CASH") return false;
  const tsMs = parseTimestampMs(holding.priceAsOf) ?? parseTimestampMs(holding.staleSince);
  if (tsMs === null) return false;
  if (holding.assetClass === "CRYPTO") {
    return nowMs - tsMs > STALE_PRICE_THRESHOLD_MS;
  }
  const thresholdMs =
    holding.assetClass === "FUND" ? STALE_FUND_THRESHOLD_MS : STALE_PRICE_THRESHOLD_MS;
  return weekdayElapsedMs(tsMs, nowMs) > thresholdMs;
}
