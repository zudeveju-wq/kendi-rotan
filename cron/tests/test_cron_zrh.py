"""Cron Poka-Yoke zirhi, eksik tarih fallback ve kur eslesmesi birim testleri."""

from __future__ import annotations

import json
import urllib.error
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Mapping

import pytest

from cron.bist_us_yahoo import fetch_yahoo_quote, normalize_yahoo_symbol
from cron.kripto_tcmb import (
    fetch_binance_quote,
    fetch_tcmb_historical_rate,
    fetch_tcmb_today_rates,
    normalize_binance_symbol,
)
from cron.poka_yoke import (
    AssetQuoteState,
    FxRateState,
    parse_positive_decimal,
    resolve_fx_rate_with_fallback,
)
from cron.runner import (
    DEFAULT_TARGETS,
    QUARTER_GOLD_PURE_GRAMS,
    TROY_OUNCE_GRAMS,
    build_union_targets,
    collect_derived_commodity_and_fx_quotes,
)
from cron.tefas_befas import (
    collect_tefas_befas_quotes,
    fetch_tefas_befas_quote,
    is_tefas_quote_fresh,
)

T0 = datetime(2026, 3, 10, 9, 0, tzinfo=timezone.utc)
T1 = datetime(2026, 3, 10, 9, 15, tzinfo=timezone.utc)
T2 = datetime(2026, 3, 10, 9, 30, tzinfo=timezone.utc)

TCMB_SAMPLE_XML = b"""<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="10.03.2026" Date="03/10/2026">
  <Currency CurrencyCode="USD">
    <ForexBuying>36.4000</ForexBuying>
    <ForexSelling>36.4850</ForexSelling>
  </Currency>
  <Currency CurrencyCode="EUR">
    <ForexBuying>39.1000</ForexBuying>
    <ForexSelling>39.2150</ForexSelling>
  </Currency>
</Tarih_Date>
"""


def test_parse_positive_decimal_rejects_zero_negative_nan_and_inf() -> None:
    assert parse_positive_decimal("312.45", scale=2) == Decimal("312.45")
    assert parse_positive_decimal("36,4850", scale=6) == Decimal("36.485000")
    for bad in (0, "0", "-5.2", "NaN", "Infinity", "", None, "abc", True):
        assert parse_positive_decimal(bad) is None


def test_yahoo_zero_nan_and_timeout_preserves_existing_and_tracks_stale_since() -> None:
    existing = AssetQuoteState(
        symbol="THYAO.IS",
        market="BIST",
        currency="TRY",
        price_source="yahoo",
        last_price=Decimal("310.50000000"),
        price_as_of=T0,
        stale_since=None,
    )

    def zero_fetcher(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": 0}}]}}).encode()

    stale_first = fetch_yahoo_quote("THYAO.IS", "BIST", "TRY", existing=existing, fetcher=zero_fetcher, now=T1)
    assert stale_first.last_price == Decimal("310.50000000")
    assert stale_first.price_as_of == T0
    assert stale_first.stale_since == T1
    assert stale_first.last_error == "invalid_or_zero_price"

    def timeout_fetcher(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        raise TimeoutError("timed out")

    stale_second = fetch_yahoo_quote("THYAO.IS", "BIST", "TRY", existing=stale_first, fetcher=timeout_fetcher, now=T2)
    assert stale_second.last_price == Decimal("310.50000000")
    assert stale_second.stale_since == T1  # Ilk bozulma zamani korunur
    assert stale_second.last_error == "timeout"

    def valid_fetcher(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": "318.25"}}]}}).encode()

    recovered = fetch_yahoo_quote("THYAO.IS", "BIST", "TRY", existing=stale_second, fetcher=valid_fetcher, now=T2)
    assert recovered.last_price == Decimal("318.25000000")
    assert recovered.stale_since is None
    assert recovered.last_error is None


def test_tefas_befas_rejects_corrupt_price_and_preserves_previous() -> None:
    existing = AssetQuoteState(
        symbol="TTE",
        market="TEFAS",
        currency="TRY",
        price_source="tefas",
        last_price=Decimal("0.84215000"),
        price_as_of=T0,
    )

    def bad_tefas(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        return json.dumps({"data": [{"kod": "TTE", "fiyat": "NaN"}]}).encode()

    after_6h = T0 + timedelta(hours=7)
    result = fetch_tefas_befas_quote("TTE", "TEFAS", "TRY", existing=existing, fetcher=bad_tefas, now=after_6h)
    assert result.last_price == Decimal("0.84215000")
    assert result.stale_since == after_6h


def test_collect_tefas_befas_bulk_fonfiyat_and_6h_fresh_skip() -> None:
    calls: list[str] = []

    def ok_bulk(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        calls.append(url)
        return json.dumps(
            {
                "funds": [
                    {"kod": "AFT", "ad": "Ak Portfoy", "tip": "YAT", "fiyat": "0.54321"},
                    {"code": "AEY", "name": "Anadolu Hayat", "fontip": "EMK", "birim_fiyat": "1.2500"},
                ]
            }
        ).encode()

    targets = [("AFT", "TEFAS", "TRY"), ("AEY", "BEFAS", "TRY")]
    fresh = collect_tefas_befas_quotes(targets, fetcher=ok_bulk, now=T0)
    assert len(calls) == 1
    assert "fonfiyat.com.tr/v1/funds.json?tip=all" in calls[0]
    by_key = {(q.symbol, q.market): q for q in fresh}
    assert by_key[("AFT", "TEFAS")].last_price == Decimal("0.54321000")
    assert by_key[("AFT", "TEFAS")].price_source == "tefas"
    assert by_key[("AEY", "BEFAS")].last_price == Decimal("1.25000000")
    assert by_key[("AEY", "BEFAS")].price_source == "befas"

    # 6 saat icindeki taze kayitlarda tekrar HTTP istegi atilmaz
    calls.clear()
    skipped = collect_tefas_befas_quotes(targets, existing_map=by_key, fetcher=ok_bulk, now=T2)
    assert calls == []
    assert len(skipped) == 2
    assert {(q.symbol, q.market): q.last_price for q in skipped} == {
        ("AFT", "TEFAS"): Decimal("0.54321000"),
        ("AEY", "BEFAS"): Decimal("1.25000000"),
    }


def test_derived_commodity_and_fx_decimal_formulas() -> None:
    def yahoo_commodity_fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "GC%3DF" in url or "GC=F" in url:
            return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": "2650.00"}}]}}).encode()
        if "SI%3DF" in url or "SI=F" in url:
            return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": "31.1034768"}}]}}).encode()
        raise ValueError(f"unexpected url: {url}")

    fx_results = [
        FxRateState(
            base_currency="USD",
            quote_currency="TRY",
            rate_date=date(2026, 3, 10),
            rate=Decimal("36.000000"),
            source="tcmb",
            stale_since=None,
        ),
        FxRateState(
            base_currency="EUR",
            quote_currency="TRY",
            rate_date=date(2026, 3, 10),
            rate=Decimal("39.500000"),
            source="tcmb",
            stale_since=None,
        ),
    ]

    derived = collect_derived_commodity_and_fx_quotes({}, fx_results, fetcher=yahoo_commodity_fetcher, now=T0)
    by_key = {(q.symbol, q.market): q for q in derived}

    expected_gram_altin = (Decimal("2650.00") * Decimal("36.000000") / TROY_OUNCE_GRAMS).quantize(Decimal("0.00000001"))
    expected_ceyrek = (
        (Decimal("2650.00") * Decimal("36.000000") / TROY_OUNCE_GRAMS) * QUARTER_GOLD_PURE_GRAMS
    ).quantize(Decimal("0.00000001"))

    assert by_key[("GRAM-ALTIN", "COMMODITY")].last_price == expected_gram_altin
    assert by_key[("GRAM-ALTIN", "COMMODITY")].price_source == "yahoo"
    assert by_key[("CEYREK-ALTIN", "COMMODITY")].last_price == expected_ceyrek
    assert by_key[("GRAM-GUMUS", "COMMODITY")].last_price == Decimal("36.00000000")
    assert by_key[("USD", "FX")].last_price == Decimal("36.00000000")
    assert by_key[("USD", "FX")].price_source == "tcmb"
    assert by_key[("EUR", "FX")].last_price == Decimal("39.50000000")


def test_binance_crypto_valid_and_error_poka_yoke() -> None:
    assert normalize_yahoo_symbol("thyao", "BIST") == "THYAO.IS"
    assert normalize_binance_symbol("btc") == "BTCUSDT"

    def valid_binance(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        return json.dumps({"symbol": "BTCUSDT", "price": "92450.125"}).encode()

    fresh = fetch_binance_quote("BTC", "USD", fetcher=valid_binance, now=T0)
    assert fresh.last_price == Decimal("92450.12500000")
    assert fresh.stale_since is None

    def http_503(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        raise urllib.error.HTTPError(_url, 503, "Service Unavailable", hdrs={}, fp=None)  # type: ignore[arg-type]

    stale = fetch_binance_quote("BTC", "USD", existing=fresh, fetcher=http_503, now=T1)
    assert stale.last_price == Decimal("92450.12500000")
    assert stale.stale_since == T1
    assert stale.last_error == "http_503"


def test_tcmb_today_fx_matching_and_corrupt_xml_fallback() -> None:
    def ok_tcmb(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        return TCMB_SAMPLE_XML

    rates = fetch_tcmb_today_rates(("USD", "EUR"), fetcher=ok_tcmb, now=T0)
    by_code = {r.base_currency: r for r in rates}
    assert by_code["USD"].rate == Decimal("36.485000")
    assert by_code["EUR"].rate == Decimal("39.215000")
    assert by_code["USD"].rate_date == date(2026, 3, 10)
    assert by_code["USD"].stale_since is None

    def broken_xml(_url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        return b"<Tarih_Date><broken"

    stale_rates = fetch_tcmb_today_rates(("USD", "EUR"), existing_map=by_code, fetcher=broken_xml, now=T1)
    stale_usd = next(r for r in stale_rates if r.base_currency == "USD")
    assert stale_usd.rate == Decimal("36.485000")
    assert stale_usd.stale_since == T1


def test_tcmb_historical_missing_weekend_date_falls_back_to_prior_business_day() -> None:
    friday_xml = b"""<?xml version="1.0" encoding="UTF-8"?>
    <Tarih_Date Tarih="06.03.2026">
      <Currency CurrencyCode="USD">
        <ForexSelling>36.3100</ForexSelling>
      </Currency>
    </Tarih_Date>
    """

    def history_fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if url.endswith("202603/06032026.xml"):
            return friday_xml
        raise urllib.error.HTTPError(url, 404, "Not Found", hdrs={}, fp=None)  # type: ignore[arg-type]

    # 8 Mart 2026 Pazar -> 6 Mart 2026 Cuma kuruna duser
    resolved = fetch_tcmb_historical_rate("USD", date(2026, 3, 8), fetcher=history_fetcher, now=T0)
    assert resolved.rate == Decimal("36.310000")
    assert resolved.rate_date == date(2026, 3, 6)
    assert resolved.stale_since is None


def test_resolve_fx_rate_with_fallback_helper() -> None:
    table = {
        date(2026, 3, 6): Decimal("36.310000"),
        date(2026, 3, 5): Decimal("36.200000"),
    }
    matched = resolve_fx_rate_with_fallback(table, date(2026, 3, 8))
    assert matched == (date(2026, 3, 6), Decimal("36.310000"))

    missing = resolve_fx_rate_with_fallback(table, date(2026, 4, 1), max_lookback_days=5)
    assert missing is None


def test_binance_451_falls_back_to_yahoo_and_preserves_stale_when_both_fail() -> None:
    seen_urls: list[str] = []

    def binance_451_yahoo_ok(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        seen_urls.append(url)
        if "binance" in url:
            raise urllib.error.HTTPError(url, 451, "Unavailable For Legal Reasons", hdrs={}, fp=None)  # type: ignore[arg-type]
        return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": "94120.55"}}]}}).encode()

    recovered = fetch_binance_quote("BTCUSDT", "USD", fetcher=binance_451_yahoo_ok, now=T0)
    assert seen_urls[0].startswith("https://data-api.binance.vision/")
    assert any("BTC-USD" in u for u in seen_urls)
    assert recovered.last_price == Decimal("94120.55000000")
    assert recovered.price_source == "yahoo"
    assert recovered.stale_since is None

    def both_fail(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "binance" in url:
            raise urllib.error.HTTPError(url, 403, "Forbidden", hdrs={}, fp=None)  # type: ignore[arg-type]
        raise TimeoutError("yahoo timeout")

    stale = fetch_binance_quote("BTCUSDT", "USD", existing=recovered, fetcher=both_fail, now=T1)
    assert stale.last_price == Decimal("94120.55000000")
    assert stale.stale_since == T1
    assert stale.last_error == "http_403|yahoo_timeout"


def test_arbusdt_binance_vision_priority_verified_yahoo_and_no_blind_fallback() -> None:
    vision_urls: list[str] = []

    def vision_ok(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        vision_urls.append(url)
        return json.dumps({"symbol": "ARBUSDT", "price": "0.8425"}).encode()

    arb_live = fetch_binance_quote("ARBUSDT", "USD", fetcher=vision_ok, now=T0)
    assert vision_urls == ["https://data-api.binance.vision/api/v3/ticker/price?symbol=ARBUSDT"]
    assert arb_live.last_price == Decimal("0.84250000")
    assert arb_live.price_source == "binance"

    yahoo_urls: list[str] = []

    def binance_blocked_yahoo_ok(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        yahoo_urls.append(url)
        if "binance" in url:
            raise urllib.error.HTTPError(url, 451, "Unavailable For Legal Reasons", hdrs={}, fp=None)  # type: ignore[arg-type]
        return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": "0.8510"}}]}}).encode()

    arb_yahoo = fetch_binance_quote("ARBUSDT", "USD", fetcher=binance_blocked_yahoo_ok, now=T0)
    assert any("ARB11841-USD" in u for u in yahoo_urls)
    assert not any("ARB-USD" in u for u in yahoo_urls)
    assert arb_yahoo.last_price == Decimal("0.85100000")
    assert arb_yahoo.price_source == "yahoo"

    unverified_urls: list[str] = []

    def all_binance_blocked(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        unverified_urls.append(url)
        raise urllib.error.HTTPError(url, 451, "Unavailable For Legal Reasons", hdrs={}, fp=None)  # type: ignore[arg-type]

    unverified = fetch_binance_quote("EIGENUSDT", "USD", fetcher=all_binance_blocked, now=T0)
    assert not any("yahoo" in u for u in unverified_urls)
    assert unverified.last_price is None
    assert unverified.last_error == "http_451|yahoo_unverified_symbol"


def test_build_union_targets_merges_default_catalog_and_existing_assets() -> None:
    existing = {
        ("AKSA.IS", "BIST"): AssetQuoteState(
            symbol="AKSA.IS",
            market="BIST",
            currency="TRY",
            price_source="yahoo",
            last_price=Decimal("12.50000000"),
            price_as_of=T0,
        ),
        ("GLD", "COMMODITY"): AssetQuoteState(
            symbol="GLD",
            market="COMMODITY",
            currency="USD",
            price_source="yahoo",
            last_price=Decimal("240.00000000"),
            price_as_of=T0,
        ),
    }

    union = build_union_targets(existing)
    keys = {(s, m) for s, m, _c in union}
    assert ("AKSA.IS", "BIST") in keys
    assert ("GLD", "COMMODITY") in keys
    for default_symbol, default_market, _default_currency in DEFAULT_TARGETS:
        assert (default_symbol, default_market) in keys
    assert len(union) == len(DEFAULT_TARGETS) + 2


def test_tefas_publish_window_45m_and_outside_6h_guard() -> None:
    morning = datetime(2026, 3, 10, 7, 0, tzinfo=timezone.utc)  # Sali 10:00 TRT
    existing = AssetQuoteState(
        symbol="AFT",
        market="TEFAS",
        currency="TRY",
        price_source="tefas",
        last_price=Decimal("0.54321000"),
        price_as_of=morning,
    )
    assert is_tefas_quote_fresh(existing, datetime(2026, 3, 10, 7, 30, tzinfo=timezone.utc)) is True
    assert is_tefas_quote_fresh(existing, datetime(2026, 3, 10, 12, 35, tzinfo=timezone.utc)) is False

    evening = datetime(2026, 3, 10, 14, 30, tzinfo=timezone.utc)
    evening_quote = AssetQuoteState(
        symbol="AFT",
        market="TEFAS",
        currency="TRY",
        price_source="tefas",
        last_price=Decimal("0.55000000"),
        price_as_of=evening,
    )
    assert is_tefas_quote_fresh(evening_quote, datetime(2026, 3, 10, 19, 0, tzinfo=timezone.utc)) is True

    saturday = datetime(2026, 3, 14, 10, 0, tzinfo=timezone.utc)
    saturday_quote = AssetQuoteState(
        symbol="AFT",
        market="TEFAS",
        currency="TRY",
        price_source="tefas",
        last_price=Decimal("0.55000000"),
        price_as_of=saturday,
    )
    assert is_tefas_quote_fresh(saturday_quote, datetime(2026, 3, 14, 14, 0, tzinfo=timezone.utc)) is True
