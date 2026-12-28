"""Faz 1B: Fiziki altin katsayilari, PAXG yedegi, sozlesme kontrolu ve cron saglik alarm testleri."""

from __future__ import annotations

import json
import urllib.error
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Mapping
from unittest.mock import mock_open, patch

from cron.altin_yedek import (
    PHYSICAL_GOLD_MULTIPLIERS,
    TROY_OUNCE_GRAMS,
    build_cron_health_summary,
    write_github_step_summary,
)
from cron.poka_yoke import AssetQuoteState, FxRateState
from cron.runner import DEFAULT_TARGETS, collect_derived_commodity_and_fx_quotes
from cron.sozlesme_kontrol import (
    run_live_contract_checks,
    validate_binance_ticker_contract,
    validate_fonfiyat_contract,
    validate_tcmb_usd_contract,
    validate_yahoo_chart_contract,
)

T0 = datetime(2026, 12, 8, 12, 0, 0, tzinfo=timezone.utc)


def _fx_list() -> list[FxRateState]:
    return [
        FxRateState("USD", "TRY", date(2026, 12, 8), Decimal("36.000000"), "tcmb"),
        FxRateState("EUR", "TRY", date(2026, 12, 8), Decimal("39.000000"), "tcmb"),
    ]


def test_default_targets_contains_all_gold_us_etf_and_bist_etf() -> None:
    keys = {(sym, mkt) for sym, mkt, _cur in DEFAULT_TARGETS}
    for gold in ("GRAM-ALTIN", "CEYREK-ALTIN", "YARIM-ALTIN", "TAM-ALTIN", "CUMHURIYET-ALTIN", "ALTIN-22-AYAR"):
        assert (gold, "COMMODITY") in keys
    for us_etf in ("VOO", "QQQ", "SCHD", "SPY", "TLT", "GLD", "SGOV"):
        assert (us_etf, "US") in keys
    assert ("ALTINS1.IS", "BIST") not in keys
    for byf in ("GLDTR.IS", "GMSTR.IS", "ZPX30.IS"):
        assert (byf, "BYF") in keys


def test_paxg_fallback_derives_all_6_gold_types_when_yahoo_gc_fails() -> None:
    def fallback_fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "GC%3DF" in url or "GC=F" in url:
            raise urllib.error.HTTPError(url, 429, "Too Many Requests", hdrs=None, fp=None)  # type: ignore[arg-type]
        if "SI%3DF" in url or "SI=F" in url:
            return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": "31.1034768"}}]}}).encode()
        if "symbol=PAXGUSDT" in url:
            return json.dumps({"symbol": "PAXGUSDT", "price": "2700.00"}).encode()
        if "symbol=USDTTRY" in url:
            return json.dumps({"symbol": "USDTTRY", "price": "36.50"}).encode()
        raise ValueError(f"unexpected url: {url}")

    derived = collect_derived_commodity_and_fx_quotes({}, _fx_list(), fetcher=fallback_fetcher, now=T0)
    by_sym = {q.symbol: q for q in derived if q.market == "COMMODITY"}

    gram_base = Decimal("2700.00") * Decimal("36.50") / TROY_OUNCE_GRAMS
    for gold_sym, mult in PHYSICAL_GOLD_MULTIPLIERS.items():
        expected = (gram_base * mult).quantize(Decimal("0.00000001"))
        assert by_sym[gold_sym].last_price == expected
        assert by_sym[gold_sym].price_source == "binance"
        assert by_sym[gold_sym].stale_since is None


def test_paxg_extreme_deviation_is_rejected_by_poka_yoke() -> None:
    existing = {
        ("GRAM-ALTIN", "COMMODITY"): AssetQuoteState(
            symbol="GRAM-ALTIN",
            market="COMMODITY",
            currency="TRY",
            price_source="yahoo",
            last_price=Decimal("3100.00000000"),
            price_as_of=T0,
        )
    }

    def extreme_fetcher(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "GC%3DF" in url or "GC=F" in url:
            return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": 0}}]}}).encode()
        if "SI%3DF" in url or "SI=F" in url:
            return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": "31.1034768"}}]}}).encode()
        if "symbol=PAXGUSDT" in url:
            return json.dumps({"symbol": "PAXGUSDT", "price": "27000.00"}).encode()
        if "symbol=USDTTRY" in url:
            return json.dumps({"symbol": "USDTTRY", "price": "36.00"}).encode()
        raise ValueError(f"unexpected url: {url}")

    derived = collect_derived_commodity_and_fx_quotes(existing, _fx_list(), fetcher=extreme_fetcher, now=T0)
    gram = next(q for q in derived if q.symbol == "GRAM-ALTIN")
    assert gram.last_price == Decimal("3100.00000000")
    assert gram.stale_since == T0
    assert gram.last_error == "extreme_deviation"


def test_contract_validators_green_and_red_drift_detection() -> None:
    valid_yahoo = json.dumps(
        {
            "chart": {
                "result": [
                    {
                        "meta": {"regularMarketPrice": 32.45},
                        "timestamp": [1733600000],
                        "indicators": {"quote": [{"close": [32.45]}]},
                    }
                ]
            }
        }
    ).encode()
    assert validate_yahoo_chart_contract("GLDTR.IS", valid_yahoo).ok is True

    # Kirmizi: bos/0 fiyatli GLDTR.IS
    broken_yahoo = json.dumps(
        {"chart": {"result": [{"meta": {"regularMarketPrice": 0}, "timestamp": [], "indicators": {"quote": []}}]}}
    ).encode()
    assert validate_yahoo_chart_contract("GLDTR.IS", broken_yahoo).ok is False

    # Yesil fonfiyat
    valid_fon = json.dumps([{"kod": "AFT", "fiyat": 0.451234, "gunluk": 1.25}]).encode()
    assert validate_fonfiyat_contract(valid_fon).ok is True

    # Kirmizi fonfiyat: "gunluk" anahtari silinmis sema kaymasi
    drifted_fon = json.dumps([{"kod": "AFT", "fiyat": 0.451234}]).encode()
    drifted_res = validate_fonfiyat_contract(drifted_fon)
    assert drifted_res.ok is False
    assert drifted_res.detail == "schema_drift_missing_gunluk"

    # Binance + TCMB yesil/kirmizi
    assert validate_binance_ticker_contract("PAXGUSDT", b'{"symbol":"PAXGUSDT","price":"2700.5"}').ok is True
    assert validate_binance_ticker_contract("PAXGUSDT", b'{"symbol":"PAXGUSDT","price":"0"}').ok is False

    valid_tcmb = b'<Tarih_Date Tarih="08.12.2026"><Currency Kod="USD"><ForexSelling>36.1234</ForexSelling></Currency></Tarih_Date>'
    assert validate_tcmb_usd_contract(valid_tcmb).ok is True
    assert validate_tcmb_usd_contract(b"<Tarih_Date></Tarih_Date>").ok is False


def test_run_live_contract_checks_aggregates_all_7_checks() -> None:
    def mock_live(url: str, _timeout: float, _headers: Mapping[str, str] | None) -> bytes:
        if "finance.yahoo.com" in url:
            return json.dumps(
                {
                    "chart": {
                        "result": [
                            {
                                "meta": {"regularMarketPrice": 100.5},
                                "timestamp": [1733600000],
                                "indicators": {"quote": [{"close": [100.5]}]},
                            }
                        ]
                    }
                }
            ).encode()
        if "fonfiyat.com.tr" in url:
            return json.dumps([{"kod": "AFT", "fiyat": 1.23, "gunluk": 0.5}]).encode()
        if "binance" in url:
            return b'{"price":"36.5"}'
        if "tcmb.gov.tr" in url:
            return b'<Tarih_Date Tarih="08.12.2026"><Currency Kod="USD"><ForexSelling>36.10</ForexSelling></Currency></Tarih_Date>'
        raise ValueError(url)

    checks = run_live_contract_checks(fetcher=mock_live)
    assert len(checks) == 7
    assert all(c.ok for c in checks)
    yahoo_targets = [c.target for c in checks if c.source == "yahoo"]
    assert yahoo_targets == ["THYAO.IS", "GLDTR.IS", "VOO"]


def test_cron_health_summary_triggers_alert_and_writes_step_summary() -> None:
    all_stale_assets = [
        AssetQuoteState("THYAO.IS", "BIST", "TRY", "yahoo", None, None, stale_since=T0, last_error="http_429"),
        AssetQuoteState("AFT", "TEFAS", "TRY", "tefas", None, None, stale_since=T0, last_error="timeout"),
    ]
    summary = build_cron_health_summary(all_stale_assets, _fx_list())
    assert summary["assets_fresh"] == 0
    assert len(summary["alerts"]) == 3

    m_open = mock_open()
    with patch("builtins.open", m_open):
        markdown = write_github_step_summary(summary, summary_path="step_summary.md")
    assert "Kendi Rotan Cron Saglik Ozeti" in markdown
    assert "KRITIK:" in markdown
    m_open.assert_called_once_with("step_summary.md", "a", encoding="utf-8")
    m_open().write.assert_called_once_with(markdown)

