import {
  createNeonHttpExecutor,
  getDatabaseStatus,
  parsePositiveNumeric,
  type AssetMarket,
  type CurrencyCode,
  type SqlExecutor,
} from "@/core/db";
import { ASSET_CLASSES, type AssetClass, type AssetSubType } from "@/core/finance";
import { COMMODITY_AND_FX_CATALOG } from "./commodityCatalog";
import { BIST_ETF_CATALOG, US_ETF_CATALOG } from "./etfCatalog";
import type { FetchLike, LookupMarket } from "./providerQuotes";
import { resolveWorldListing } from "./worldSymbols";

export interface SymbolSearchItem {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  market: LookupMarket;
  currency: CurrencyCode;
  lastPrice?: string | null;
}

const FONFIYAT_ALL_URL = "https://fonfiyat.com.tr/v1/funds.json?tip=all";
const FONFIYAT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FONFIYAT_TIMEOUT_MS = 5000;
const MAX_RESULTS = 10;
const BES_BLOCKED_TEFAS_CODES = new Set(["DAV", "DOV", "DRD", "DSD"]);

/** BES aramasında yalnızca BEFAS emeklilik fonları kalır; TEFAS serbest fonlar elenir. */
export function isBesPensionSearchHit(item: Pick<SymbolSearchItem, "symbol" | "market" | "subType">): boolean {
  const symbol = item.symbol.trim().toUpperCase();
  if (BES_BLOCKED_TEFAS_CODES.has(symbol)) return false;
  return item.market === "BEFAS" && item.subType === "EMEKLILIK";
}

let cachedFonfiyatItems: SymbolSearchItem[] | null = null;
let cachedFonfiyatAtMs = 0;

export function clearFonfiyatDirectoryCacheForTests(): void {
  cachedFonfiyatItems = null;
  cachedFonfiyatAtMs = 0;
}

export const CORE_SYMBOL_DIRECTORY: readonly SymbolSearchItem[] = [
  // Emtia & Doviz
  ...COMMODITY_AND_FX_CATALOG,
  // BIST & BIST BYF
  ...BIST_ETF_CATALOG,
  { symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "GARAN.IS", name: "Garanti BBVA", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "AKBNK.IS", name: "Akbank", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "KCHOL.IS", name: "Koç Holding", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "TUPRS.IS", name: "Tüpraş", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "BIMAS.IS", name: "BİM Birleşik Mağazalar", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "EREGL.IS", name: "Erdemir", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "SISE.IS", name: "Şişecam", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "SAHOL.IS", name: "Sabancı Holding", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "TCELL.IS", name: "Turkcell", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "FROTO.IS", name: "Ford Otosan", assetClass: "BIST", market: "BIST", currency: "TRY" },
  { symbol: "MOGAN.IS", name: "Mogan Enerji", assetClass: "BIST", market: "BIST", currency: "TRY" },
  // ABD Borsalari & Populer ETF'ler
  ...US_ETF_CATALOG,
  { symbol: "AAPL", name: "Apple Inc.", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "MSFT", name: "Microsoft Corp.", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "NVDA", name: "NVIDIA Corp.", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "VWCE.DE", name: "Vanguard FTSE All-World UCITS ETF", assetClass: "US_EQUITY", market: "US", currency: "EUR" },
  { symbol: "^GSPC", name: "S&P 500", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "^IXIC", name: "Nasdaq Composite", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "CSPX.L", name: "iShares Core S&P 500 UCITS ETF", assetClass: "US_EQUITY", market: "US", currency: "GBP" },
  { symbol: "7203.T", name: "Toyota Motor Corp.", assetClass: "US_EQUITY", market: "US", currency: "JPY" },
  // Kripto
  { symbol: "BTCUSDT", name: "Bitcoin (BTC)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "ETHUSDT", name: "Ethereum (ETH)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "SOLUSDT", name: "Solana (SOL)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "ARBUSDT", name: "Arbitrum (ARB)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "OPUSDT", name: "Optimism (OP)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "EIGENUSDT", name: "EigenLayer (EIGEN)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "AVAXUSDT", name: "Avalanche (AVAX)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "BNBUSDT", name: "BNB (BNB)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  { symbol: "XRPUSDT", name: "Ripple (XRP)", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD" },
  // Populer TEFAS / BEFAS Fonlari
  { symbol: "AFT", name: "Ak Portföy Yeni Teknolojiler Yabancı Hisse Senedi Fonu", assetClass: "FUND", subType: "MENKUL_KIYMET", market: "TEFAS", currency: "TRY" },
  { symbol: "TTE", name: "İş Portföy BIST Teknoloji Ağırlıklı Sınırlamalı Endeks Fonu", assetClass: "FUND", subType: "MENKUL_KIYMET", market: "TEFAS", currency: "TRY" },
  { symbol: "YAY", name: "Yapı Kredi Portföy Yabancı Teknoloji Sektörü Hisse Fonu", assetClass: "FUND", subType: "MENKUL_KIYMET", market: "TEFAS", currency: "TRY" },
  { symbol: "MAC", name: "Marmara Capital Portföy Hisse Senedi Fonu", assetClass: "FUND", subType: "MENKUL_KIYMET", market: "TEFAS", currency: "TRY" },
  { symbol: "AEY", name: "Anadolu Hayat Emeklilik Dengeli Değişken EYF", assetClass: "FUND", subType: "EMEKLILIK", market: "BEFAS", currency: "TRY" },
  { symbol: "GHK", name: "Garanti Emeklilik Katkı EYF (Devlet Katkısı)", assetClass: "FUND", subType: "EMEKLILIK", market: "BEFAS", currency: "TRY" },
  { symbol: "GEK", name: "Garanti Emeklilik Katılım Devlet Katkısı EYF", assetClass: "FUND", subType: "EMEKLILIK", market: "BEFAS", currency: "TRY" },
  { symbol: "AEK", name: "Anadolu Hayat Emeklilik Katkı EYF (Devlet Katkısı)", assetClass: "FUND", subType: "EMEKLILIK", market: "BEFAS", currency: "TRY" },
];

function foldSearchText(value: string): string {
  return value
    .trim()
    .replace(/[çÇ]/g, "c")
    .replace(/[ğĞ]/g, "g")
    .replace(/[ıİ]/g, "i")
    .replace(/[öÖ]/g, "o")
    .replace(/[şŞ]/g, "s")
    .replace(/[üÜ]/g, "u")
    .toLowerCase();
}

export function normalizeSearchQuery(raw: string | null | undefined): string {
  if (typeof raw !== "string") {
    return "";
  }
  return raw.replace(/[<>]/g, "").trim().slice(0, 40);
}

export function isValidAssetClassFilter(raw: string | null | undefined): raw is AssetClass {
  return typeof raw === "string" && (ASSET_CLASSES as readonly string[]).includes(raw.trim().toUpperCase());
}

function mapAssetMarketToClass(market: AssetMarket): {
  assetClass: AssetClass;
  subType?: AssetSubType;
  lookupMarket: LookupMarket;
} | null {
  switch (market) {
    case "BIST":
      return { assetClass: "BIST", lookupMarket: "BIST" };
    case "US":
      return { assetClass: "US_EQUITY", lookupMarket: "US" };
    case "TEFAS":
      return { assetClass: "FUND", subType: "MENKUL_KIYMET", lookupMarket: "TEFAS" };
    case "BEFAS":
      return { assetClass: "FUND", subType: "EMEKLILIK", lookupMarket: "BEFAS" };
    case "BYF":
      return { assetClass: "FUND", subType: "BYF", lookupMarket: "BYF" };
    case "CRYPTO":
      return { assetClass: "CRYPTO", lookupMarket: "CRYPTO" };
    case "COMMODITY":
      return { assetClass: "COMMODITY", lookupMarket: "COMMODITY" };
    case "FX":
      return { assetClass: "FX", lookupMarket: "FX" };
    case "EUROBOND":
      return { assetClass: "EUROBOND", lookupMarket: "EUROBOND" };
    default:
      return null;
  }
}

function parseFonfiyatDirectory(payload: unknown): SymbolSearchItem[] {
  let rows: Array<Record<string, unknown>> = [];
  if (Array.isArray(payload)) {
    rows = payload.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"));
  } else if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    for (const key of ["data", "funds", "items", "results"] as const) {
      if (Array.isArray(obj[key])) {
        rows = (obj[key] as unknown[]).filter(
          (r): r is Record<string, unknown> => Boolean(r && typeof r === "object"),
        );
        break;
      }
    }
  }

  const parsed: SymbolSearchItem[] = [];
  for (const row of rows) {
    const rawCode = row.kod ?? row.code ?? row.fon_kodu ?? row.symbol ?? row.FONKODU;
    if (typeof rawCode !== "string" || !rawCode.trim()) {
      continue;
    }
    const symbol = rawCode.trim().toUpperCase();
    const rawName = row.ad ?? row.unvan ?? row.name ?? row.FONUNVAN;
    const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : symbol;
    const rawTip = String(row.tip ?? row.fontip ?? row.type ?? "YAT").trim().toUpperCase();
    const isEmk = rawTip === "EMK" || rawTip === "BEFAS";
    const price =
      parsePositiveNumeric(row.fiyat ?? row.price ?? row.birim_fiyat ?? row.last_price ?? row.FIYAT, 8) ?? null;
    parsed.push({
      symbol,
      name,
      assetClass: "FUND",
      subType: isEmk ? "EMEKLILIK" : "MENKUL_KIYMET",
      market: isEmk ? "BEFAS" : "TEFAS",
      currency: "TRY",
      lastPrice: price,
    });
  }
  return parsed;
}

async function getFonfiyatDirectory(fetchFn: FetchLike, nowMs: number): Promise<SymbolSearchItem[]> {
  if (cachedFonfiyatItems && nowMs - cachedFonfiyatAtMs < FONFIYAT_CACHE_TTL_MS) {
    return cachedFonfiyatItems;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FONFIYAT_TIMEOUT_MS);
  try {
    const response = await fetchFn(FONFIYAT_ALL_URL, {
      signal: controller.signal,
      cache: "no-store",
      headers: { "User-Agent": "kendi-rotan-search/1.0" },
    });
    if (!response.ok) {
      return cachedFonfiyatItems ?? [];
    }
    const json = (await response.json()) as unknown;
    const items = parseFonfiyatDirectory(json);
    if (items.length > 0) {
      cachedFonfiyatItems = items;
      cachedFonfiyatAtMs = nowMs;
    }
    return items;
  } catch {
    return cachedFonfiyatItems ?? [];
  } finally {
    clearTimeout(timer);
  }
}

async function queryNeonAssetsDirectory(
  query: string,
  executorOverride?: SqlExecutor | null,
): Promise<SymbolSearchItem[]> {
  let executor = executorOverride;
  if (executor === undefined && getDatabaseStatus().configured) {
    try {
      executor = createNeonHttpExecutor();
    } catch {
      executor = null;
    }
  }
  if (!executor) {
    return [];
  }
  try {
    const pattern = `%${query}%`;
    const res = await executor<{
      symbol?: string;
      market?: AssetMarket;
      currency?: CurrencyCode;
      name?: string | null;
      last_price?: string | number | null;
    }>(
      `SELECT symbol, market, currency, name, last_price
       FROM assets
       WHERE symbol ILIKE $1 OR name ILIKE $2
       ORDER BY symbol ASC
       LIMIT 25`,
      [pattern, pattern],
    );
    const items: SymbolSearchItem[] = [];
    for (const row of res.rows) {
      if (!row.symbol || !row.market) {
        continue;
      }
      const mapped = mapAssetMarketToClass(row.market);
      if (!mapped) {
        continue;
      }
      const symbol = String(row.symbol).trim().toUpperCase();
      const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : symbol;
      items.push({
        symbol,
        name,
        assetClass: mapped.assetClass,
        ...(mapped.subType ? { subType: mapped.subType } : {}),
        market: mapped.lookupMarket,
        currency: row.currency ?? "TRY",
        lastPrice: parsePositiveNumeric(row.last_price, 8) ?? null,
      });
    }
    return items;
  } catch {
    return [];
  }
}

function scoreMatch(item: SymbolSearchItem, foldedQuery: string): number {
  const sym = foldSearchText(item.symbol);
  const name = foldSearchText(item.name);
  if (
    sym === foldedQuery ||
    sym === `${foldedQuery}.is` ||
    sym === `${foldedQuery}usdt`
  ) {
    return 100;
  }
  if (sym.startsWith(foldedQuery)) {
    return 80;
  }
  if (name.startsWith(foldedQuery)) {
    return 60;
  }
  if (sym.includes(foldedQuery)) {
    return 40;
  }
  if (name.includes(foldedQuery)) {
    return 20;
  }
  return 0;
}

/**
 * Yerlesik rehber, Neon assets tablosu ve 6 saat onbellekli fonfiyat.com.tr listesini
 * birlestirerek en fazla 10 benzersiz sembol onerisi dondurur.
 */
export async function searchSymbolDirectory(
  rawQuery: string | null | undefined,
  options?: {
    assetClass?: string | null;
    category?: string | null;
    executorOverride?: SqlExecutor | null;
    fetchFn?: FetchLike;
    nowMs?: number;
  },
): Promise<SymbolSearchItem[]> {
  const query = normalizeSearchQuery(rawQuery);
  if (query.length < 1) {
    return [];
  }
  const foldedQuery = foldSearchText(query);
  const classFilter = isValidAssetClassFilter(options?.assetClass)
    ? (options!.assetClass!.trim().toUpperCase() as AssetClass)
    : null;
  const besOnly = options?.category?.trim().toUpperCase() === "BES";
  const fetchFn = options?.fetchFn ?? fetch;
  const nowMs = options?.nowMs ?? Date.now();

  const shouldFetchFunds = !classFilter || classFilter === "FUND";
  const [neonItems, fundItems] = await Promise.all([
    queryNeonAssetsDirectory(query, options?.executorOverride),
    shouldFetchFunds ? getFonfiyatDirectory(fetchFn, nowMs) : Promise.resolve([]),
  ]);

  const merged = new Map<string, SymbolSearchItem>();
  const upsert = (item: SymbolSearchItem) => {
    const key = `${item.market}::${item.symbol}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, item);
      return;
    }
    merged.set(key, {
      ...prev,
      name: prev.name === prev.symbol && item.name !== item.symbol ? item.name : prev.name,
      lastPrice: item.lastPrice ?? prev.lastPrice ?? null,
    });
  };

  for (const item of CORE_SYMBOL_DIRECTORY) upsert(item);
  for (const item of fundItems) upsert(item);
  for (const item of neonItems) upsert(item);
  const world = resolveWorldListing(query);
  if (world) {
    const bareBlocked =
      !world.symbol.includes(".") &&
      !world.symbol.startsWith("^") &&
      !world.symbol.includes("=") &&
      CORE_SYMBOL_DIRECTORY.some(
        (item) =>
          item.symbol === world.symbol ||
          item.symbol === `${world.symbol}.IS` ||
          scoreMatch(item, foldedQuery) >= 60,
      );
    if (!bareBlocked) {
      upsert({
        symbol: world.symbol,
        name: world.name,
        assetClass: world.assetClass,
        market: world.market,
        currency: world.currency,
      });
    }
  }

  const scored: Array<{ item: SymbolSearchItem; score: number }> = [];
  for (const item of merged.values()) {
    if (classFilter && item.assetClass !== classFilter) {
      continue;
    }
    if (besOnly && !isBesPensionSearchHit(item)) {
      continue;
    }
    const score = scoreMatch(item, foldedQuery);
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.symbol.localeCompare(b.item.symbol));
  return scored.slice(0, MAX_RESULTS).map((entry) => entry.item);
}
