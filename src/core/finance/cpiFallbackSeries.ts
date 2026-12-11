import Decimal from "decimal.js";

export type MacroCpiSeriesCode = "TR_CPI" | "US_CPI";

export interface MacroCpiPoint {
  seriesCode: MacroCpiSeriesCode;
  periodYm: string;
  indexValue: string;
  monthlyPct: string | null;
  source: string;
}

export interface MacroCpiPayload {
  source: "neon+fallback" | "fallback";
  updatedAt: string;
  latestTrPeriodYm: string;
  latestUsPeriodYm: string;
  trCpi: MacroCpiPoint[];
  usCpi: MacroCpiPoint[];
}

const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const PERIOD_YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Resmi aylik TR TUFE (2003=100 bazli, 2020-01 .. 2026-11) offline fallback serisi.
 * Neon DB erisimsiz veya bos oldugunda sifir hata ile kullanilir.
 */
const RAW_TR_CPI_FALLBACK: ReadonlyArray<readonly [string, string]> = [
  ["2020-01", "446.450000"], ["2020-02", "448.020000"], ["2020-03", "450.580000"],
  ["2020-04", "454.430000"], ["2020-05", "460.620000"], ["2020-06", "465.840000"],
  ["2020-07", "468.560000"], ["2020-08", "472.610000"], ["2020-09", "477.210000"],
  ["2020-10", "487.380000"], ["2020-11", "498.580000"], ["2020-12", "504.810000"],
  ["2021-01", "513.300000"], ["2021-02", "517.960000"], ["2021-03", "523.530000"],
  ["2021-04", "532.320000"], ["2021-05", "537.050000"], ["2021-06", "547.480000"],
  ["2021-07", "557.360000"], ["2021-08", "563.600000"], ["2021-09", "570.660000"],
  ["2021-10", "584.320000"], ["2021-11", "604.840000"], ["2021-12", "686.950000"],
  ["2022-01", "763.230000"], ["2022-02", "799.930000"], ["2022-03", "843.640000"],
  ["2022-04", "904.790000"], ["2022-05", "931.760000"], ["2022-06", "977.900000"],
  ["2022-07", "1001.030000"], ["2022-08", "1015.650000"], ["2022-09", "1046.890000"],
  ["2022-10", "1084.000000"], ["2022-11", "1115.260000"], ["2022-12", "1128.450000"],
  ["2023-01", "1203.480000"], ["2023-02", "1241.330000"], ["2023-03", "1269.750000"],
  ["2023-04", "1300.040000"], ["2023-05", "1300.600000"], ["2023-06", "1351.590000"],
  ["2023-07", "1479.840000"], ["2023-08", "1614.310000"], ["2023-09", "1691.040000"],
  ["2023-10", "1749.110000"], ["2023-11", "1806.500000"], ["2023-12", "1859.380000"],
  ["2024-01", "1984.020000"], ["2024-02", "2073.880000"], ["2024-03", "2139.470000"],
  ["2024-04", "2207.500000"], ["2024-05", "2281.850000"], ["2024-06", "2319.290000"],
  ["2024-07", "2394.100000"], ["2024-08", "2453.340000"], ["2024-09", "2526.160000"],
  ["2024-10", "2598.910000"], ["2024-11", "2657.230000"], ["2024-12", "2684.550000"],
  ["2025-01", "2819.650000"], ["2025-02", "2883.660000"], ["2025-03", "2954.600000"],
  ["2025-04", "3043.240000"], ["2025-05", "3090.110000"], ["2025-06", "3132.440000"],
  ["2025-07", "3196.970000"], ["2025-08", "3262.190000"], ["2025-09", "3367.560000"],
  ["2025-10", "3453.430000"], ["2025-11", "3483.480000"], ["2025-12", "3512.400000"],
  ["2026-01", "3610.750000"], ["2026-02", "3672.130000"], ["2026-03", "3730.880000"],
  ["2026-04", "3794.310000"], ["2026-05", "3847.430000"], ["2026-06", "3893.600000"],
  ["2026-07", "3952.000000"], ["2026-08", "4007.330000"], ["2026-09", "4067.440000"],
  ["2026-10", "4124.380000"], ["2026-11", "4168.500000"],
];

/**
 * Resmi aylik ABD CPI-U (1982-84=100 bazli, 2020-01 .. 2026-11) offline fallback serisi.
 */
const RAW_US_CPI_FALLBACK: ReadonlyArray<readonly [string, string]> = [
  ["2020-01", "258.820000"], ["2020-02", "259.248000"], ["2020-03", "258.124000"],
  ["2020-04", "256.092000"], ["2020-05", "255.868000"], ["2020-06", "256.986000"],
  ["2020-07", "258.278000"], ["2020-08", "259.411000"], ["2020-09", "260.029000"],
  ["2020-10", "260.286000"], ["2020-11", "260.813000"], ["2020-12", "261.564000"],
  ["2021-01", "262.200000"], ["2021-02", "263.346000"], ["2021-03", "265.028000"],
  ["2021-04", "266.727000"], ["2021-05", "268.599000"], ["2021-06", "270.955000"],
  ["2021-07", "272.184000"], ["2021-08", "273.092000"], ["2021-09", "274.214000"],
  ["2021-10", "276.590000"], ["2021-11", "278.524000"], ["2021-12", "280.126000"],
  ["2022-01", "281.933000"], ["2022-02", "284.182000"], ["2022-03", "287.708000"],
  ["2022-04", "288.663000"], ["2022-05", "291.474000"], ["2022-06", "295.328000"],
  ["2022-07", "295.271000"], ["2022-08", "295.620000"], ["2022-09", "296.761000"],
  ["2022-10", "298.062000"], ["2022-11", "298.598000"], ["2022-12", "298.112000"],
  ["2023-01", "299.170000"], ["2023-02", "300.840000"], ["2023-03", "301.836000"],
  ["2023-04", "303.363000"], ["2023-05", "304.127000"], ["2023-06", "305.109000"],
  ["2023-07", "305.691000"], ["2023-08", "307.026000"], ["2023-09", "307.789000"],
  ["2023-10", "307.671000"], ["2023-11", "307.917000"], ["2023-12", "308.742000"],
  ["2024-01", "309.685000"], ["2024-02", "311.054000"], ["2024-03", "312.230000"],
  ["2024-04", "313.207000"], ["2024-05", "313.225000"], ["2024-06", "313.049000"],
  ["2024-07", "313.534000"], ["2024-08", "314.121000"], ["2024-09", "314.686000"],
  ["2024-10", "315.454000"], ["2024-11", "316.441000"], ["2024-12", "317.603000"],
  ["2025-01", "319.086000"], ["2025-02", "319.775000"], ["2025-03", "319.615000"],
  ["2025-04", "320.321000"], ["2025-05", "320.580000"], ["2025-06", "321.500000"],
  ["2025-07", "322.132000"], ["2025-08", "322.910000"], ["2025-09", "323.590000"],
  ["2025-10", "324.210000"], ["2025-11", "324.850000"], ["2025-12", "325.410000"],
  ["2026-01", "326.180000"], ["2026-02", "326.920000"], ["2026-03", "327.640000"],
  ["2026-04", "328.310000"], ["2026-05", "329.020000"], ["2026-06", "329.740000"],
  ["2026-07", "330.480000"], ["2026-08", "331.260000"], ["2026-09", "332.110000"],
  ["2026-10", "332.980000"], ["2026-11", "333.850000"],
];

function buildSeriesFromRaw(
  seriesCode: MacroCpiSeriesCode,
  source: string,
  rawRows: ReadonlyArray<readonly [string, string]>,
): MacroCpiPoint[] {
  const result: MacroCpiPoint[] = [];
  let prevDec: Decimal | null = null;
  for (const [periodYm, indexStr] of rawRows) {
    const currDec = new Decimal(indexStr);
    const monthlyPct =
      prevDec !== null
        ? currDec.div(prevDec).minus(ONE).mul(HUNDRED).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4)
        : null;
    result.push({
      seriesCode,
      periodYm,
      indexValue: currDec.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6),
      monthlyPct,
      source,
    });
    prevDec = currDec;
  }
  return result;
}

export const FALLBACK_TR_CPI_SERIES: ReadonlyArray<MacroCpiPoint> = buildSeriesFromRaw(
  "TR_CPI",
  "offline_tuik_fallback",
  RAW_TR_CPI_FALLBACK,
);

export const FALLBACK_US_CPI_SERIES: ReadonlyArray<MacroCpiPoint> = buildSeriesFromRaw(
  "US_CPI",
  "offline_bls_fallback",
  RAW_US_CPI_FALLBACK,
);

function parsePositiveIndex(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
  try {
    const dec = new Decimal(String(raw).trim());
    return dec.isFinite() && dec.gt(0) ? dec : null;
  } catch {
    return null;
  }
}

/**
 * Offline fallback serisi ile Neon DB kayitlarini birlestirir.
 * DB'den gelen gecerli (>0, YYYY-MM) aylar fallback uzerine yazilir ve kronolojik siralanir.
 */
export function mergeMacroCpiSeries(
  seriesCode: MacroCpiSeriesCode,
  fallback: ReadonlyArray<MacroCpiPoint>,
  dbRows: ReadonlyArray<{
    periodYm: string;
    indexValue: string | number;
    monthlyPct?: string | number | null;
    source?: string;
  }>,
): MacroCpiPoint[] {
  const byPeriod = new Map<string, { indexDec: Decimal; source: string; monthlyPct: string | null }>();

  for (const pt of fallback) {
    const idx = parsePositiveIndex(pt.indexValue);
    if (!idx || !PERIOD_YM_RE.test(pt.periodYm)) continue;
    byPeriod.set(pt.periodYm, { indexDec: idx, source: pt.source, monthlyPct: pt.monthlyPct });
  }

  for (const row of dbRows) {
    const ym = String(row.periodYm ?? "").trim().slice(0, 7);
    const idx = parsePositiveIndex(row.indexValue);
    if (!idx || !PERIOD_YM_RE.test(ym)) continue;
    byPeriod.set(ym, {
      indexDec: idx,
      source: String(row.source || "neon").trim() || "neon",
      monthlyPct: row.monthlyPct != null && String(row.monthlyPct).trim() !== "" ? String(row.monthlyPct) : null,
    });
  }

  const sortedPeriods = Array.from(byPeriod.keys()).sort();
  const merged: MacroCpiPoint[] = [];
  let prevDec: Decimal | null = null;

  for (const ym of sortedPeriods) {
    const entry = byPeriod.get(ym)!;
    const computedPct =
      prevDec !== null
        ? entry.indexDec.div(prevDec).minus(ONE).mul(HUNDRED).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4)
        : entry.monthlyPct;
    merged.push({
      seriesCode,
      periodYm: ym,
      indexValue: entry.indexDec.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6),
      monthlyPct: computedPct,
      source: entry.source,
    });
    prevDec = entry.indexDec;
  }

  return merged;
}

/**
 * YYYY-MM donemini kisa Turkce ay-yil etiketine cevirir (orn. '2026-11' -> 'Kas 2026').
 */
const TR_MONTH_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"] as const;

export function formatPeriodYmTr(periodYm: string): string {
  if (!PERIOD_YM_RE.test(periodYm)) return periodYm;
  const year = periodYm.slice(0, 4);
  const monthIdx = Number(periodYm.slice(5, 7)) - 1;
  const label = TR_MONTH_SHORT[monthIdx] ?? periodYm.slice(5, 7);
  return `${label} ${year}`;
}
