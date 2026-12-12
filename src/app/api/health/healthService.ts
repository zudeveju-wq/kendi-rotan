import { createNeonHttpExecutor, getDatabaseStatus, type SqlExecutor } from "@/core/db";
import type { KrErrorCode } from "@/core/observability/errorCatalog";

export type HealthStatus = "ok" | "degraded";
export type DatabaseHealthState = "connected" | "unconfigured" | "error";

export interface MarketCacheSummary {
  totalAssets: number;
  staleCount: number;
  lastUpdatedAt: string | null;
  staleSinceEarliest: string | null;
}

export interface HealthPayload {
  status: HealthStatus;
  timestamp: string;
  db: DatabaseHealthState;
  marketCache: MarketCacheSummary | null;
  errorCode?: KrErrorCode;
}

interface AssetHealthRow extends Record<string, unknown> {
  total_assets?: number | string | null;
  stale_count?: number | string | null;
  last_updated_at?: string | null;
  earliest_stale_since?: string | null;
}

function toIsoOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function toSafeCount(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : 0;
}

/**
 * Veritabani ve piyasa fiyat onbelleginin saglik ozetini uretir.
 * Hicbir kullanici verisi, gizli anahtar veya baglanti dizesi dondurmez.
 */
export async function buildHealthPayload(
  executorOverride?: SqlExecutor | null,
): Promise<HealthPayload> {
  const timestamp = new Date().toISOString();
  let executor = executorOverride;

  if (executor === undefined) {
    const dbStatus = getDatabaseStatus();
    if (!dbStatus.configured) {
      return {
        status: "degraded",
        timestamp,
        db: "unconfigured",
        marketCache: null,
      };
    }
    try {
      executor = createNeonHttpExecutor({ timeoutMs: 4000 });
    } catch {
      return {
        status: "degraded",
        timestamp,
        db: "error",
        marketCache: null,
        errorCode: "KR-NET-01",
      };
    }
  }

  if (executor === null) {
    return {
      status: "degraded",
      timestamp,
      db: "unconfigured",
      marketCache: null,
    };
  }

  try {
    await executor("SELECT 1 AS ok");
  } catch {
    return {
      status: "degraded",
      timestamp,
      db: "error",
      marketCache: null,
      errorCode: "KR-NET-01",
    };
  }

  let marketCache: MarketCacheSummary | null = null;
  try {
    const result = await executor<AssetHealthRow>(
      `SELECT
         COUNT(*)::int AS total_assets,
         COUNT(stale_since)::int AS stale_count,
         MAX(updated_at)::text AS last_updated_at,
         MIN(stale_since)::text AS earliest_stale_since
       FROM assets`,
    );
    const row = result.rows[0];
    if (row) {
      marketCache = {
        totalAssets: toSafeCount(row.total_assets),
        staleCount: toSafeCount(row.stale_count),
        lastUpdatedAt: toIsoOrNull(row.last_updated_at),
        staleSinceEarliest: toIsoOrNull(row.earliest_stale_since),
      };
    }
  } catch {
    marketCache = null;
  }

  return {
    status: "ok",
    timestamp,
    db: "connected",
    marketCache,
  };
}
