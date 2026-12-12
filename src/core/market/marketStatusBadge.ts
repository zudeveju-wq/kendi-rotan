import {
  isBistSessionOpen,
  isCryptoAlwaysOpen,
  isIstanbulWeekday,
  isListedSessionOpen,
  isUsCashSessionOpen,
  formatIstanbulHhmm,
} from "./sessionCalendar";

export type MarketBadgeKind = "live" | "closed" | "cache" | "offline";

export interface SessionHoldingRef {
  assetClass: string;
  symbol: string;
}

export function formatMarketBadge(kind: MarketBadgeKind, at: Date): string {
  const hhmm = formatIstanbulHhmm(at);
  if (kind === "live") return `Canlı · ${hhmm}`;
  if (kind === "closed") return `Piyasa Kapalı · ${hhmm}`;
  if (kind === "cache") return `Önbellek · ${hhmm}`;
  return `Çevrimdışı · ${hhmm}`;
}

export function isHoldingSessionOpen(holding: SessionHoldingRef, now: Date): boolean {
  if (holding.assetClass === "CRYPTO") return isCryptoAlwaysOpen();
  if (holding.assetClass === "BIST") return isBistSessionOpen(now);
  if (holding.assetClass === "US_EQUITY") return isListedSessionOpen(holding.symbol, now);
  return false;
}

function isSessionAsset(assetClass: string): boolean {
  return assetClass === "CRYPTO" || assetClass === "BIST" || assetClass === "US_EQUITY";
}

export interface CategoryChangeLabel {
  label: string;
  isOpen: boolean;
  statusTitle: string;
}

/**
 * Varlik sinifina ve seans takvimine gore gunluk degisim etiketini cozer.
 * Dunya standardi: kapali piyasada kirmizi yerine notr gri nokta ve
 * "Son seans" / "Son is gunu" / "Son kapanis" ifadesi kullanilir.
 */
export function resolveCategoryChangeLabel(
  assetClass: string,
  now: Date = new Date(),
): CategoryChangeLabel {
  if (assetClass === "CRYPTO") {
    return { label: "Bugün", isOpen: true, statusTitle: "7/24 açık" };
  }
  if (assetClass === "FUND") {
    return { label: "Son iş günü", isOpen: false, statusTitle: "TEFAS/BEFAS günlük fiyat" };
  }
  if (assetClass === "BIST") {
    return isBistSessionOpen(now)
      ? { label: "Bugün", isOpen: true, statusTitle: "Seans açık" }
      : { label: "Son seans", isOpen: false, statusTitle: "Piyasa kapalı" };
  }
  if (assetClass === "US_EQUITY") {
    return isUsCashSessionOpen(now)
      ? { label: "Bugün", isOpen: true, statusTitle: "Seans açık" }
      : { label: "Son seans", isOpen: false, statusTitle: "Piyasa kapalı" };
  }
  return isIstanbulWeekday(now)
    ? { label: "Bugün", isOpen: true, statusTitle: "Piyasa açık" }
    : { label: "Son kapanış", isOpen: false, statusTitle: "Piyasa kapalı" };
}

/**
 * Canli akis, kapali piyasa onbellegi ve gercek ag kesintisini ayirir.
 * Kapali seansta gecerli fiyatlar bu fonksiyonda sifirlanmaz; yalnizca etiket secilir.
 */
export function resolvePortfolioBadge(
  holdings: ReadonlyArray<SessionHoldingRef>,
  now: Date,
  options: { online: boolean; networkError: boolean; liveFeedActive: boolean },
): { kind: MarketBadgeKind; statusMessage: string } {
  if (!options.online) {
    return { kind: "offline", statusMessage: formatMarketBadge("offline", now) };
  }
  if (options.liveFeedActive) {
    return { kind: "live", statusMessage: formatMarketBadge("live", now) };
  }
  if (options.networkError) {
    return { kind: "offline", statusMessage: formatMarketBadge("offline", now) };
  }
  const sessionHoldings = holdings.filter((holding) => isSessionAsset(holding.assetClass));
  const anyOpen = sessionHoldings.some((holding) => isHoldingSessionOpen(holding, now));
  if (sessionHoldings.length > 0 && !anyOpen) {
    return { kind: "closed", statusMessage: formatMarketBadge("closed", now) };
  }
  return { kind: "cache", statusMessage: formatMarketBadge("cache", now) };
}
