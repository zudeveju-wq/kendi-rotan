"""BIST ve ABD hisseleri icin Yahoo Finance fiyat toplayicisi (Poka-Yoke zirhli)."""

from __future__ import annotations

import json
import urllib.parse
from datetime import datetime
from typing import Mapping, Sequence

from cron.poka_yoke import (
    AssetQuoteState,
    HttpFetcher,
    apply_asset_poka_yoke,
    classify_fetch_error,
    default_http_fetch,
    utc_now,
)

YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&range=1d"


def normalize_yahoo_symbol(symbol: str, market: str) -> str:
    """BIST ve BIST BYF sembollerine .IS son eki ekler, digerlerini buyuk harfe cevirir."""
    clean = symbol.strip().upper()
    if market in {"BIST", "BYF"} and not clean.endswith(".IS"):
        return f"{clean}.IS"
    return clean


def extract_yahoo_price(payload: bytes) -> object:
    """Yahoo chart JSON yanitindan son piyasa fiyatini cikarir."""
    data = json.loads(payload.decode("utf-8"))
    results = data.get("chart", {}).get("result") or []
    if not results:
        return None
    meta = results[0].get("meta") or {}
    price = meta.get("regularMarketPrice")
    if price is not None:
        return price
    return meta.get("chartPreviousClose")


def fetch_yahoo_quote(
    symbol: str,
    market: str,
    currency: str,
    existing: AssetQuoteState | None = None,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> AssetQuoteState:
    """Tek bir BIST veya ABD sembolu icin Yahoo fiyatini Poka-Yoke zirhiyla gunceller."""
    timestamp = now or utc_now()
    query_symbol = normalize_yahoo_symbol(symbol, market)
    url = YAHOO_CHART_URL.format(symbol=urllib.parse.quote(query_symbol, safe="."))

    try:
        raw_bytes = fetcher(url, timeout, None)
        raw_price = extract_yahoo_price(raw_bytes)
        return apply_asset_poka_yoke(
            existing,
            symbol=symbol,
            market=market,
            currency=currency,
            price_source="yahoo",
            raw_price=raw_price,
            now=timestamp,
        )
    except Exception as exc:
        return apply_asset_poka_yoke(
            existing,
            symbol=symbol,
            market=market,
            currency=currency,
            price_source="yahoo",
            raw_price=None,
            now=timestamp,
            error_reason=classify_fetch_error(exc),
        )


def collect_bist_us_quotes(
    targets: Sequence[tuple[str, str, str]],
    existing_map: Mapping[tuple[str, str], AssetQuoteState] | None = None,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> list[AssetQuoteState]:
    """Verilen (symbol, market, currency) listesi icin BIST/ABD fiyatlarini toplar."""
    timestamp = now or utc_now()
    existing_lookup = existing_map or {}
    results: list[AssetQuoteState] = []
    for symbol, market, currency in targets:
        if market not in {"BIST", "US", "COMMODITY", "EUROBOND", "BYF"}:
            continue
        results.append(
            fetch_yahoo_quote(
                symbol=symbol,
                market=market,
                currency=currency,
                existing=existing_lookup.get((symbol, market)),
                timeout=timeout,
                fetcher=fetcher,
                now=timestamp,
            )
        )
    return results
