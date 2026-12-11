import { createNeonHttpExecutor, getDatabaseStatus, type SqlExecutor } from "@/core/db";
import {
  FALLBACK_TR_CPI_SERIES,
  FALLBACK_US_CPI_SERIES,
  mergeMacroCpiSeries,
  type MacroCpiPayload,
} from "@/core/finance/cpiFallbackSeries";

interface MacroCpiDbRow extends Record<string, unknown> {
  series_code?: string;
  period_ym?: string;
  index_value?: string | number;
  monthly_pct?: string | number | null;
  source?: string;
}

/**
 * Neon macro_cpi_series tablosundan guncel aylik TR_CPI ve US_CPI serilerini okur;
 * DB bos, yapilandirilmamis veya erisilemezse offline fallback serisiyle birlestirip doner.
 */
export async function buildMacroCpiPayload(
  executorOverride?: SqlExecutor | null,
): Promise<MacroCpiPayload> {
  const updatedAt = new Date().toISOString();
  let executor = executorOverride;

  if (executor === undefined && getDatabaseStatus().configured) {
    try {
      executor = createNeonHttpExecutor();
    } catch {
      executor = null;
    }
  }

  let dbTrRows: Array<{
    periodYm: string;
    indexValue: string | number;
    monthlyPct?: string | number | null;
    source?: string;
  }> = [];
  let dbUsRows: Array<{
    periodYm: string;
    indexValue: string | number;
    monthlyPct?: string | number | null;
    source?: string;
  }> = [];
  let usedNeon = false;

  if (executor) {
    try {
      const res = await executor<MacroCpiDbRow>(
        `SELECT series_code, period_ym, index_value, monthly_pct, source
         FROM macro_cpi_series
         WHERE series_code IN ('TR_CPI', 'US_CPI')
         ORDER BY series_code ASC, period_ym ASC`,
      );
      if (res.rows.length > 0) {
        usedNeon = true;
        for (const row of res.rows) {
          const code = String(row.series_code ?? "").trim().toUpperCase();
          const item = {
            periodYm: String(row.period_ym ?? ""),
            indexValue: row.index_value ?? "",
            monthlyPct: row.monthly_pct ?? null,
            source: String(row.source ?? "neon"),
          };
          if (code === "TR_CPI") dbTrRows.push(item);
          else if (code === "US_CPI") dbUsRows.push(item);
        }
      }
    } catch {
      dbTrRows = [];
      dbUsRows = [];
      usedNeon = false;
    }
  }

  const trCpi = mergeMacroCpiSeries("TR_CPI", FALLBACK_TR_CPI_SERIES, dbTrRows);
  const usCpi = mergeMacroCpiSeries("US_CPI", FALLBACK_US_CPI_SERIES, dbUsRows);

  return {
    source: usedNeon ? "neon+fallback" : "fallback",
    updatedAt,
    latestTrPeriodYm: trCpi[trCpi.length - 1]?.periodYm ?? "2026-11",
    latestUsPeriodYm: usCpi[usCpi.length - 1]?.periodYm ?? "2026-11",
    trCpi,
    usCpi,
  };
}
