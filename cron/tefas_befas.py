"""TEFAS ve BEFAS fon fiyat toplayicisi (fonfiyat.com.tr + Poka-Yoke zirhli)."""

from __future__ import annotations

import json
import urllib.parse
from datetime import datetime, time, timedelta, timezone
from typing import Any, Mapping, Sequence

from cron.poka_yoke import (
    AssetQuoteState,
    HttpFetcher,
    apply_asset_poka_yoke,
    classify_fetch_error,
    default_http_fetch,
    parse_positive_decimal,
    utc_now,
)

FONFIYAT_ALL_FUNDS_URL = "https://fonfiyat.com.tr/v1/funds.json?tip=all"
FONFIYAT_SINGLE_FUND_URL = "https://fonfiyat.com.tr/v1/funds/{symbol}.json"
TEFAS_CACHE_FRESH_WINDOW = timedelta(hours=6)
TEFAS_PUBLISH_WINDOW_FRESH = timedelta(minutes=45)
TEFAS_PUBLISH_START_UTC = time(6, 0)
TEFAS_PUBLISH_END_UTC = time(14, 0)


def _extract_first_str(row: Mapping[str, Any], keys: Sequence[str]) -> str:
    for key in keys:
        val = row.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return ""


def _extract_first_price(row: Mapping[str, Any]) -> object:
    for key in ("fiyat", "price", "birim_fiyat", "last_price", "FIYAT"):
        val = row.get(key)
        if parse_positive_decimal(val, scale=8) is not None:
            return val
    return None


def _unwrap_fund_rows(data: Any) -> list[Mapping[str, Any]]:
    if isinstance(data, list):
        return [item for item in data if isinstance(item, Mapping)]
    if isinstance(data, Mapping):
        for key in ("data", "funds", "items", "results"):
            nested = data.get(key)
            if isinstance(nested, list):
                return [item for item in nested if isinstance(item, Mapping)]
        if _extract_first_str(data, ("kod", "code", "fon_kodu", "symbol")) or _extract_first_price(data) is not None:
            return [data]
    return []


def parse_fonfiyat_funds_payload(payload: bytes) -> dict[str, tuple[object, str]]:
    """fonfiyat.com.tr JSON yanitini savunmaci bicimde {KOD: (raw_price, tip)} haritasina cevirir."""
    data = json.loads(payload.decode("utf-8"))
    rows = _unwrap_fund_rows(data)
    parsed: dict[str, tuple[object, str]] = {}
    for row in rows:
        code = _extract_first_str(row, ("kod", "code", "fon_kodu", "symbol", "FONKODU")).upper()
        if not code:
            continue
        raw_price = _extract_first_price(row)
        if raw_price is None:
            continue
        tip = _extract_first_str(row, ("tip", "fontip", "type")).upper()
        parsed[code] = (raw_price, tip)
    return parsed


def _resolve_tefas_fresh_window(now: datetime) -> timedelta:
    now_utc = now.astimezone(timezone.utc) if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)
    is_weekday = now_utc.weekday() < 5
    in_publish_window = TEFAS_PUBLISH_START_UTC <= now_utc.time() <= TEFAS_PUBLISH_END_UTC
    if is_weekday and in_publish_window:
        return TEFAS_PUBLISH_WINDOW_FRESH
    return TEFAS_CACHE_FRESH_WINDOW


def is_tefas_quote_fresh(existing: AssetQuoteState | None, now: datetime) -> bool:
    """TEFAS/BEFAS yayin penceresinde (hafta ici 06:00-14:00 UTC) 45 dk, disinda 6 saat korur."""
    if existing is None:
        return False
    if existing.stale_since is not None or existing.last_price is None or existing.price_as_of is None:
        return False
    age = now - existing.price_as_of
    return timedelta(0) <= age < _resolve_tefas_fresh_window(now)


def fetch_tefas_befas_quote(
    symbol: str,
    market: str,
    currency: str = "TRY",
    existing: AssetQuoteState | None = None,
    *,
    timeout: float = 12.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> AssetQuoteState:
    """Tekil TEFAS (YAT) veya BEFAS (EMK) fonunun son gecerli fiyatini fonfiyat.com.tr'den alir."""
    timestamp = now or utc_now()
    clean_symbol = symbol.strip().upper()
    source = "befas" if market == "BEFAS" else "tefas"

    if is_tefas_quote_fresh(existing, timestamp) and existing is not None:
        return existing

    url = FONFIYAT_SINGLE_FUND_URL.format(symbol=urllib.parse.quote(clean_symbol, safe=""))
    try:
        raw_bytes = fetcher(url, timeout, None)
        parsed = parse_fonfiyat_funds_payload(raw_bytes)
        entry = parsed.get(clean_symbol)
        raw_price = entry[0] if entry is not None else None
        return apply_asset_poka_yoke(
            existing,
            symbol=clean_symbol,
            market=market,
            currency=currency,
            price_source=source,
            raw_price=raw_price,
            now=timestamp,
        )
    except Exception as exc:
        return apply_asset_poka_yoke(
            existing,
            symbol=clean_symbol,
            market=market,
            currency=currency,
            price_source=source,
            raw_price=None,
            now=timestamp,
            error_reason=classify_fetch_error(exc),
        )


def collect_tefas_befas_quotes(
    targets: Sequence[tuple[str, str, str]],
    existing_map: Mapping[tuple[str, str], AssetQuoteState] | None = None,
    *,
    timeout: float = 12.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> list[AssetQuoteState]:
    """Tek HTTP istegiyle fonfiyat.com.tr/v1/funds.json?tip=all alip hedef fonlari eslestirir."""
    timestamp = now or utc_now()
    existing_lookup = existing_map or {}
    fund_targets = [(s.strip().upper(), m, c) for s, m, c in targets if m in {"TEFAS", "BEFAS"}]
    if not fund_targets:
        return []

    results: list[AssetQuoteState] = []
    stale_or_missing: list[tuple[str, str, str]] = []
    for symbol, market, currency in fund_targets:
        existing = existing_lookup.get((symbol, market))
        if is_tefas_quote_fresh(existing, timestamp) and existing is not None:
            results.append(existing)
        else:
            stale_or_missing.append((symbol, market, currency))

    if not stale_or_missing:
        return results

    bulk_map: dict[str, tuple[object, str]] = {}
    fetch_error: str | None = None
    try:
        raw_bytes = fetcher(FONFIYAT_ALL_FUNDS_URL, timeout, None)
        bulk_map = parse_fonfiyat_funds_payload(raw_bytes)
    except Exception as exc:
        fetch_error = classify_fetch_error(exc)

    for symbol, market, currency in stale_or_missing:
        source = "befas" if market == "BEFAS" else "tefas"
        existing = existing_lookup.get((symbol, market))
        if fetch_error is not None:
            results.append(
                apply_asset_poka_yoke(
                    existing,
                    symbol=symbol,
                    market=market,
                    currency=currency,
                    price_source=source,
                    raw_price=None,
                    now=timestamp,
                    error_reason=fetch_error,
                )
            )
            continue

        entry = bulk_map.get(symbol)
        raw_price = entry[0] if entry is not None else None
        results.append(
            apply_asset_poka_yoke(
                existing,
                symbol=symbol,
                market=market,
                currency=currency,
                price_source=source,
                raw_price=raw_price,
                now=timestamp,
            )
        )
    return results
