"""Tum cron veri kaynaklari icin ortak Poka-Yoke fiyat ve kur zirhi."""

from __future__ import annotations

import socket
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Callable, Mapping


def utc_now() -> datetime:
    """UTC zaman damgasi dondurur."""
    return datetime.now(timezone.utc)


def parse_positive_decimal(raw: object, scale: int = 8) -> Decimal | None:
    """Pozitif ve sonlu Decimal uretir; 0, negatif, NaN, Inf veya bozuk veride None doner."""
    if raw is None or isinstance(raw, bool):
        return None
    text = str(raw).strip().replace(",", ".")
    if not text:
        return None
    try:
        value = Decimal(text)
    except InvalidOperation:
        return None
    if not value.is_finite() or value <= 0:
        return None
    quant = Decimal("1").scaleb(-scale)
    return value.quantize(quant, rounding=ROUND_HALF_UP)


DELAYED_MARKETS = frozenset({"BIST", "EUROBOND", "BYF"})


def resolve_delay_metadata(market: str) -> tuple[bool, int]:
    """BIST, Eurobond ve BYF kaynaklari icin 15 dk gecikme meta bilgisini dondurur."""
    is_delayed = market.strip().upper() in DELAYED_MARKETS
    return (is_delayed, 15 if is_delayed else 0)


@dataclass(frozen=True)
class AssetQuoteState:
    """Varligin mevcut veya guncellenmis fiyat durumu."""

    symbol: str
    market: str
    currency: str
    price_source: str
    last_price: Decimal | None
    price_as_of: datetime | None
    stale_since: datetime | None = None
    last_error: str | None = None
    is_delayed: bool = False
    delay_minutes: int = 0


@dataclass(frozen=True)
class FxRateState:
    """Doviz kurunun mevcut veya guncellenmis durumu."""

    base_currency: str
    quote_currency: str
    rate_date: date
    rate: Decimal | None
    source: str
    stale_since: datetime | None = None
    last_error: str | None = None


def _is_extreme_deviation(existing: AssetQuoteState | None, parsed: Decimal) -> bool:
    """Onceki fiyata gore 5 kattan buyuk veya %80'den derin sapmayi reddeder."""
    if existing is None or existing.last_price is None or existing.last_price <= 0:
        return False
    ratio = parsed / existing.last_price
    return ratio < Decimal("0.2") or ratio > Decimal("5")


def apply_asset_poka_yoke(
    existing: AssetQuoteState | None,
    *,
    symbol: str,
    market: str,
    currency: str,
    price_source: str,
    raw_price: object,
    now: datetime,
    error_reason: str | None = None,
) -> AssetQuoteState:
    """Gecerli fiyat gelirse gunceller; 0/NaN/hata durumunda mevcut fiyati korur ve stale_since yazar."""
    is_delayed, delay_minutes = resolve_delay_metadata(market)
    parsed = parse_positive_decimal(raw_price, scale=8) if error_reason is None else None
    if parsed is not None and _is_extreme_deviation(existing, parsed):
        error_reason = "extreme_deviation"
        parsed = None
    if parsed is not None:
        return AssetQuoteState(
            symbol=symbol,
            market=market,
            currency=currency,
            price_source=price_source,
            last_price=parsed,
            price_as_of=now,
            stale_since=None,
            last_error=None,
            is_delayed=is_delayed,
            delay_minutes=delay_minutes,
        )

    reason = (error_reason or "invalid_or_zero_price")[:240]
    if existing is not None:
        existing_delayed, existing_delay_min = resolve_delay_metadata(existing.market)
        return AssetQuoteState(
            symbol=existing.symbol,
            market=existing.market,
            currency=existing.currency,
            price_source=existing.price_source,
            last_price=existing.last_price,
            price_as_of=existing.price_as_of,
            stale_since=existing.stale_since or now,
            last_error=reason,
            is_delayed=existing_delayed,
            delay_minutes=existing_delay_min,
        )

    return AssetQuoteState(
        symbol=symbol,
        market=market,
        currency=currency,
        price_source=price_source,
        last_price=None,
        price_as_of=None,
        stale_since=now,
        last_error=reason,
        is_delayed=is_delayed,
        delay_minutes=delay_minutes,
    )


def apply_fx_poka_yoke(
    existing: FxRateState | None,
    *,
    base_currency: str,
    quote_currency: str,
    rate_date: date,
    source: str,
    raw_rate: object,
    now: datetime,
    error_reason: str | None = None,
) -> FxRateState:
    """Doviz kuru icin Poka-Yoke zirhi: gecersiz/bozuk kurda mevcut degeri korur ve stale_since tutar."""
    parsed = parse_positive_decimal(raw_rate, scale=6) if error_reason is None else None
    if parsed is not None:
        return FxRateState(
            base_currency=base_currency,
            quote_currency=quote_currency,
            rate_date=rate_date,
            rate=parsed,
            source=source,
            stale_since=None,
            last_error=None,
        )

    reason = (error_reason or "invalid_or_zero_fx_rate")[:240]
    if existing is not None:
        return FxRateState(
            base_currency=existing.base_currency,
            quote_currency=existing.quote_currency,
            rate_date=existing.rate_date,
            rate=existing.rate,
            source=existing.source,
            stale_since=existing.stale_since or now,
            last_error=reason,
        )

    return FxRateState(
        base_currency=base_currency,
        quote_currency=quote_currency,
        rate_date=rate_date,
        rate=None,
        source=source,
        stale_since=now,
        last_error=reason,
    )


def resolve_fx_rate_with_fallback(
    rates_by_date: Mapping[date, Decimal],
    target_date: date,
    *,
    max_lookback_days: int = 10,
) -> tuple[date, Decimal] | None:
    """Hedef tarihte kur yoksa (hafta sonu/tatil) en yakin onceki gecerli is gunu kurunu dondurur."""
    for offset in range(max_lookback_days + 1):
        candidate_date = target_date - timedelta(days=offset)
        candidate_rate = rates_by_date.get(candidate_date)
        parsed = parse_positive_decimal(candidate_rate, scale=6)
        if parsed is not None:
            return candidate_date, parsed
    return None


HttpFetcher = Callable[[str, float, Mapping[str, str] | None], bytes]


def default_http_fetch(
    url: str,
    timeout: float = 10.0,
    headers: Mapping[str, str] | None = None,
) -> bytes:
    """Standart kutuphane ile guvenli ve zaman asimli HTTP GET istegi atar."""
    req_headers = {"User-Agent": "kendi-rotan-cron/1.0 (+https://github.com)"}
    if headers:
        req_headers.update(headers)
    request = urllib.request.Request(url, headers=req_headers, method="GET")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def classify_fetch_error(exc: Exception) -> str:
    """Ag ve ayristirma hatalarini kisa, gizli bilgi icermeyen hata koduna cevirir."""
    if isinstance(exc, (TimeoutError, socket.timeout)):
        return "timeout"
    if isinstance(exc, urllib.error.HTTPError):
        return f"http_{exc.code}"
    if isinstance(exc, urllib.error.URLError):
        if isinstance(exc.reason, (TimeoutError, socket.timeout)):
            return "timeout"
        return "network_error"
    return f"error_{type(exc).__name__}"
