"""BIST ve ABD hisseleri icin Yahoo Finance fiyat toplayicisi (Poka-Yoke zirhli)."""

from __future__ import annotations

import json
import random
import socket
import time
import urllib.error
import urllib.parse
from datetime import datetime
from typing import Callable, Mapping, Sequence

from cron.poka_yoke import (
    AssetQuoteState,
    HttpFetcher,
    apply_asset_poka_yoke,
    classify_fetch_error,
    default_http_fetch,
    utc_now,
)

YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&range=1d"
DEFAULT_MAX_RETRIES = 2
DEFAULT_BASE_DELAY_SECONDS = 0.5
DEFAULT_POLITE_REQUEST_DELAY_SECONDS = 0.15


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


def _is_retryable_exception(exc: Exception) -> bool:
    if isinstance(exc, urllib.error.HTTPError):
        return exc.code == 429 or 500 <= exc.code < 600
    return isinstance(exc, (TimeoutError, socket.timeout, urllib.error.URLError))


def fetch_yahoo_quote(
    symbol: str,
    market: str,
    currency: str,
    existing: AssetQuoteState | None = None,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
    max_retries: int = DEFAULT_MAX_RETRIES,
    base_delay: float = DEFAULT_BASE_DELAY_SECONDS,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> AssetQuoteState:
    """Tek bir BIST veya ABD sembolu icin Yahoo fiyatini Poka-Yoke zirhiyla gunceller."""
    timestamp = now or utc_now()
    query_symbol = normalize_yahoo_symbol(symbol, market)
    url = YAHOO_CHART_URL.format(symbol=urllib.parse.quote(query_symbol, safe="."))

    last_exc: Exception | None = None
    for attempt in range(max_retries + 1):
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
            last_exc = exc
            if attempt >= max_retries or not _is_retryable_exception(exc):
                break
            jitter = random.uniform(0.0, base_delay * 0.4)
            sleep_fn(base_delay * (2**attempt) + jitter)

    return apply_asset_poka_yoke(
        existing,
        symbol=symbol,
        market=market,
        currency=currency,
        price_source="yahoo",
        raw_price=None,
        now=timestamp,
        error_reason=classify_fetch_error(last_exc) if last_exc is not None else "unknown_error",
    )


def collect_bist_us_quotes(
    targets: Sequence[tuple[str, str, str]],
    existing_map: Mapping[tuple[str, str], AssetQuoteState] | None = None,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
    max_retries: int = DEFAULT_MAX_RETRIES,
    base_delay: float = DEFAULT_BASE_DELAY_SECONDS,
    request_delay: float | None = None,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> list[AssetQuoteState]:
    """Verilen (symbol, market, currency) listesi icin BIST/ABD fiyatlarini toplar."""
    timestamp = now or utc_now()
    existing_lookup = existing_map or {}
    effective_delay = (
        DEFAULT_POLITE_REQUEST_DELAY_SECONDS
        if request_delay is None and fetcher is default_http_fetch
        else (request_delay or 0.0)
    )
    results: list[AssetQuoteState] = []
    eligible_idx = 0
    for symbol, market, currency in targets:
        if market not in {"BIST", "US", "COMMODITY", "EUROBOND", "BYF"}:
            continue
        if eligible_idx > 0 and effective_delay > 0:
            sleep_fn(effective_delay)
        eligible_idx += 1
        results.append(
            fetch_yahoo_quote(
                symbol=symbol,
                market=market,
                currency=currency,
                existing=existing_lookup.get((symbol, market)),
                timeout=timeout,
                fetcher=fetcher,
                now=timestamp,
                max_retries=max_retries,
                base_delay=base_delay,
                sleep_fn=sleep_fn,
            )
        )
    return results
