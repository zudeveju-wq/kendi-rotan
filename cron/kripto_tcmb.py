"""Binance kripto ve TCMB guncel/tarihsel kur toplayicisi (Poka-Yoke zirhli)."""

from __future__ import annotations

import json
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Mapping, Sequence

from cron.bist_us_yahoo import YAHOO_CHART_URL, extract_yahoo_price
from cron.poka_yoke import (
    AssetQuoteState,
    FxRateState,
    HttpFetcher,
    apply_asset_poka_yoke,
    apply_fx_poka_yoke,
    classify_fetch_error,
    default_http_fetch,
    parse_positive_decimal,
    utc_now,
)

BINANCE_TICKER_URLS: tuple[str, ...] = (
    "https://data-api.binance.vision/api/v3/ticker/price?symbol={symbol}",
    "https://api.binance.com/api/v3/ticker/price?symbol={symbol}",
)
BINANCE_TICKER_URL = BINANCE_TICKER_URLS[0]
TCMB_TODAY_URL = "https://www.tcmb.gov.tr/kurlar/today.xml"
TCMB_HISTORY_URL = "https://www.tcmb.gov.tr/kurlar/{ym}/{dmy}.xml"


CRYPTO_YAHOO_FALLBACK_ERRORS = frozenset({"http_451", "http_403", "timeout"})

VERIFIED_YAHOO_CRYPTO_MAP: dict[str, str] = {
    "BTCUSDT": "BTC-USD",
    "ETHUSDT": "ETH-USD",
    "SOLUSDT": "SOL-USD",
    "BNBUSDT": "BNB-USD",
    "XRPUSDT": "XRP-USD",
    "AVAXUSDT": "AVAX-USD",
    "ADAUSDT": "ADA-USD",
    "DOGEUSDT": "DOGE-USD",
    "DOTUSDT": "DOT-USD",
    "LINKUSDT": "LINK-USD",
    "ARBUSDT": "ARB11841-USD",
    "OPUSDT": "OP-USD",
    "SUIUSDT": "SUI20947-USD",
    "TONUSDT": "TON11419-USD",
    "APTUSDT": "APT21794-USD",
}


def normalize_binance_symbol(symbol: str) -> str:
    """Kripto sembolunu Binance spot ciftine normalize eder (orn. BTC -> BTCUSDT)."""
    clean = symbol.strip().upper().replace("-", "").replace("/", "")
    if clean.endswith(("USDT", "TRY", "EUR")):
        return clean
    if clean.endswith("USD") and len(clean) > 3:
        return f"{clean[:-3]}USDT"
    return f"{clean}USDT"


def normalize_yahoo_crypto_symbol(symbol: str) -> str | None:
    """Yalnizca dogrulanmis kripto sembollerini Yahoo Finance ciftine cevirir."""
    pair = normalize_binance_symbol(symbol)
    return VERIFIED_YAHOO_CRYPTO_MAP.get(pair)


def _fetch_crypto_yahoo_fallback(
    symbol: str,
    currency: str,
    existing: AssetQuoteState | None,
    *,
    timeout: float,
    fetcher: HttpFetcher,
    timestamp: datetime,
    primary_error: str,
) -> AssetQuoteState:
    yahoo_symbol = normalize_yahoo_crypto_symbol(symbol)
    if yahoo_symbol is None:
        return apply_asset_poka_yoke(
            existing,
            symbol=symbol,
            market="CRYPTO",
            currency=currency,
            price_source="binance",
            raw_price=None,
            now=timestamp,
            error_reason=f"{primary_error}|yahoo_unverified_symbol",
        )
    yahoo_url = YAHOO_CHART_URL.format(symbol=urllib.parse.quote(yahoo_symbol, safe="-."))
    try:
        raw_bytes = fetcher(yahoo_url, timeout, None)
        raw_price = extract_yahoo_price(raw_bytes)
        if parse_positive_decimal(raw_price, scale=8) is not None:
            return apply_asset_poka_yoke(
                existing,
                symbol=symbol,
                market="CRYPTO",
                currency=currency,
                price_source="yahoo",
                raw_price=raw_price,
                now=timestamp,
            )
        return apply_asset_poka_yoke(
            existing,
            symbol=symbol,
            market="CRYPTO",
            currency=currency,
            price_source="yahoo",
            raw_price=None,
            now=timestamp,
            error_reason=f"{primary_error}|yahoo_invalid_price",
        )
    except Exception as fallback_exc:
        return apply_asset_poka_yoke(
            existing,
            symbol=symbol,
            market="CRYPTO",
            currency=currency,
            price_source="yahoo",
            raw_price=None,
            now=timestamp,
            error_reason=f"{primary_error}|yahoo_{classify_fetch_error(fallback_exc)}",
        )


def fetch_binance_quote(
    symbol: str,
    currency: str = "USD",
    existing: AssetQuoteState | None = None,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> AssetQuoteState:
    """Binance spot fiyatini Poka-Yoke zirhiyla gunceller; 451/403/timeout'ta dogrulanmis Yahoo'ya duser."""
    timestamp = now or utc_now()
    pair = normalize_binance_symbol(symbol)
    last_error = "invalid_or_zero_price"

    for template in BINANCE_TICKER_URLS:
        url = template.format(symbol=urllib.parse.quote(pair, safe=""))
        try:
            payload = fetcher(url, timeout, None)
            data = json.loads(payload.decode("utf-8"))
            raw_price = data.get("price") if isinstance(data, dict) else None
            if parse_positive_decimal(raw_price, scale=8) is not None:
                return apply_asset_poka_yoke(
                    existing,
                    symbol=symbol,
                    market="CRYPTO",
                    currency=currency,
                    price_source="binance",
                    raw_price=raw_price,
                    now=timestamp,
                )
            last_error = "invalid_or_zero_price"
        except Exception as exc:
            last_error = classify_fetch_error(exc)

    if last_error in CRYPTO_YAHOO_FALLBACK_ERRORS:
        return _fetch_crypto_yahoo_fallback(
            symbol=symbol,
            currency=currency,
            existing=existing,
            timeout=timeout,
            fetcher=fetcher,
            timestamp=timestamp,
            primary_error=last_error,
        )
    return apply_asset_poka_yoke(
        existing,
        symbol=symbol,
        market="CRYPTO",
        currency=currency,
        price_source="binance",
        raw_price=None,
        now=timestamp,
        error_reason=last_error,
    )


def collect_crypto_quotes(
    targets: Sequence[tuple[str, str, str]],
    existing_map: Mapping[tuple[str, str], AssetQuoteState] | None = None,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> list[AssetQuoteState]:
    """CRYPTO piyasa hedefleri icin Binance fiyatlarini toplar."""
    timestamp = now or utc_now()
    existing_lookup = existing_map or {}
    results: list[AssetQuoteState] = []
    for symbol, market, currency in targets:
        if market != "CRYPTO":
            continue
        results.append(
            fetch_binance_quote(
                symbol=symbol,
                currency=currency,
                existing=existing_lookup.get((symbol, market)),
                timeout=timeout,
                fetcher=fetcher,
                now=timestamp,
            )
        )
    return results


def parse_tcmb_xml(xml_bytes: bytes, currencies: Sequence[str] = ("USD", "EUR")) -> tuple[date | None, dict[str, Decimal]]:
    """TCMB XML yanitindan tarih ve gecerli pozitif doviz satis kurlarini ayristirir."""
    root = ET.fromstring(xml_bytes)
    parsed_date: date | None = None
    raw_date = root.attrib.get("Tarih") or root.attrib.get("Date")
    if raw_date:
        for fmt in ("%d.%m.%Y", "%m/%d/%Y"):
            try:
                parsed_date = datetime.strptime(raw_date.strip(), fmt).date()
                break
            except ValueError:
                continue

    wanted = {code.upper() for code in currencies}
    rates: dict[str, Decimal] = {}
    for node in root.findall("Currency"):
        code = (node.attrib.get("CurrencyCode") or node.attrib.get("Kod") or "").strip().upper()
        if code not in wanted:
            continue
        raw_rate = (
            (node.findtext("ForexSelling") or "").strip()
            or (node.findtext("BanknoteSelling") or "").strip()
            or (node.findtext("ForexBuying") or "").strip()
        )
        valid = parse_positive_decimal(raw_rate, scale=6)
        if valid is not None:
            rates[code] = valid
    return parsed_date, rates


def fetch_tcmb_today_rates(
    currencies: Sequence[str] = ("USD", "EUR"),
    existing_map: Mapping[str, FxRateState] | None = None,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> list[FxRateState]:
    """TCMB today.xml uzerinden guncel kurlari Poka-Yoke zirhiyla toplar."""
    timestamp = now or utc_now()
    existing_lookup = existing_map or {}
    fallback_date = timestamp.date()

    try:
        xml_bytes = fetcher(TCMB_TODAY_URL, timeout, None)
        xml_date, parsed_rates = parse_tcmb_xml(xml_bytes, currencies=currencies)
        rate_date = xml_date or fallback_date
        return [
            apply_fx_poka_yoke(
                existing_lookup.get(code),
                base_currency=code,
                quote_currency="TRY",
                rate_date=rate_date,
                source="tcmb",
                raw_rate=parsed_rates.get(code),
                now=timestamp,
            )
            for code in currencies
        ]
    except Exception as exc:
        reason = classify_fetch_error(exc)
        return [
            apply_fx_poka_yoke(
                existing_lookup.get(code),
                base_currency=code,
                quote_currency="TRY",
                rate_date=fallback_date,
                source="tcmb",
                raw_rate=None,
                now=timestamp,
                error_reason=reason,
            )
            for code in currencies
        ]


def fetch_tcmb_historical_rate(
    base_currency: str,
    target_date: date,
    existing: FxRateState | None = None,
    *,
    max_lookback_days: int = 10,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> FxRateState:
    """Verilen tarih icin TCMB arsiv kurunu ceker; tatil/hafta sonu eksikliginde onceki is gunune duser."""
    timestamp = now or utc_now()
    code = base_currency.strip().upper()
    last_error = "missing_historical_rate"

    for offset in range(max_lookback_days + 1):
        candidate_date = target_date - timedelta(days=offset)
        url = TCMB_HISTORY_URL.format(
            ym=candidate_date.strftime("%Y%m"),
            dmy=candidate_date.strftime("%d%m%Y"),
        )
        try:
            xml_bytes = fetcher(url, timeout, None)
            xml_date, rates = parse_tcmb_xml(xml_bytes, currencies=(code,))
            if code in rates:
                return apply_fx_poka_yoke(
                    existing,
                    base_currency=code,
                    quote_currency="TRY",
                    rate_date=xml_date or candidate_date,
                    source="tcmb_historical",
                    raw_rate=rates[code],
                    now=timestamp,
                )
        except Exception as exc:
            last_error = classify_fetch_error(exc)
            continue

    return apply_fx_poka_yoke(
        existing,
        base_currency=code,
        quote_currency="TRY",
        rate_date=target_date,
        source="tcmb_historical",
        raw_rate=None,
        now=timestamp,
        error_reason=last_error,
    )
