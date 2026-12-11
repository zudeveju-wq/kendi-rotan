import type { ChartTimeframe, OhlcPoint } from "@/core/finance";

const BENCHMARK_CACHE_TTL_MS = 5 * 60 * 1000;
const benchmarkHistoryCache = new Map<string, { expiresAt: number; points: OhlcPoint[] }>();

export function clearBenchmarkHistoryCache(): void {
  benchmarkHistoryCache.clear();
}

export async function fetchBenchmarkHistoryCached(
  market: string,
  symbol: string,
  timeframe: ChartTimeframe,
  signal: AbortSignal,
): Promise<OhlcPoint[]> {
  const key = `${market}:${symbol}:${timeframe}`;
  const now = Date.now();
  const cached = benchmarkHistoryCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.points;
  }

  const url = `/api/market-prices/history?symbol=${encodeURIComponent(
    symbol,
  )}&market=${encodeURIComponent(market)}&timeframe=${encodeURIComponent(timeframe)}`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return [];
    const json = (await res.json()) as { found?: boolean; points?: OhlcPoint[] };
    const points = json?.found && Array.isArray(json.points) ? json.points : [];
    if (points.length > 0) {
      benchmarkHistoryCache.set(key, { expiresAt: now + BENCHMARK_CACHE_TTL_MS, points });
    }
    return points;
  } catch {
    return [];
  }
}
