"""TEFAS ve BEFAS fon fiyat toplayicisi (Poka-Yoke zirhli)."""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from typing import Callable, Mapping, Sequence

from cron.poka_yoke import (
    AssetQuoteState,
    apply_asset_poka_yoke,
    classify_fetch_error,
    parse_positive_decimal,
    utc_now,
)

TEFAS_HISTORY_URL = "https://www.tefas.gov.tr/api/DB/BindHistoryInfo"

TefasFetcher = Callable[[str, Mapping[str, str], float], bytes]


def default_tefas_post(url: str, form_data: Mapping[str, str], timeout: float = 12.0) -> bytes:
    """TEFAS API uc noktasina zaman asimli HTTP POST istegi gonderir."""
    encoded = urllib.parse.urlencode(form_data).encode("utf-8")
    headers = {
        "User-Agent": "kendi-rotan-cron/1.0 (+https://github.com)",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Referer": "https://www.tefas.gov.tr/TarihselVeriler.aspx",
        "X-Requested-With": "XMLHttpRequest",
    }
    request = urllib.request.Request(url, data=encoded, headers=headers, method="POST")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def extract_latest_tefas_price(payload: bytes) -> object:
    """TEFAS JSON yanitindan en guncel gecerli fon birim fiyatini (FIYAT) secer."""
    data = json.loads(payload.decode("utf-8"))
    rows = data.get("data") if isinstance(data, dict) else None
    if not isinstance(rows, list) or not rows:
        return None

    def _sort_key(row: Mapping[str, object]) -> int:
        raw_ts = row.get("TARIH")
        try:
            return int(str(raw_ts))
        except (TypeError, ValueError):
            return 0

    for row in sorted(rows, key=_sort_key, reverse=True):
        if not isinstance(row, Mapping):
            continue
        raw_price = row.get("FIYAT")
        if parse_positive_decimal(raw_price, scale=8) is not None:
            return raw_price
    return None


def fetch_tefas_befas_quote(
    symbol: str,
    market: str,
    currency: str = "TRY",
    existing: AssetQuoteState | None = None,
    *,
    as_of_date: date | None = None,
    lookback_days: int = 7,
    timeout: float = 12.0,
    fetcher: TefasFetcher = default_tefas_post,
    now: datetime | None = None,
) -> AssetQuoteState:
    """TEFAS (YAT) veya BEFAS (EMK) fonunun son gecerli fiyatini Poka-Yoke zirhiyla alir."""
    timestamp = now or utc_now()
    end_day = as_of_date or timestamp.date()
    start_day = end_day - timedelta(days=lookback_days)
    fontip = "EMK" if market == "BEFAS" else "YAT"
    source = "befas" if market == "BEFAS" else "tefas"

    form_data = {
        "fontip": fontip,
        "fonkod": symbol.strip().upper(),
        "bastarih": start_day.strftime("%d.%m.%Y"),
        "bittarih": end_day.strftime("%d.%m.%Y"),
    }

    try:
        raw_bytes = fetcher(TEFAS_HISTORY_URL, form_data, timeout)
        raw_price = extract_latest_tefas_price(raw_bytes)
        return apply_asset_poka_yoke(
            existing,
            symbol=symbol,
            market=market,
            currency=currency,
            price_source=source,
            raw_price=raw_price,
            now=timestamp,
        )
    except Exception as exc:
        return apply_asset_poka_yoke(
            existing,
            symbol=symbol,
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
    fetcher: TefasFetcher = default_tefas_post,
    now: datetime | None = None,
) -> list[AssetQuoteState]:
    """Verilen TEFAS/BEFAS hedefleri icin fon fiyatlarini toplar."""
    timestamp = now or utc_now()
    existing_lookup = existing_map or {}
    results: list[AssetQuoteState] = []
    for symbol, market, currency in targets:
        if market not in {"TEFAS", "BEFAS"}:
            continue
        results.append(
            fetch_tefas_befas_quote(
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
