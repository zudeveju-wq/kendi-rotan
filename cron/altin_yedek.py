"""Fiziki altin katsayilari, PAXG/OKX altin yedek hatti ve cron saglik ozeti."""

from __future__ import annotations

import json
import os
import urllib.parse
from decimal import Decimal
from typing import Any, Mapping, Sequence

from cron.kripto_tcmb import BINANCE_TICKER_URLS
from cron.poka_yoke import (
    AssetQuoteState,
    FxRateState,
    HttpFetcher,
    classify_fetch_error,
    default_http_fetch,
    parse_positive_decimal,
)

TROY_OUNCE_GRAMS = Decimal("31.1034768")

PHYSICAL_GOLD_MULTIPLIERS: Mapping[str, Decimal] = {
    "GRAM-ALTIN": Decimal("1"),
    "CEYREK-ALTIN": Decimal("1.6065"),
    "YARIM-ALTIN": Decimal("3.213"),
    "TAM-ALTIN": Decimal("6.426"),
    "CUMHURIYET-ALTIN": Decimal("6.615"),
    "ALTIN-22-AYAR": Decimal("0.916"),
}

QUARTER_GOLD_PURE_GRAMS = PHYSICAL_GOLD_MULTIPLIERS["CEYREK-ALTIN"]
DERIVED_COMMODITY_SYMBOLS = frozenset((*PHYSICAL_GOLD_MULTIPLIERS.keys(), "GRAM-GUMUS"))

OKX_TICKER_URL = "https://www.okx.com/api/v5/market/ticker?instId={inst_id}"


def _to_okx_inst_id(pair: str) -> str | None:
    clean = pair.strip().upper()
    if clean.endswith("USDT") and len(clean) > 4:
        return f"{clean[:-4]}-USDT"
    if clean.endswith("TRY") and len(clean) > 3:
        return f"{clean[:-3]}-TRY"
    return None


def fetch_crypto_spot_price(
    pair: str,
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
) -> tuple[Decimal | None, str | None]:
    """Binance (birincil/yedek) ve OKX uzerinden pozitif spot Decimal fiyat ceker."""
    clean_pair = pair.strip().upper()
    last_error = "invalid_or_zero_price"

    for template in BINANCE_TICKER_URLS:
        url = template.format(symbol=urllib.parse.quote(clean_pair, safe=""))
        try:
            payload = fetcher(url, timeout, None)
            data = json.loads(payload.decode("utf-8"))
            raw_price = data.get("price") if isinstance(data, dict) else None
            parsed = parse_positive_decimal(raw_price, scale=8)
            if parsed is not None:
                return parsed, None
            last_error = "invalid_or_zero_price"
        except Exception as exc:
            last_error = classify_fetch_error(exc)

    inst_id = _to_okx_inst_id(clean_pair)
    if inst_id:
        try:
            payload = fetcher(OKX_TICKER_URL.format(inst_id=urllib.parse.quote(inst_id, safe="-")), timeout, None)
            data = json.loads(payload.decode("utf-8"))
            rows = data.get("data") if isinstance(data, dict) else None
            first = rows[0] if isinstance(rows, list) and rows and isinstance(rows[0], dict) else None
            parsed = parse_positive_decimal(first.get("last") if first else None, scale=8)
            if parsed is not None:
                return parsed, None
            last_error = "okx_invalid_price"
        except Exception as exc:
            last_error = f"{last_error}|okx_{classify_fetch_error(exc)}"

    return None, last_error


def fetch_paxg_gram_gold_try(
    *,
    timeout: float = 10.0,
    fetcher: HttpFetcher = default_http_fetch,
) -> tuple[Decimal | None, str | None]:
    """PAXGUSDT * USDTTRY / 31.1034768 ile 1 gram has altin (TRY) yedek fiyatini uretir."""
    paxg_usdt, paxg_err = fetch_crypto_spot_price("PAXGUSDT", timeout=timeout, fetcher=fetcher)
    if paxg_usdt is None:
        return None, f"paxg_{paxg_err or 'unavailable'}"
    usdt_try, usdt_err = fetch_crypto_spot_price("USDTTRY", timeout=timeout, fetcher=fetcher)
    if usdt_try is None:
        return None, f"usdttry_{usdt_err or 'unavailable'}"
    gram_try = paxg_usdt * usdt_try / TROY_OUNCE_GRAMS
    if not gram_try.is_finite() or gram_try <= 0:
        return None, "paxg_invalid_derived_price"
    return gram_try, None


def _bucket_for_market(market: str) -> str:
    upper = market.strip().upper()
    if upper in {"TEFAS", "BEFAS"}:
        return "tefas"
    if upper == "CRYPTO":
        return "crypto"
    if upper == "FX":
        return "fx"
    return "yahoo"


def build_cron_health_summary(
    asset_results: Sequence[AssetQuoteState],
    fx_results: Sequence[FxRateState],
) -> dict[str, Any]:
    """Kaynak bazli taze/hatali adetleri ve kritik saglik alarmlarini derler."""
    sources: dict[str, dict[str, int]] = {
        "yahoo": {"total": 0, "fresh": 0, "stale": 0},
        "tefas": {"total": 0, "fresh": 0, "stale": 0},
        "crypto": {"total": 0, "fresh": 0, "stale": 0},
        "fx": {"total": 0, "fresh": 0, "stale": 0},
    }

    for quote in asset_results:
        bucket = _bucket_for_market(quote.market)
        sources[bucket]["total"] += 1
        if quote.stale_since is None and isinstance(quote.last_price, Decimal):
            sources[bucket]["fresh"] += 1
        else:
            sources[bucket]["stale"] += 1

    fx_total = len(fx_results)
    fx_fresh = sum(1 for r in fx_results if r.stale_since is None and isinstance(r.rate, Decimal))
    fx_stale = sum(1 for r in fx_results if r.stale_since is not None)
    assets_total = len(asset_results)
    assets_fresh = sum(1 for q in asset_results if q.stale_since is None and isinstance(q.last_price, Decimal))
    assets_stale = sum(1 for q in asset_results if q.stale_since is not None)

    alerts = evaluate_cron_health(assets_total=assets_total, assets_fresh=assets_fresh, sources=sources)
    return {
        "assets_total": assets_total,
        "assets_fresh": assets_fresh,
        "assets_stale": assets_stale,
        "fx_total": fx_total,
        "fx_fresh": fx_fresh,
        "fx_stale": fx_stale,
        "sources": sources,
        "alerts": alerts,
    }


def evaluate_cron_health(
    *,
    assets_total: int,
    assets_fresh: int,
    sources: Mapping[str, Mapping[str, int]],
) -> list[str]:
    """Kritik hata esigi asildiginda acik teshis mesajlari dondurur."""
    alerts: list[str] = []
    if assets_total > 0 and assets_fresh == 0:
        alerts.append("KRITIK: Hicbir varlik icin taze fiyat alinamadi (assets_fresh == 0).")
    yahoo = sources.get("yahoo") or {}
    if yahoo.get("total", 0) > 0 and yahoo.get("fresh", 0) == 0:
        alerts.append("KRITIK: Yahoo Finance kaynagi tamamen basarisiz (yahoo_fresh == 0).")
    tefas = sources.get("tefas") or {}
    if tefas.get("total", 0) > 0 and tefas.get("fresh", 0) == 0:
        alerts.append("KRITIK: TEFAS/BEFAS kaynagi tamamen basarisiz (tefas_fresh == 0).")
    return alerts


def format_cron_step_summary(summary: Mapping[str, Any]) -> str:
    """GITHUB_STEP_SUMMARY icin okunakli Markdown ozet tablosu olusturur."""
    sources = summary.get("sources") or {}
    alerts = summary.get("alerts") or []
    lines = [
        "### Kendi Rotan Cron Saglik Ozeti",
        "",
        "| Kaynak | Toplam | Taze | Hatali / Bayat |",
        "| --- | ---: | ---: | ---: |",
    ]
    for label, key in (("Yahoo (BIST/US/BYF/Emtia)", "yahoo"), ("TEFAS / BEFAS", "tefas"), ("Kripto", "crypto"), ("FX (TCMB)", "fx")):
        row = sources.get(key) or {}
        lines.append(f"| {label} | {row.get('total', 0)} | {row.get('fresh', 0)} | {row.get('stale', 0)} |")
    lines.append(
        f"| **Toplam Varlik** | **{summary.get('assets_total', 0)}** | **{summary.get('assets_fresh', 0)}** | **{summary.get('assets_stale', 0)}** |"
    )
    lines.append("")
    if alerts:
        lines.append("**Alarmlar:**")
        for alert in alerts:
            lines.append(f"- {alert}")
    else:
        lines.append("Durum: Saglikli (kritik esik ihlali yok).")
    return "\n".join(lines) + "\n"


def write_github_step_summary(summary: Mapping[str, Any], summary_path: str | None = None) -> str:
    """Markdown ozetini uretir ve GITHUB_STEP_SUMMARY dosyasi tanimliysa yazar."""
    markdown = format_cron_step_summary(summary)
    target = summary_path if summary_path is not None else os.environ.get("GITHUB_STEP_SUMMARY", "").strip()
    if target:
        with open(target, "a", encoding="utf-8") as fh:
            fh.write(markdown)
    return markdown
