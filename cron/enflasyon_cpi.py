"""Resmi aylik TR TUFE (TR_CPI) ve ABD CPI-U (US_CPI) makro enflasyon cron toplayicisi.

Ucretsiz, API anahtarsiz resmi/acik FRED CSV serilerini ceker; Poka-Yoke dogrulamasi
(0/NaN/negatif ve aylik > %25 veya < -%10 mantiksiz sicrama reddi) uygulayarak
mevcut veriyi ezmeden Neon macro_cpi_series tablosuna yazar.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import sys
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Mapping, Sequence

from cron.poka_yoke import (
    HttpFetcher,
    classify_fetch_error,
    default_http_fetch,
    parse_positive_decimal,
    utc_now,
)
from cron.runner import NeonHttpClient

FRED_TR_CPI_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=TURCPIALLMINMEI"
FRED_US_CPI_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCSL"

SERIES_CONFIG: dict[str, tuple[str, str]] = {
    "TR_CPI": (FRED_TR_CPI_URL, "fred_tuik_turcpi"),
    "US_CPI": (FRED_US_CPI_URL, "fred_bls_cpiaucsl"),
}

PERIOD_YM_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")
MAX_MONTHLY_JUMP_PCT = Decimal("25.0000")
MIN_MONTHLY_DROP_PCT = Decimal("-10.0000")
MIN_PERSIST_PERIOD_YM = "2020-01"


@dataclass(frozen=True)
class CpiPoint:
    """Tek bir ay icin dogrulanmis makro CPI/TUFE endeks kaydi."""

    series_code: str
    period_ym: str
    index_value: Decimal
    monthly_pct: Decimal | None
    source: str


@dataclass(frozen=True)
class CpiCollectResult:
    """Bir seri icin cekim, dogrulama ve Poka-Yoke red ozeti."""

    series_code: str
    source: str
    points: list[CpiPoint]
    rejected_count: int
    error: str | None = None


def _normalize_period_ym(raw_date: str) -> str | None:
    text = raw_date.strip()
    if len(text) < 7:
        return None
    ym = text[:7]
    if not PERIOD_YM_RE.match(ym):
        return None
    return ym


def compute_monthly_pct(prev_index: Decimal, curr_index: Decimal) -> Decimal:
    """Iki ardil endeks degerinden aylik yuzde degisimi Decimal ile hesaplar."""
    raw = ((curr_index / prev_index) - Decimal("1")) * Decimal("100")
    return raw.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def is_monthly_change_plausible(monthly_pct: Decimal) -> bool:
    """Aylik degisimin [-%10, +%25] Poka-Yoke guvenli bandinda olup olmadigini kontrol eder."""
    return MIN_MONTHLY_DROP_PCT <= monthly_pct <= MAX_MONTHLY_JUMP_PCT


def parse_fred_cpi_csv(
    raw_bytes: bytes,
    *,
    series_code: str,
    source: str,
    existing_by_ym: Mapping[str, CpiPoint] | None = None,
    min_period_ym: str = MIN_PERSIST_PERIOD_YM,
) -> tuple[list[CpiPoint], int]:
    """FRED CSV yanitini ayristirir; 0/NaN/negatif ve asiri aylik sicramalari reddeder."""
    text = raw_bytes.decode("utf-8", errors="replace").strip()
    if not text:
        return [], 0

    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    if len(rows) < 2:
        return [], 0

    raw_by_ym: dict[str, Decimal] = {}
    rejected = 0

    for row in rows[1:]:
        if len(row) < 2:
            rejected += 1
            continue
        ym = _normalize_period_ym(row[0])
        if ym is None:
            rejected += 1
            continue
        parsed_val = parse_positive_decimal(row[1], scale=6)
        if parsed_val is None:
            rejected += 1
            continue
        raw_by_ym[ym] = parsed_val

    if not raw_by_ym:
        return [], rejected

    existing_lookup = existing_by_ym or {}
    accepted: list[CpiPoint] = []
    prev_valid: CpiPoint | None = None

    for ym in sorted(raw_by_ym.keys()):
        val = raw_by_ym[ym]
        monthly_pct: Decimal | None = None

        if prev_valid is not None:
            pct = compute_monthly_pct(prev_valid.index_value, val)
            if not is_monthly_change_plausible(pct):
                rejected += 1
                # Mevcut veriyi ezme: eger bu ay zaten DB'de varsa onu referans koru.
                if ym in existing_lookup:
                    prev_valid = existing_lookup[ym]
                continue
            monthly_pct = pct

        existing_row = existing_lookup.get(ym)
        if existing_row is not None and existing_row.index_value > 0:
            diff_pct = compute_monthly_pct(existing_row.index_value, val)
            if not is_monthly_change_plausible(diff_pct):
                rejected += 1
                prev_valid = existing_row
                continue

        point = CpiPoint(
            series_code=series_code,
            period_ym=ym,
            index_value=val,
            monthly_pct=monthly_pct,
            source=source,
        )
        prev_valid = point
        if ym >= min_period_ym:
            accepted.append(point)

    return accepted, rejected


def fetch_cpi_series(
    series_code: str,
    *,
    existing_by_ym: Mapping[str, CpiPoint] | None = None,
    timeout: float = 15.0,
    fetcher: HttpFetcher = default_http_fetch,
    min_period_ym: str = MIN_PERSIST_PERIOD_YM,
) -> CpiCollectResult:
    """Tek bir makro CPI serisini ceker ve Poka-Yoke dogrulamasiyla dondurur."""
    code = series_code.strip().upper()
    if code not in SERIES_CONFIG:
        return CpiCollectResult(
            series_code=code,
            source="unknown",
            points=[],
            rejected_count=0,
            error="unsupported_series_code",
        )
    url, source = SERIES_CONFIG[code]
    try:
        raw_bytes = fetcher(url, timeout, None)
        points, rejected = parse_fred_cpi_csv(
            raw_bytes,
            series_code=code,
            source=source,
            existing_by_ym=existing_by_ym,
            min_period_ym=min_period_ym,
        )
        if not points:
            return CpiCollectResult(
                series_code=code,
                source=source,
                points=[],
                rejected_count=rejected,
                error="empty_or_invalid_series",
            )
        return CpiCollectResult(
            series_code=code,
            source=source,
            points=points,
            rejected_count=rejected,
            error=None,
        )
    except Exception as exc:
        return CpiCollectResult(
            series_code=code,
            source=source,
            points=[],
            rejected_count=0,
            error=classify_fetch_error(exc),
        )


def ensure_macro_cpi_table(client: NeonHttpClient) -> None:
    """macro_cpi_series tablosu ve arama indeksini schema.sql ile uyumlu idempotent olusturur."""
    client.query(
        """CREATE TABLE IF NOT EXISTS macro_cpi_series (
               series_code TEXT NOT NULL CHECK (series_code IN ('TR_CPI', 'US_CPI')),
               period_ym TEXT NOT NULL CHECK (period_ym ~ '^[0-9]{4}-[0-9]{2}$'),
               index_value NUMERIC(18, 6) NOT NULL CHECK (index_value > 0),
               monthly_pct NUMERIC(10, 4),
               source TEXT NOT NULL,
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               PRIMARY KEY (series_code, period_ym)
           )"""
    )
    client.query(
        """CREATE INDEX IF NOT EXISTS idx_macro_cpi_series_lookup
               ON macro_cpi_series (series_code, period_ym DESC)"""
    )


def load_existing_cpi_series(client: NeonHttpClient) -> dict[str, dict[str, CpiPoint]]:
    """Neon macro_cpi_series tablosundaki mevcut kayitlari yukler."""
    rows = client.query(
        """SELECT series_code, period_ym, index_value, monthly_pct, source
           FROM macro_cpi_series
           WHERE series_code IN ('TR_CPI', 'US_CPI')
           ORDER BY series_code ASC, period_ym ASC"""
    )
    grouped: dict[str, dict[str, CpiPoint]] = {"TR_CPI": {}, "US_CPI": {}}
    for row in rows:
        code = str(row.get("series_code") or "").strip().upper()
        ym = _normalize_period_ym(str(row.get("period_ym") or ""))
        idx = parse_positive_decimal(row.get("index_value"), scale=6)
        if code not in grouped or ym is None or idx is None:
            continue
        raw_pct = row.get("monthly_pct")
        monthly_pct: Decimal | None = None
        if raw_pct is not None and str(raw_pct).strip() != "":
            try:
                monthly_pct = Decimal(str(raw_pct)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
            except Exception:
                monthly_pct = None
        grouped[code][ym] = CpiPoint(
            series_code=code,
            period_ym=ym,
            index_value=idx,
            monthly_pct=monthly_pct,
            source=str(row.get("source") or "neon"),
        )
    return grouped


def persist_cpi_points(client: NeonHttpClient, points: Sequence[CpiPoint]) -> int:
    """Dogrulanmis CPI noktalarini Neon macro_cpi_series tablosuna idempotent upsert eder."""
    written = 0
    for pt in points:
        client.query(
            """INSERT INTO macro_cpi_series (series_code, period_ym, index_value, monthly_pct, source, updated_at)
               VALUES ($1, $2, $3::numeric, $4::numeric, $5, NOW())
               ON CONFLICT (series_code, period_ym) DO UPDATE SET
                 index_value = EXCLUDED.index_value,
                 monthly_pct = EXCLUDED.monthly_pct,
                 source = EXCLUDED.source,
                 updated_at = NOW()""",
            [
                pt.series_code,
                pt.period_ym,
                str(pt.index_value),
                str(pt.monthly_pct) if pt.monthly_pct is not None else None,
                pt.source,
            ],
        )
        written += 1
    return written


def run_cpi_pipeline(
    *,
    dry_run: bool = False,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
    client: NeonHttpClient | None = None,
) -> dict[str, Any]:
    """TR_CPI ve US_CPI serilerini ceker, dogrular ve (dry_run degilse) Neon'a yazar."""
    timestamp = now or utc_now()
    active_client = client
    if active_client is None and not dry_run:
        db_url = os.environ.get("DATABASE_URL", "").strip()
        active_client = NeonHttpClient(db_url) if db_url else None

    if active_client is not None:
        ensure_macro_cpi_table(active_client)
        existing = load_existing_cpi_series(active_client)
    else:
        existing = {"TR_CPI": {}, "US_CPI": {}}

    summary_series: dict[str, Any] = {}
    total_written = 0

    for code in ("TR_CPI", "US_CPI"):
        result = fetch_cpi_series(code, existing_by_ym=existing.get(code), fetcher=fetcher)
        written = 0
        if active_client is not None and result.error is None and result.points:
            written = persist_cpi_points(active_client, result.points)
            total_written += written
        summary_series[code] = {
            "source": result.source,
            "count": len(result.points),
            "latest_period": result.points[-1].period_ym if result.points else None,
            "latest_index": str(result.points[-1].index_value) if result.points else None,
            "rejected": result.rejected_count,
            "written": written,
            "error": result.error,
        }

    return {
        "ran_at": timestamp.isoformat(),
        "dry_run": dry_run or active_client is None,
        "total_written": total_written,
        "series": summary_series,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Kendi Rotan resmi aylik TUFE ve ABD CPI cron toplayicisi")
    parser.add_argument("--dry-run", action="store_true", help="Neon DB'ye yazmadan yalnizca ozet uret")
    args = parser.parse_args(argv)
    summary = run_cpi_pipeline(dry_run=args.dry_run)
    print(json.dumps(summary, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
