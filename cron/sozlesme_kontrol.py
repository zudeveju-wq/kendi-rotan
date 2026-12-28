"""Canli dis API sozlesme (contract) denetleyicisi — salt-okunur sema kontrolu."""

from __future__ import annotations

import argparse
import http.client
import json
import os
import sys
import time
import urllib.parse
from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation
from typing import Any, Callable, Sequence

from cron.bist_us_yahoo import YAHOO_CHART_URL, _is_retryable_exception
from cron.kripto_tcmb import BINANCE_TICKER_URLS, TCMB_TODAY_URL, parse_tcmb_xml
from cron.poka_yoke import HttpFetcher, classify_fetch_error, default_http_fetch, parse_positive_decimal

FONFIYAT_ALL_URL = "https://fonfiyat.com.tr/v1/funds.json?tip=all"
YAHOO_CONTRACT_CHART_URL = YAHOO_CHART_URL.replace("range=1d", "range=5d")
YAHOO_CONTRACT_SYMBOLS: tuple[str, ...] = ("THYAO.IS", "GLDTR.IS", "VOO")
BINANCE_CONTRACT_SYMBOLS: tuple[str, ...] = ("PAXGUSDT", "USDTTRY")
CONTRACT_MAX_ATTEMPTS = 3
CONTRACT_DEFAULT_TIMEOUT_SECONDS = 5.0
CONTRACT_RETRY_BASE_DELAY_SECONDS = 1.0


@dataclass(frozen=True)
class ContractCheckResult:
    """Tek bir dis API sozlesme kontrolunun sonucu."""

    source: str
    target: str
    ok: bool
    detail: str
    sample_value: str | None = None


def _parse_finite_decimal(raw: object) -> Decimal | None:
    if raw is None or isinstance(raw, bool):
        return None
    text = str(raw).strip().replace(",", ".").replace("%", "")
    if not text:
        return None
    try:
        dec = Decimal(text)
    except InvalidOperation:
        return None
    return dec if dec.is_finite() else None


def validate_yahoo_chart_contract(symbol: str, payload: bytes) -> ContractCheckResult:
    """Yahoo chart yanitinda pozitif regularMarketPrice ve en az 1 gecerli gunluk mum arar."""
    try:
        data = json.loads(payload.decode("utf-8"))
    except Exception as exc:
        return ContractCheckResult("yahoo", symbol, False, f"json_parse_error:{type(exc).__name__}")

    results = (data.get("chart") or {}).get("result") if isinstance(data, dict) else None
    if not isinstance(results, list) or not results or not isinstance(results[0], dict):
        return ContractCheckResult("yahoo", symbol, False, "missing_chart_result")

    first = results[0]
    meta = first.get("meta") if isinstance(first.get("meta"), dict) else {}
    price = parse_positive_decimal(meta.get("regularMarketPrice"), scale=8)
    if price is None:
        return ContractCheckResult("yahoo", symbol, False, "missing_or_invalid_regularMarketPrice")

    timestamps = first.get("timestamp")
    indicators = first.get("indicators") if isinstance(first.get("indicators"), dict) else {}
    quotes = indicators.get("quote") if isinstance(indicators.get("quote"), list) else []
    closes = quotes[0].get("close") if quotes and isinstance(quotes[0], dict) else None
    has_candle = (
        isinstance(timestamps, list)
        and len(timestamps) > 0
        and isinstance(closes, list)
        and any(parse_positive_decimal(c, scale=8) is not None for c in closes)
    )
    if not has_candle:
        return ContractCheckResult("yahoo", symbol, False, "missing_daily_candle")

    return ContractCheckResult("yahoo", symbol, True, "ok", sample_value=str(price))


def validate_fonfiyat_contract(payload: bytes) -> ContractCheckResult:
    """fonfiyat.com.tr/v1/funds.json?tip=all yanitinda 'gunluk' ve 'fiyat' alanlarini dogrular."""
    try:
        data = json.loads(payload.decode("utf-8"))
    except Exception as exc:
        return ContractCheckResult("fonfiyat", "funds.json?tip=all", False, f"json_parse_error:{type(exc).__name__}")

    rows: list[dict[str, Any]] = []
    if isinstance(data, list):
        rows = [r for r in data if isinstance(r, dict)]
    elif isinstance(data, dict):
        for key in ("data", "funds", "items", "results"):
            nested = data.get(key)
            if isinstance(nested, list):
                rows = [r for r in nested if isinstance(r, dict)]
                break

    if not rows:
        return ContractCheckResult("fonfiyat", "funds.json?tip=all", False, "empty_or_missing_rows")

    valid_fiyat = 0
    valid_gunluk = 0
    for row in rows:
        if "fiyat" in row and parse_positive_decimal(row.get("fiyat"), scale=8) is not None:
            valid_fiyat += 1
        if "gunluk" in row and _parse_finite_decimal(row.get("gunluk")) is not None:
            valid_gunluk += 1

    if valid_fiyat == 0:
        return ContractCheckResult("fonfiyat", "funds.json?tip=all", False, "schema_drift_missing_fiyat")
    if valid_gunluk == 0:
        return ContractCheckResult("fonfiyat", "funds.json?tip=all", False, "schema_drift_missing_gunluk")

    return ContractCheckResult(
        "fonfiyat",
        "funds.json?tip=all",
        True,
        "ok",
        sample_value=f"rows={len(rows)},fiyat={valid_fiyat},gunluk={valid_gunluk}",
    )


def validate_binance_ticker_contract(symbol: str, payload: bytes) -> ContractCheckResult:
    """Binance spot ticker yanitinda pozitif 'price' alanini dogrular."""
    try:
        data = json.loads(payload.decode("utf-8"))
    except Exception as exc:
        return ContractCheckResult("binance", symbol, False, f"json_parse_error:{type(exc).__name__}")

    if not isinstance(data, dict):
        return ContractCheckResult("binance", symbol, False, "invalid_payload_type")
    price = parse_positive_decimal(data.get("price"), scale=8)
    if price is None:
        return ContractCheckResult("binance", symbol, False, "missing_or_invalid_price")
    return ContractCheckResult("binance", symbol, True, "ok", sample_value=str(price))


def validate_tcmb_usd_contract(payload: bytes) -> ContractCheckResult:
    """TCMB today.xml yanitinda pozitif USD/TRY kurunu dogrular."""
    try:
        _rate_date, rates = parse_tcmb_xml(payload, currencies=("USD",))
    except Exception as exc:
        return ContractCheckResult("tcmb", "USD", False, f"xml_parse_error:{type(exc).__name__}")

    usd = rates.get("USD")
    if usd is None or usd <= 0:
        return ContractCheckResult("tcmb", "USD", False, "missing_or_invalid_usd_rate")
    return ContractCheckResult("tcmb", "USD", True, "ok", sample_value=str(usd))


def _is_contract_retryable_exception(exc: Exception) -> bool:
    """Sozlesme kontrolu icin gecici ag/HTTP ve kopan yanit hatalarini ayirir."""
    return _is_retryable_exception(exc) or isinstance(exc, (http.client.IncompleteRead, ConnectionError))


def _fetch_with_retry(
    url: str,
    *,
    fetcher: HttpFetcher,
    timeout: float,
    max_attempts: int = CONTRACT_MAX_ATTEMPTS,
    base_delay: float = CONTRACT_RETRY_BASE_DELAY_SECONDS,
    sleep_fn: Callable[[float], None] | None = None,
) -> bytes:
    """Gecici ag/HTTP ve kopan yanit hatalarinda artan beklemeyle yeniden dener."""
    wait = time.sleep if sleep_fn is None else sleep_fn
    for attempt in range(max_attempts - 1):
        try:
            return fetcher(url, timeout, None)
        except Exception as exc:
            if not _is_contract_retryable_exception(exc):
                raise
            wait(base_delay * (2**attempt))
    return fetcher(url, timeout, None)


def run_live_contract_checks(
    *,
    fetcher: HttpFetcher = default_http_fetch,
    timeout: float = CONTRACT_DEFAULT_TIMEOUT_SECONDS,
    max_attempts: int = CONTRACT_MAX_ATTEMPTS,
    base_delay: float = CONTRACT_RETRY_BASE_DELAY_SECONDS,
    sleep_fn: Callable[[float], None] | None = None,
) -> list[ContractCheckResult]:
    """Tum kritik dis API sozlesmelerini canli olarak denetler (salt-okunur)."""
    results: list[ContractCheckResult] = []
    retry_kw = {
        "fetcher": fetcher,
        "timeout": timeout,
        "max_attempts": max_attempts,
        "base_delay": base_delay,
        "sleep_fn": sleep_fn,
    }

    for symbol in YAHOO_CONTRACT_SYMBOLS:
        url = YAHOO_CONTRACT_CHART_URL.format(symbol=urllib.parse.quote(symbol, safe="."))
        try:
            payload = _fetch_with_retry(url, **retry_kw)
            results.append(validate_yahoo_chart_contract(symbol, payload))
        except Exception as exc:
            results.append(ContractCheckResult("yahoo", symbol, False, classify_fetch_error(exc)))

    try:
        fon_payload = _fetch_with_retry(FONFIYAT_ALL_URL, **retry_kw)
        results.append(validate_fonfiyat_contract(fon_payload))
    except Exception as exc:
        results.append(ContractCheckResult("fonfiyat", "funds.json?tip=all", False, classify_fetch_error(exc)))

    for pair in BINANCE_CONTRACT_SYMBOLS:
        last_result: ContractCheckResult | None = None
        for template in BINANCE_TICKER_URLS:
            url = template.format(symbol=urllib.parse.quote(pair, safe=""))
            try:
                payload = _fetch_with_retry(url, **retry_kw)
                check = validate_binance_ticker_contract(pair, payload)
                last_result = check
                if check.ok:
                    break
            except Exception as exc:
                last_result = ContractCheckResult("binance", pair, False, classify_fetch_error(exc))
        results.append(last_result or ContractCheckResult("binance", pair, False, "no_endpoint"))

    try:
        tcmb_payload = _fetch_with_retry(TCMB_TODAY_URL, **retry_kw)
        results.append(validate_tcmb_usd_contract(tcmb_payload))
    except Exception as exc:
        results.append(ContractCheckResult("tcmb", "USD", False, classify_fetch_error(exc)))

    return results


def _write_summary_markdown(results: Sequence[ContractCheckResult]) -> None:
    target = os.environ.get("GITHUB_STEP_SUMMARY", "").strip()
    if not target:
        return
    lines = [
        "### Canli Dis API Sozlesme Kontrolu",
        "",
        "| Kaynak | Hedef | Durum | Detay | Ornek |",
        "| --- | --- | --- | --- | --- |",
    ]
    for item in results:
        status = "OK" if item.ok else "HATA"
        lines.append(f"| {item.source} | {item.target} | {status} | {item.detail} | {item.sample_value or '-'} |")
    with open(target, "a", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Kendi Rotan dis API sozlesme kontrolu")
    parser.add_argument("--live", action="store_true", help="Gercek dis API uc noktalarini salt-okunur dogrula")
    args = parser.parse_args(argv)

    if not args.live:
        print("Canli denetim icin --live bayragini verin.", file=sys.stderr)
        return 2

    results = run_live_contract_checks()
    failed = [r for r in results if not r.ok]
    report = {
        "ok": len(failed) == 0,
        "total": len(results),
        "failed": len(failed),
        "checks": [asdict(r) for r in results],
    }
    print(json.dumps(report, ensure_ascii=True))
    _write_summary_markdown(results)
    if failed:
        print(
            f"::error::Dis API sozlesme kontrolu basarisiz: {', '.join(f'{r.source}:{r.target}({r.detail})' for r in failed)}",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
