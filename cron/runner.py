"""Kendi Rotan 15 dakikalik cron pipeline orkestratoru."""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Mapping, Sequence

from cron.altin_yedek import (
    DERIVED_COMMODITY_SYMBOLS,
    PHYSICAL_GOLD_MULTIPLIERS,
    QUARTER_GOLD_PURE_GRAMS,
    TROY_OUNCE_GRAMS,
    build_cron_health_summary,
    fetch_paxg_gram_gold_try,
    write_github_step_summary,
)
from cron.bist_us_yahoo import collect_bist_us_quotes, fetch_yahoo_quote
from cron.kripto_tcmb import collect_crypto_quotes, fetch_tcmb_today_rates
from cron.poka_yoke import (
    AssetQuoteState,
    FxRateState,
    HttpFetcher,
    apply_asset_poka_yoke,
    default_http_fetch,
    parse_positive_decimal,
    utc_now,
)
from cron.tefas_befas import collect_tefas_befas_quotes

DEFAULT_TARGETS: tuple[tuple[str, str, str], ...] = (
    # BIST & BIST BYF (TRY)
    ("GLDTR.IS", "BYF", "TRY"),
    ("GMSTR.IS", "BYF", "TRY"),
    ("ZPX30.IS", "BYF", "TRY"),
    ("THYAO.IS", "BIST", "TRY"),
    ("ASELS.IS", "BIST", "TRY"),
    ("GARAN.IS", "BIST", "TRY"),
    ("AKBNK.IS", "BIST", "TRY"),
    ("KCHOL.IS", "BIST", "TRY"),
    ("TUPRS.IS", "BIST", "TRY"),
    ("BIMAS.IS", "BIST", "TRY"),
    ("EREGL.IS", "BIST", "TRY"),
    ("SISE.IS", "BIST", "TRY"),
    ("SAHOL.IS", "BIST", "TRY"),
    ("TCELL.IS", "BIST", "TRY"),
    ("FROTO.IS", "BIST", "TRY"),
    ("MOGAN.IS", "BIST", "TRY"),
    # US & Populer ABD ETF'leri
    ("VOO", "US", "USD"),
    ("QQQ", "US", "USD"),
    ("SCHD", "US", "USD"),
    ("SPY", "US", "USD"),
    ("TLT", "US", "USD"),
    ("GLD", "US", "USD"),
    ("SGOV", "US", "USD"),
    ("AAPL", "US", "USD"),
    ("MSFT", "US", "USD"),
    ("NVDA", "US", "USD"),
    ("VWCE.DE", "US", "EUR"),
    ("^GSPC", "US", "USD"),
    ("^IXIC", "US", "USD"),
    ("CSPX.L", "US", "GBP"),
    ("7203.T", "US", "JPY"),
    ("GC=F", "COMMODITY", "USD"),
    # TEFAS (TRY)
    ("TTE", "TEFAS", "TRY"),
    ("AFT", "TEFAS", "TRY"),
    ("YAY", "TEFAS", "TRY"),
    ("MAC", "TEFAS", "TRY"),
    # CRYPTO (USD)
    ("BTCUSDT", "CRYPTO", "USD"),
    ("ETHUSDT", "CRYPTO", "USD"),
    ("SOLUSDT", "CRYPTO", "USD"),
    # EMTIA — 6 Fiziki Altin + Gram Gumus (TRY)
    ("GRAM-ALTIN", "COMMODITY", "TRY"),
    ("CEYREK-ALTIN", "COMMODITY", "TRY"),
    ("YARIM-ALTIN", "COMMODITY", "TRY"),
    ("TAM-ALTIN", "COMMODITY", "TRY"),
    ("CUMHURIYET-ALTIN", "COMMODITY", "TRY"),
    ("ALTIN-22-AYAR", "COMMODITY", "TRY"),
    ("GRAM-GUMUS", "COMMODITY", "TRY"),
    # DOVIZ (TRY)
    ("USD", "FX", "TRY"),
    ("EUR", "FX", "TRY"),
)


class NeonHttpClient:
    """Sifir ek bagimlilikla Neon Postgres HTTP SQL istemcisi (DATABASE_URL loglanmaz)."""

    def __init__(self, connection_string: str, timeout: float = 10.0) -> None:
        parsed = urllib.parse.urlparse(connection_string.strip())
        if not parsed.hostname:
            raise ValueError("Gecersiz DATABASE_URL bicimi.")
        self._connection_string = connection_string.strip()
        self._endpoint = f"https://{parsed.hostname}/sql"
        self._timeout = timeout

    def query(self, sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
        body = json.dumps({"query": sql, "params": list(params)}).encode("utf-8")
        request = urllib.request.Request(
            self._endpoint,
            data=body,
            headers={
                "Content-Type": "application/json",
                "Neon-Connection-String": self._connection_string,
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                raw_err = exc.read().decode("utf-8", errors="replace").strip()
                parsed_err = json.loads(raw_err) if raw_err.startswith("{") else {}
                detail = str(parsed_err.get("message") or raw_err)[:240]
            except Exception:
                detail = exc.reason if isinstance(exc.reason, str) else "http_error"
            print(f"[NeonHttpClient] HTTP {exc.code}: {detail}", file=sys.stderr)
            raise
        rows = payload.get("rows")
        return rows if isinstance(rows, list) else []


def _parse_iso_dt(raw: object) -> datetime | None:
    if not raw or not isinstance(raw, str):
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None


def load_existing_assets(client: NeonHttpClient) -> dict[tuple[str, str], AssetQuoteState]:
    rows = client.query(
        """SELECT symbol, market, currency, price_source, last_price, price_as_of, stale_since, last_error
           FROM assets
           WHERE market IN ('BIST', 'US', 'TEFAS', 'BEFAS', 'CRYPTO', 'COMMODITY', 'FX', 'EUROBOND', 'BYF')"""
    )
    existing: dict[tuple[str, str], AssetQuoteState] = {}
    for row in rows:
        symbol = str(row["symbol"])
        market = str(row["market"])
        existing[(symbol, market)] = AssetQuoteState(
            symbol=symbol,
            market=market,
            currency=str(row["currency"]),
            price_source=str(row["price_source"]),
            last_price=parse_positive_decimal(row.get("last_price"), scale=8),
            price_as_of=_parse_iso_dt(row.get("price_as_of")),
            stale_since=_parse_iso_dt(row.get("stale_since")),
            last_error=row.get("last_error"),
        )
    return existing


def load_latest_fx_map(client: NeonHttpClient) -> dict[str, FxRateState]:
    rows = client.query(
        """SELECT DISTINCT ON (base_currency)
                  base_currency, quote_currency, rate_date, rate, source, stale_since
           FROM fx_rates
           WHERE quote_currency = 'TRY'
           ORDER BY base_currency, rate_date DESC"""
    )
    existing: dict[str, FxRateState] = {}
    for row in rows:
        base = str(row["base_currency"])
        existing[base] = FxRateState(
            base_currency=base,
            quote_currency=str(row["quote_currency"]),
            rate_date=date.fromisoformat(str(row["rate_date"])[:10]),
            rate=parse_positive_decimal(row.get("rate"), scale=6),
            source=str(row["source"]),
            stale_since=_parse_iso_dt(row.get("stale_since")),
        )
    return existing


def persist_asset_quote(client: NeonHttpClient, state: AssetQuoteState, now: datetime) -> None:
    if state.last_price is not None and state.stale_since is None:
        client.query(
            """INSERT INTO assets (symbol, market, currency, last_price, price_source, price_as_of, stale_since, last_error, updated_at)
               VALUES ($1, $2, $3, $4::numeric, $5, $6::timestamptz, NULL, NULL, NOW())
               ON CONFLICT (symbol, market) DO UPDATE SET
                 last_price = EXCLUDED.last_price,
                 price_source = EXCLUDED.price_source,
                 price_as_of = EXCLUDED.price_as_of,
                 stale_since = NULL,
                 last_error = NULL,
                 updated_at = NOW()""",
            [
                state.symbol,
                state.market,
                state.currency,
                str(state.last_price),
                state.price_source,
                (state.price_as_of or now).isoformat(),
            ],
        )
        return

    client.query(
        """UPDATE assets
           SET stale_since = COALESCE(stale_since, $3::timestamptz),
               last_error = $4,
               updated_at = NOW()
           WHERE symbol = $1 AND market = $2""",
        [
            state.symbol,
            state.market,
            (state.stale_since or now).isoformat(),
            state.last_error or "invalid_or_zero_price",
        ],
    )


def persist_fx_rate(client: NeonHttpClient, state: FxRateState, now: datetime) -> None:
    if state.rate is not None and state.stale_since is None:
        client.query(
            """INSERT INTO fx_rates (base_currency, quote_currency, rate_date, rate, source, stale_since, updated_at)
               VALUES ($1, $2, $3::date, $4::numeric, $5, NULL, NOW())
               ON CONFLICT (base_currency, quote_currency, rate_date) DO UPDATE SET
                 rate = EXCLUDED.rate,
                 source = EXCLUDED.source,
                 stale_since = NULL,
                 updated_at = NOW()""",
            [state.base_currency, state.quote_currency, state.rate_date.isoformat(), str(state.rate), state.source],
        )
        return

    client.query(
        """UPDATE fx_rates
           SET stale_since = COALESCE(stale_since, $4::timestamptz),
               updated_at = NOW()
           WHERE base_currency = $1 AND quote_currency = $2 AND rate_date = $3::date""",
        [
            state.base_currency,
            state.quote_currency,
            state.rate_date.isoformat(),
            (state.stale_since or now).isoformat(),
        ],
    )


def build_union_targets(
    existing_assets: Mapping[tuple[str, str], AssetQuoteState],
) -> list[tuple[str, str, str]]:
    """DEFAULT_TARGETS ile Neon assets tablosundaki mevcut tum sembollerin birlesimini uretir."""
    merged: dict[tuple[str, str], tuple[str, str, str]] = {
        (symbol, market): (symbol, market, currency)
        for symbol, market, currency in DEFAULT_TARGETS
    }
    for (symbol, market), state in existing_assets.items():
        merged[(symbol, market)] = (state.symbol, state.market, state.currency)
    return list(merged.values())


def collect_derived_commodity_and_fx_quotes(
    existing_assets: Mapping[tuple[str, str], AssetQuoteState],
    fx_results: Sequence[FxRateState],
    *,
    fetcher: HttpFetcher = default_http_fetch,
    now: datetime | None = None,
) -> list[AssetQuoteState]:
    """Yahoo ons + TCMB USD/TRY (veya PAXGUSDT*USDTTRY yedegi) ile 6 fiziki altin, gumus ve FX uretir."""
    timestamp = now or utc_now()
    fx_by_code = {fx.base_currency: fx for fx in fx_results}
    usd_fx = fx_by_code.get("USD")
    usd_try = usd_fx.rate if (usd_fx and usd_fx.stale_since is None) else None

    results: list[AssetQuoteState] = []

    gc_quote = fetch_yahoo_quote("GC=F", "COMMODITY", "USD", fetcher=fetcher, now=timestamp)
    gram_altin_price: Decimal | None = None
    gold_source = "yahoo"
    gold_error: str | None = None

    if gc_quote.stale_since is None and gc_quote.last_price is not None and usd_try is not None:
        gram_altin_price = gc_quote.last_price * usd_try / TROY_OUNCE_GRAMS
    else:
        primary_err = gc_quote.last_error or "missing_usd_try"
        paxg_gram, paxg_err = fetch_paxg_gram_gold_try(fetcher=fetcher)
        if paxg_gram is not None:
            gram_altin_price = paxg_gram
            gold_source = "binance"
        else:
            gold_error = f"{primary_err}|{paxg_err or 'paxg_unavailable'}"

    for gold_symbol, multiplier in PHYSICAL_GOLD_MULTIPLIERS.items():
        derived_price = (gram_altin_price * multiplier) if gram_altin_price is not None else None
        results.append(
            apply_asset_poka_yoke(
                existing_assets.get((gold_symbol, "COMMODITY")),
                symbol=gold_symbol,
                market="COMMODITY",
                currency="TRY",
                price_source=gold_source,
                raw_price=derived_price,
                now=timestamp,
                error_reason=None if derived_price is not None else gold_error,
            )
        )

    si_quote = fetch_yahoo_quote("SI=F", "COMMODITY", "USD", fetcher=fetcher, now=timestamp)
    gram_gumus_price: Decimal | None = None
    if si_quote.stale_since is None and si_quote.last_price is not None and usd_try is not None:
        gram_gumus_price = si_quote.last_price * usd_try / TROY_OUNCE_GRAMS

    results.append(
        apply_asset_poka_yoke(
            existing_assets.get(("GRAM-GUMUS", "COMMODITY")),
            symbol="GRAM-GUMUS",
            market="COMMODITY",
            currency="TRY",
            price_source="yahoo",
            raw_price=gram_gumus_price,
            now=timestamp,
            error_reason=None if gram_gumus_price is not None else (si_quote.last_error or "missing_usd_try"),
        )
    )

    for code in ("USD", "EUR"):
        fx_state = fx_by_code.get(code)
        fresh_rate = fx_state.rate if (fx_state and fx_state.stale_since is None) else None
        results.append(
            apply_asset_poka_yoke(
                existing_assets.get((code, "FX")),
                symbol=code,
                market="FX",
                currency="TRY",
                price_source="tcmb",
                raw_price=fresh_rate,
                now=timestamp,
                error_reason=None if fresh_rate is not None else "tcmb_fx_unavailable",
            )
        )

    return results


def run_pipeline(*, dry_run: bool = False) -> dict[str, Any]:
    """Tum toplayicilari calistirir ve sonuclari (dry_run degilse) Neon DB'ye yazar."""
    now = utc_now()
    db_url = os.environ.get("DATABASE_URL", "").strip()
    client = None if (dry_run or not db_url) else NeonHttpClient(db_url)

    existing_assets = load_existing_assets(client) if client else {}
    existing_fx = load_latest_fx_map(client) if client else {}

    targets = build_union_targets(existing_assets)
    yahoo_targets = [t for t in targets if not (t[1] == "COMMODITY" and t[0] in DERIVED_COMMODITY_SYMBOLS)]

    fx_results = fetch_tcmb_today_rates(("USD", "EUR"), existing_fx, now=now)

    asset_results: list[AssetQuoteState] = []
    asset_results.extend(collect_bist_us_quotes(yahoo_targets, existing_assets, now=now))
    asset_results.extend(collect_tefas_befas_quotes(targets, existing_assets, now=now))
    asset_results.extend(collect_crypto_quotes(targets, existing_assets, now=now))
    asset_results.extend(collect_derived_commodity_and_fx_quotes(existing_assets, fx_results, now=now))

    if client is not None:
        for quote in asset_results:
            persist_asset_quote(client, quote, now)
        for fx in fx_results:
            persist_fx_rate(client, fx, now)

    summary = build_cron_health_summary(asset_results, fx_results)
    write_github_step_summary(summary)
    return summary


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Kendi Rotan 15 dakikalik cron toplayicisi")
    parser.add_argument("--dry-run", action="store_true", help="Neon DB'ye yazmadan yalnizca ozet uret")
    args = parser.parse_args(argv)
    summary = run_pipeline(dry_run=args.dry_run)
    print(json.dumps(summary, ensure_ascii=True))
    alerts = summary.get("alerts") or []
    if alerts:
        for alert in alerts:
            print(f"::error::{alert}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
