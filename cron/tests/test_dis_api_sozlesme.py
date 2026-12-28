"""Haftalik canli dis API sozlesme kontrolu kabul testleri (K1-K8 ve EK1)."""

from __future__ import annotations

import http.client
import json
import urllib.error
from typing import Mapping
from unittest.mock import patch

from cron.sozlesme_kontrol import run_live_contract_checks


def _yahoo_ok_payload(closes: list[float | None] | None = None, price: float = 100.5) -> bytes:
    close_list = [100.5] if closes is None else closes
    timestamps = [1733600000 + i * 86400 for i in range(len(close_list))]
    return json.dumps(
        {
            "chart": {
                "result": [
                    {
                        "meta": {"regularMarketPrice": price},
                        "timestamp": timestamps,
                        "indicators": {"quote": [{"close": close_list}]},
                    }
                ]
            }
        }
    ).encode()


def _default_ok_response(url: str) -> bytes:
    if "finance.yahoo.com" in url:
        return _yahoo_ok_payload()
    if "fonfiyat.com.tr" in url:
        return json.dumps([{"kod": "AFT", "fiyat": 1.23, "gunluk": 0.5}]).encode()
    if "binance" in url:
        return b'{"price":"36.5"}'
    if "tcmb.gov.tr" in url:
        return b'<Tarih_Date Tarih="08.12.2026"><Currency Kod="USD"><ForexSelling>36.10</ForexSelling></Currency></Tarih_Date>'
    raise ValueError(url)


def test_k1_yahoo_retries_twice_on_429_then_succeeds() -> None:
    counts: dict[str, int] = {}
    sleeps: list[float] = []

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        counts[url] = counts.get(url, 0) + 1
        if "THYAO.IS" in url and counts[url] <= 2:
            raise urllib.error.HTTPError(url, 429, "Too Many Requests", hdrs=None, fp=None)  # type: ignore[arg-type]
        return _default_ok_response(url)

    with patch("time.sleep", side_effect=sleeps.append):
        checks = run_live_contract_checks(fetcher=fetcher)

    thyao = next(c for c in checks if c.target == "THYAO.IS")
    assert thyao.ok is True
    thyao_url = next(u for u in counts if "THYAO.IS" in u)
    assert counts[thyao_url] == 3
    assert sleeps == [1.0, 2.0]


def test_k2_tcmb_retries_network_error_then_succeeds() -> None:
    tcmb_calls = 0
    sleeps: list[float] = []

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        nonlocal tcmb_calls
        if "tcmb.gov.tr" in url:
            tcmb_calls += 1
            if tcmb_calls == 1:
                raise urllib.error.URLError("temporary network reset")
        return _default_ok_response(url)

    with patch("time.sleep", side_effect=sleeps.append):
        checks = run_live_contract_checks(fetcher=fetcher)

    tcmb = next(c for c in checks if c.source == "tcmb")
    assert tcmb.ok is True
    assert tcmb_calls == 2
    assert sleeps == [1.0]


def test_k3_persistent_429_and_timeout_exhaust_3_attempts() -> None:
    counts: dict[str, int] = {}

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        counts[url] = counts.get(url, 0) + 1
        if "VOO" in url:
            raise urllib.error.HTTPError(url, 429, "Too Many Requests", hdrs=None, fp=None)  # type: ignore[arg-type]
        if "tcmb.gov.tr" in url:
            raise TimeoutError("timed out")
        return _default_ok_response(url)

    with patch("time.sleep"):
        checks = run_live_contract_checks(fetcher=fetcher)

    voo = next(c for c in checks if c.target == "VOO")
    tcmb = next(c for c in checks if c.source == "tcmb")
    assert voo.ok is False and voo.detail == "http_429"
    assert tcmb.ok is False and tcmb.detail == "timeout"
    assert counts[next(u for u in counts if "VOO" in u)] == 3
    assert counts[next(u for u in counts if "tcmb.gov.tr" in u)] == 3


def test_k4_permanent_404_and_schema_or_zero_price_do_not_retry() -> None:
    counts: dict[str, int] = {}

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        counts[url] = counts.get(url, 0) + 1
        if "THYAO.IS" in url:
            raise urllib.error.HTTPError(url, 404, "Not Found", hdrs=None, fp=None)  # type: ignore[arg-type]
        if "GLDTR.IS" in url:
            return _yahoo_ok_payload(price=0)
        if "fonfiyat.com.tr" in url:
            return json.dumps([{"kod": "AFT", "fiyat": 1.23}]).encode()
        return _default_ok_response(url)

    with patch("time.sleep"):
        checks = run_live_contract_checks(fetcher=fetcher)

    by_target = {c.target: c for c in checks}
    assert by_target["THYAO.IS"].ok is False and by_target["THYAO.IS"].detail == "http_404"
    assert by_target["GLDTR.IS"].ok is False and by_target["GLDTR.IS"].detail == "missing_or_invalid_regularMarketPrice"
    assert by_target["funds.json?tip=all"].ok is False and by_target["funds.json?tip=all"].detail == "schema_drift_missing_gunluk"
    assert counts[next(u for u in counts if "THYAO.IS" in u)] == 1
    assert counts[next(u for u in counts if "GLDTR.IS" in u)] == 1
    assert counts[next(u for u in counts if "fonfiyat.com.tr" in u)] == 1


def test_k5_yahoo_5d_handles_empty_today_candle_and_rejects_all_empty() -> None:
    def fetcher_prev_valid(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "finance.yahoo.com" in url:
            if "range=5d" in url:
                return _yahoo_ok_payload(closes=[98.2, 99.4, None])
            return _yahoo_ok_payload(closes=[None])
        return _default_ok_response(url)

    with patch("time.sleep"):
        ok_checks = run_live_contract_checks(fetcher=fetcher_prev_valid)
    assert all(c.ok for c in ok_checks if c.source == "yahoo")

    def fetcher_all_empty(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "finance.yahoo.com" in url:
            return _yahoo_ok_payload(closes=[None, None, None, None, None])
        return _default_ok_response(url)

    with patch("time.sleep"):
        bad_checks = run_live_contract_checks(fetcher=fetcher_all_empty)
    yahoo_bad = [c for c in bad_checks if c.source == "yahoo"]
    assert len(yahoo_bad) == 3
    assert all(not c.ok and c.detail == "missing_daily_candle" for c in yahoo_bad)


def test_k6_contract_uses_range_5d_while_price_pipeline_keeps_range_1d() -> None:
    from cron.bist_us_yahoo import YAHOO_CHART_URL

    seen_yahoo_urls: list[str] = []

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "finance.yahoo.com" in url:
            seen_yahoo_urls.append(url)
        return _default_ok_response(url)

    with patch("time.sleep"):
        run_live_contract_checks(fetcher=fetcher)

    assert "range=1d" in YAHOO_CHART_URL
    assert len(seen_yahoo_urls) == 3
    assert all("range=5d" in u for u in seen_yahoo_urls)


def test_k7_single_failure_still_checks_all_7_and_binance_fallback_works() -> None:
    from cron.sozlesme_kontrol import main as contract_main

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "fonfiyat.com.tr" in url:
            raise urllib.error.HTTPError(url, 404, "Not Found", hdrs=None, fp=None)  # type: ignore[arg-type]
        if "data-api.binance.vision" in url:
            raise urllib.error.HTTPError(url, 451, "Unavailable", hdrs=None, fp=None)  # type: ignore[arg-type]
        return _default_ok_response(url)

    with patch("time.sleep"):
        checks = run_live_contract_checks(fetcher=fetcher)
    assert len(checks) == 7
    assert sum(1 for c in checks if c.ok) == 6
    assert all(c.ok for c in checks if c.source == "binance")

    with patch("cron.sozlesme_kontrol.run_live_contract_checks", return_value=checks):
        assert contract_main(["--live"]) == 1


def test_k8_worst_case_all_timeouts_stays_within_180_seconds() -> None:
    elapsed = 0.0
    attempts = 0
    sleeps = 0

    def timeout_fetcher(_url: str, timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        nonlocal elapsed, attempts
        attempts += 1
        elapsed += timeout
        raise TimeoutError("simulated timeout")

    def fake_sleep(seconds: float) -> None:
        nonlocal elapsed, sleeps
        sleeps += 1
        elapsed += seconds

    with patch("time.sleep", side_effect=fake_sleep):
        checks = run_live_contract_checks(fetcher=timeout_fetcher)

    assert len(checks) == 7
    assert all(not c.ok and c.detail == "timeout" for c in checks)
    assert attempts == 27 and sleeps == 18
    assert elapsed == 162.0 and elapsed <= 180.0


def test_ek1_1_incomplete_read_retries_then_succeeds() -> None:
    fon_calls = 0

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        nonlocal fon_calls
        if "fonfiyat.com.tr" in url:
            fon_calls += 1
            if fon_calls == 1:
                raise http.client.IncompleteRead(b"partial", 100)
        return _default_ok_response(url)

    with patch("time.sleep"):
        checks = run_live_contract_checks(fetcher=fetcher)

    fon = next(c for c in checks if c.source == "fonfiyat")
    assert fon.ok is True
    assert fon_calls == 2


def test_ek1_2_connection_reset_retries_then_succeeds() -> None:
    tcmb_calls = 0

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        nonlocal tcmb_calls
        if "tcmb.gov.tr" in url:
            tcmb_calls += 1
            if tcmb_calls == 1:
                raise ConnectionResetError("connection reset by peer")
        return _default_ok_response(url)

    with patch("time.sleep"):
        checks = run_live_contract_checks(fetcher=fetcher)

    tcmb = next(c for c in checks if c.source == "tcmb")
    assert tcmb.ok is True
    assert tcmb_calls == 2


def test_ek1_3_persistent_incomplete_read_exhausts_3_attempts() -> None:
    fon_calls = 0

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        nonlocal fon_calls
        if "fonfiyat.com.tr" in url:
            fon_calls += 1
            raise http.client.IncompleteRead(b"partial", 100)
        return _default_ok_response(url)

    with patch("time.sleep"):
        checks = run_live_contract_checks(fetcher=fetcher)

    fon = next(c for c in checks if c.source == "fonfiyat")
    assert fon.ok is False
    assert fon.detail == "error_IncompleteRead"
    assert fon_calls == 3


def test_ek1_4_persistent_503_exhausts_3_attempts() -> None:
    voo_calls = 0

    def fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        nonlocal voo_calls
        if "VOO" in url:
            voo_calls += 1
            raise urllib.error.HTTPError(url, 503, "Service Unavailable", hdrs=None, fp=None)  # type: ignore[arg-type]
        return _default_ok_response(url)

    with patch("time.sleep"):
        checks = run_live_contract_checks(fetcher=fetcher)

    voo = next(c for c in checks if c.target == "VOO")
    assert voo.ok is False
    assert voo.detail == "http_503"
    assert voo_calls == 3
