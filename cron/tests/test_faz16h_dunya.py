"""Faz 16H: global ETF, endeks ve asiri sapma Poka-Yoke."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal

from cron.bist_us_yahoo import fetch_yahoo_quote
from cron.poka_yoke import AssetQuoteState
from cron.runner import DEFAULT_TARGETS, persist_asset_quote

T0 = datetime(2026, 12, 6, 18, 0, tzinfo=timezone.utc)


def test_core_global_symbols_are_in_the_catalog() -> None:
    keys = {(symbol, market) for symbol, market, _currency in DEFAULT_TARGETS}
    assert ("VOO", "US") in keys
    assert ("VWCE.DE", "US") in keys
    assert ("^GSPC", "US") in keys
    assert ("^IXIC", "US") in keys
    assert ("GC=F", "COMMODITY") in keys


def test_extreme_move_and_zero_keep_price_and_stamp_stale() -> None:
    urls: list[str] = []

    def fetcher(url: str, _timeout: float, _headers: object) -> bytes:
        urls.append(url)
        symbol = "0" if "VOO" in url else "10"
        if "VWCE.DE" in url:
            symbol = "123.45"
        payload = {"chart": {"result": [{"meta": {"regularMarketPrice": symbol}}]}}
        return json.dumps(payload).encode()

    existing = AssetQuoteState(
        symbol="^GSPC",
        market="US",
        currency="USD",
        price_source="yahoo",
        last_price=Decimal("100.00000000"),
        price_as_of=T0,
    )
    extreme = fetch_yahoo_quote("^GSPC", "US", "USD", existing=existing, fetcher=fetcher, now=T0)
    assert any("%5EGSPC" in url or "^GSPC" in url for url in urls)
    assert extreme.last_price == Decimal("100.00000000")
    assert extreme.stale_since == T0
    assert extreme.last_error == "extreme_deviation"

    zero = fetch_yahoo_quote("VOO", "US", "USD", existing=existing, fetcher=fetcher, now=T0)
    assert zero.last_price == Decimal("100.00000000")
    assert zero.stale_since == T0

    fresh = fetch_yahoo_quote("VWCE.DE", "US", "EUR", existing=None, fetcher=fetcher, now=T0)
    assert fresh.last_price == Decimal("123.45000000")
    assert fresh.stale_since is None
    assert any("VWCE.DE" in url for url in urls)


def test_persist_writes_updated_at_with_stale_since() -> None:
    class Client:
        def __init__(self) -> None:
            self.sql: list[str] = []

        def query(self, sql: str, params: object = ()) -> list[dict[str, object]]:
            del params
            self.sql.append(sql)
            return []

    state = AssetQuoteState(
        symbol="^GSPC",
        market="US",
        currency="USD",
        price_source="yahoo",
        last_price=Decimal("100.00000000"),
        price_as_of=T0,
        stale_since=T0,
        last_error="extreme_deviation",
    )
    client = Client()
    persist_asset_quote(client, state, T0)
    assert len(client.sql) == 1
    assert "stale_since" in client.sql[0]
    assert "updated_at" in client.sql[0]
    assert "last_price =" not in client.sql[0]
