"""Yahoo Finance cron istek disiplini ve 429 retry/Poka-Yoke testleri."""

from __future__ import annotations

import io
import json
import urllib.error
from datetime import datetime, timezone
from decimal import Decimal

from cron.bist_us_yahoo import collect_bist_us_quotes, fetch_yahoo_quote
from cron.poka_yoke import AssetQuoteState

NOW = datetime(2026, 12, 9, 12, 0, 0, tzinfo=timezone.utc)


def _yahoo_bytes(price: float) -> bytes:
    return json.dumps(
        {"chart": {"result": [{"meta": {"regularMarketPrice": price}}]}}
    ).encode("utf-8")


def test_http_429_retries_with_backoff_and_succeeds() -> None:
    calls = 0
    sleeps: list[float] = []

    def flaky_fetcher(url: str, timeout: float, headers: object) -> bytes:
        nonlocal calls
        calls += 1
        if calls < 3:
            raise urllib.error.HTTPError(url, 429, "Too Many Requests", {}, io.BytesIO(b""))
        return _yahoo_bytes(325.5)

    state = fetch_yahoo_quote(
        "THYAO",
        "BIST",
        "TRY",
        fetcher=flaky_fetcher,
        now=NOW,
        max_retries=2,
        base_delay=0.1,
        sleep_fn=sleeps.append,
    )

    assert calls == 3
    assert len(sleeps) == 2
    assert state.last_price == Decimal("325.50000000")
    assert state.stale_since is None


def test_http_429_exhausted_preserves_existing_price_poka_yoke() -> None:
    existing = AssetQuoteState(
        symbol="AAPL",
        market="US",
        currency="USD",
        price_source="yahoo",
        last_price=Decimal("220.00000000"),
        price_as_of=NOW,
    )

    def always_429(url: str, timeout: float, headers: object) -> bytes:
        raise urllib.error.HTTPError(url, 429, "Too Many Requests", {}, io.BytesIO(b""))

    state = fetch_yahoo_quote(
        "AAPL",
        "US",
        "USD",
        existing=existing,
        fetcher=always_429,
        now=NOW,
        max_retries=1,
        base_delay=0.01,
        sleep_fn=lambda _: None,
    )

    assert state.last_price == Decimal("220.00000000")
    assert state.stale_since == NOW
    assert state.last_error == "http_429"


def test_collect_applies_polite_delay_between_targets() -> None:
    sleeps: list[float] = []

    def ok_fetcher(url: str, timeout: float, headers: object) -> bytes:
        return _yahoo_bytes(100.0)

    results = collect_bist_us_quotes(
        [("THYAO", "BIST", "TRY"), ("AAPL", "US", "USD")],
        fetcher=ok_fetcher,
        now=NOW,
        request_delay=0.15,
        sleep_fn=sleeps.append,
    )

    assert len(results) == 2
    assert sleeps == [0.15]
