import Decimal from "decimal.js";
import { isValidIsoDate } from "./cashflowEngine";
import type { OhlcPoint } from "./marketChartData";
import {
  lockedQuoteCurrency,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  type LookupMarketName,
} from "./marketValuation";
import type { AssetClass, AssetSubType } from "./assetClasses";
import type { CurrencyCode } from "./types";

const ZERO = new Decimal(0);

export interface HistoricalPortfolioTradeInput {
  side: "buy" | "sell";
  tradeDate: string;
  quantity: string;
}

export interface HistoricalPortfolioHoldingInput {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
  quantity: string;
  marketValueTry: string;
  costTry: string;
  tradeDate?: string;
  trades?: ReadonlyArray<HistoricalPortfolioTradeInput>;
}

export interface BuildRealPortfolioHistoryInput {
  holdings: ReadonlyArray<HistoricalPortfolioHoldingInput>;
  priceHistories: Readonly<Record<string, ReadonlyArray<OhlcPoint>>>;
  usdTryHistory?: ReadonlyArray<OhlcPoint>;
  currentUsdTryRate: string;
  currentPortfolioTry: string;
  displayCurrency?: CurrencyCode;
  todayIsoDate: string;
}

interface NormalizedPoint {
  time: string | number;
  timeMs: number;
  isoDate: string;
  close: Decimal;
}

export function portfolioHistoryAssetKey(market: LookupMarketName, symbol: string): string {
  return `${market}:${symbol.trim().toUpperCase()}`;
}

export function resolveHoldingHistoryTarget(holding: {
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
}): { market: LookupMarketName; symbol: string; key: string; quoteCurrency: CurrencyCode } | null {
  const market = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
  if (!market) {
    return null;
  }
  const symbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
  if (!symbol) {
    return null;
  }
  return {
    market,
    symbol,
    key: portfolioHistoryAssetKey(market, symbol),
    quoteCurrency: lockedQuoteCurrency(market),
  };
}

function toSafeDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number" && !Number.isFinite(raw)) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  try {
    const dec = new Decimal(raw as Decimal.Value);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

function toIsoDateFromMs(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parsePointTime(time: string | number): { timeMs: number; isoDate: string } | null {
  if (typeof time === "number" && Number.isFinite(time) && time > 0) {
    const ms = time > 1e12 ? time : time * 1000;
    return { timeMs: ms, isoDate: toIsoDateFromMs(ms) };
  }
  if (typeof time === "string") {
    const trimmed = time.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        const ms = num > 1e12 ? num : num * 1000;
        return { timeMs: ms, isoDate: toIsoDateFromMs(ms) };
      }
    }
    const isoPrefix = trimmed.slice(0, 10);
    if (isValidIsoDate(isoPrefix)) {
      const ms = trimmed.length === 10 ? Date.parse(`${isoPrefix}T00:00:00Z`) : Date.parse(trimmed);
      if (Number.isFinite(ms)) {
        return { timeMs: ms, isoDate: toIsoDateFromMs(ms) };
      }
    }
  }
  return null;
}

function normalizeHistorySeries(points: ReadonlyArray<OhlcPoint> | undefined): NormalizedPoint[] {
  if (!points || points.length === 0) return [];
  const byTime = new Map<string | number, NormalizedPoint>();
  for (const pt of points) {
    const parsed = parsePointTime(pt.time);
    const closeDec = toSafeDecimal(pt.close);
    if (!parsed || !closeDec || closeDec.lte(0)) continue;
    byTime.set(pt.time, {
      time: pt.time,
      timeMs: parsed.timeMs,
      isoDate: parsed.isoDate,
      close: closeDec,
    });
  }
  return Array.from(byTime.values()).sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Verilen zaman noktasi icin serideki en yakin (timeMs <= targetMs, yoksa ayni gun) kapanisi bulur.
 */
function findPriceAtOrBefore(
  series: ReadonlyArray<NormalizedPoint>,
  targetMs: number,
  targetIsoDate: string,
): Decimal | null {
  if (series.length === 0) return null;

  let best: NormalizedPoint | null = null;
  for (let i = 0; i < series.length; i += 1) {
    const pt = series[i]!;
    if (pt.timeMs <= targetMs || pt.isoDate <= targetIsoDate) {
      best = pt;
    } else {
      break;
    }
  }
  return best ? best.close : null;
}

/**
 * Belirli bir tarihte (isoDate) varligin acik adedini islem defterine veya alis tarihine gore hesaplar.
 * Alis tarihinden once adet 0'dir; kismi alim/satim defteri varsa o tarihe kadar olan net acik adedi doner.
 */
export function computeHoldingQuantityAtDate(
  holding: Pick<HistoricalPortfolioHoldingInput, "quantity" | "tradeDate" | "trades">,
  isoDate: string,
): Decimal {
  if (holding.trades && holding.trades.length > 0) {
    const sortedTrades = [...holding.trades]
      .filter((t) => isValidIsoDate(t.tradeDate))
      .sort((a, b) => {
        if (a.tradeDate !== b.tradeDate) return a.tradeDate < b.tradeDate ? -1 : 1;
        if (a.side !== b.side) return a.side === "buy" ? -1 : 1;
        return 0;
      });

    let qty = ZERO;
    for (const trade of sortedTrades) {
      if (trade.tradeDate > isoDate) break;
      const tradeQty = toSafeDecimal(trade.quantity);
      if (!tradeQty || tradeQty.lte(0)) continue;
      if (trade.side === "buy") {
        qty = qty.plus(tradeQty);
      } else {
        qty = Decimal.max(ZERO, qty.minus(tradeQty));
      }
    }
    return qty;
  }

  const currentQty = toSafeDecimal(holding.quantity);
  if (!currentQty || currentQty.lte(0)) {
    return ZERO;
  }
  if (holding.tradeDate && isValidIsoDate(holding.tradeDate) && isoDate < holding.tradeDate) {
    return ZERO;
  }
  return currentQty;
}

/**
 * Tarihcesi gelmeyen varliklar icin Poka-Yoke: sifira dusurmek yerine son bilinen birim TL degerini tasir.
 */
function fallbackUnitValueTry(holding: HistoricalPortfolioHoldingInput): Decimal {
  const qty = toSafeDecimal(holding.quantity);
  const marketVal = toSafeDecimal(holding.marketValueTry);
  const costVal = toSafeDecimal(holding.costTry);

  if (qty && qty.gt(0)) {
    if (marketVal && marketVal.gt(0)) {
      return marketVal.div(qty);
    }
    if (costVal && costVal.gt(0)) {
      return costVal.div(qty);
    }
  }
  return ZERO;
}

type TimelineSlot = { time: string | number; timeMs: number; isoDate: string };

/** Gün içi veya Unix saniye varsa eksen sayısal; aksi halde yalnızca YYYY-MM-DD. */
function axisUsesUnixSeconds(seriesList: ReadonlyArray<ReadonlyArray<NormalizedPoint>>): boolean {
  const secByDay = new Map<string, number>();
  for (const series of seriesList) {
    for (const pt of series) {
      const raw = pt.time;
      if (typeof raw === "number" || (typeof raw === "string" && /^\d+$/.test(raw.trim()))) return true;
      const sec = Math.floor(pt.timeMs / 1000);
      const prev = secByDay.get(pt.isoDate);
      if (prev !== undefined && prev !== sec) return true;
      secByDay.set(pt.isoDate, sec);
    }
  }
  return false;
}

function rememberSlot(map: Map<string | number, TimelineSlot>, slot: TimelineSlot): void {
  const prev = map.get(slot.time);
  if (!prev || slot.timeMs >= prev.timeMs) map.set(slot.time, slot);
}

function buildTimeline(
  holdingSeriesList: ReadonlyArray<NormalizedPoint[]>,
  todayIsoDate: string,
): TimelineSlot[] {
  const unix = axisUsesUnixSeconds(holdingSeriesList);
  const timelineMap = new Map<string | number, TimelineSlot>();
  for (const series of holdingSeriesList) {
    for (const pt of series) {
      if (unix) {
        rememberSlot(timelineMap, {
          time: Math.floor(pt.timeMs / 1000),
          timeMs: pt.timeMs,
          isoDate: pt.isoDate,
        });
      } else {
        const midnight = Date.parse(`${pt.isoDate}T00:00:00Z`);
        rememberSlot(timelineMap, {
          time: pt.isoDate,
          timeMs: Number.isFinite(midnight) ? midnight : pt.timeMs,
          isoDate: pt.isoDate,
        });
      }
    }
  }

  const strict: TimelineSlot[] = [];
  for (const slot of Array.from(timelineMap.values()).sort((a, b) => a.timeMs - b.timeMs)) {
    const prev = strict[strict.length - 1];
    if (prev && !(slot.timeMs > prev.timeMs && slot.time !== prev.time)) continue;
    strict.push(slot);
  }

  const todayMs = Date.parse(`${todayIsoDate}T00:00:00Z`);
  const safeTodayMs = Number.isFinite(todayMs) ? todayMs : Date.now();
  if (strict.length === 0) {
    if (!unix) return [{ time: todayIsoDate, timeMs: safeTodayMs, isoDate: todayIsoDate }];
    const sec = Math.floor(safeTodayMs / 1000);
    return [{ time: sec, timeMs: sec * 1000, isoDate: todayIsoDate }];
  }

  const last = strict[strict.length - 1]!;
  if (last.isoDate < todayIsoDate) {
    if (unix) {
      const sec = Math.max(Math.floor(safeTodayMs / 1000), Math.floor(last.timeMs / 1000) + 1);
      strict.push({ time: sec, timeMs: sec * 1000, isoDate: todayIsoDate });
    } else {
      strict.push({
        time: todayIsoDate,
        timeMs: Math.max(safeTodayMs, last.timeMs + 1),
        isoDate: todayIsoDate,
      });
    }
  }
  return strict;
}

/**
 * Portfoydeki varliklarin gercek piyasa kapanislari, USD/TRY kur tarihcesi ve islem tarihleri
 * uzerinden Decimal hassasiyetli tarihsel portfoy deger serisi uretir.
 * Son nokta her zaman Ozet'teki canli Toplam Net Varlik (currentPortfolioTry) ile tutarlidir.
 */
export function buildRealPortfolioHistory(
  input: BuildRealPortfolioHistoryInput,
): OhlcPoint[] {
  const currentTotalTry = toSafeDecimal(input.currentPortfolioTry);
  const fallbackFx = toSafeDecimal(input.currentUsdTryRate);
  const safeFallbackFx = fallbackFx && fallbackFx.gt(0) ? fallbackFx : new Decimal("1");
  const displayCurrency = input.displayCurrency === "USD" ? "USD" : "TRY";

  if (!currentTotalTry || currentTotalTry.lte(0) || input.holdings.length === 0) {
    return [];
  }

  const normalizedUsdTry = normalizeHistorySeries(input.usdTryHistory);

  const preparedHoldings = input.holdings.map((holding) => {
    const target = resolveHoldingHistoryTarget(holding);
    const rawSeries = target ? input.priceHistories[target.key] : undefined;
    const series = normalizeHistorySeries(rawSeries);
    const unitFallbackTry = fallbackUnitValueTry(holding);
    return {
      holding,
      quoteCurrency: target ? target.quoteCurrency : ("TRY" as CurrencyCode),
      series,
      unitFallbackTry,
    };
  });

  const timeline = buildTimeline(
    preparedHoldings.map((item) => item.series),
    input.todayIsoDate,
  );

  const currentDisplayEnd =
    displayCurrency === "USD" ? currentTotalTry.div(safeFallbackFx) : currentTotalTry;

  const points: OhlcPoint[] = [];
  let prevClose: Decimal | null = null;

  for (let i = 0; i < timeline.length; i += 1) {
    const slot = timeline[i]!;
    const isLast = i === timeline.length - 1;
    const fxAtT =
      findPriceAtOrBefore(normalizedUsdTry, slot.timeMs, slot.isoDate) ?? safeFallbackFx;

    let closeDec: Decimal;
    if (isLast) {
      closeDec = currentDisplayEnd;
    } else {
      let totalTry = ZERO;
      for (const item of preparedHoldings) {
        const qtyAtT = computeHoldingQuantityAtDate(item.holding, slot.isoDate);
        if (qtyAtT.lte(0)) continue;

        const histPrice = findPriceAtOrBefore(item.series, slot.timeMs, slot.isoDate);
        if (histPrice !== null) {
          const valueTry =
            item.quoteCurrency === "USD"
              ? qtyAtT.mul(histPrice).mul(fxAtT)
              : qtyAtT.mul(histPrice);
          totalTry = totalTry.plus(valueTry);
        } else if (item.series.length === 0) {
          // Poka-Yoke: Tarihcesi gelmeyen ozel/manuel varlik veya API hatasi -> sifira dusurme
          totalTry = totalTry.plus(qtyAtT.mul(item.unitFallbackTry));
        } else {
          // Varlik alinmis ama piyasa tarihcesi henuz o gunden baslamamissa Poka-Yoke fallback
          totalTry = totalTry.plus(qtyAtT.mul(item.unitFallbackTry));
        }
      }

      closeDec = displayCurrency === "USD" ? totalTry.div(fxAtT) : totalTry;
    }

    const openDec = prevClose ?? closeDec;
    const highDec = Decimal.max(openDec, closeDec);
    const lowDec = Decimal.min(openDec, closeDec);
    const closeNum = Number(closeDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));

    points.push({
      time: slot.time,
      open: Number(openDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      high: Number(highDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      low: Number(lowDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      close: closeNum,
      value: closeNum,
    });
    prevClose = closeDec;
  }

  return points;
}
