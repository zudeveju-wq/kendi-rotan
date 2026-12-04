# Neon Postgres Şeması ve Cron Veri Kontratı

Bu belge `kendi-rotan` için **$0/ay** hedefli Neon Postgres veri modelini ve 15 dakikalık GitHub Actions cron veri akışı sözleşmesini tanımlar.

## Mimari İlkeler

- **Kesinlik:** Tüm fiyat, adet, kur, enflasyon ve nakit tutarları `NUMERIC` tipindedir (`FLOAT`, `REAL`, `DOUBLE PRECISION` yasaktır).
- **Poka-Yoke Zırhı:** Dış kaynak `0`, negatif, `NaN`, boş payload, HTTP hatası veya timeout döndürürse mevcut geçerli değer **asla ezilmez**; yalnızca ilk bozulma anında `stale_since` damgalanır. Geçerli veri yeniden geldiğinde `stale_since = NULL` yapılır.
- **Tarihsel Kur Fallback:** İstenen işlem tarihinde TCMB kuru yoksa (hafta sonu / resmi tatil), o tarihten önceki en yakın geçerli iş günü kuru seçilir.
- **İstemci İzolasyonu:** Tarayıcı harici finans API'lerine doğrudan istek atmaz; yalnızca Neon DB'den beslenen dahili `/api/*` uçlarını okur.

## Veri Modeli ve Cron Kontratı (YAML)

```yaml
version: 1
database:
  provider: neon-postgres
  numeric_policy: strictly_numeric_no_float
  tables:
    devices:
      pk: id (uuid)
      columns:
        - id: uuid
        - recovery_code_hash: text (unique, not null, tek yonlu hash)
        - privacy_mode_default: boolean (default false)
        - created_at: timestamptz
        - last_seen_at: timestamptz
    assets:
      pk: id (uuid)
      unique: [symbol, market]
      columns:
        - id: uuid
        - symbol: text (THYAO.IS, AAPL, TTE, BTCUSDT vb.)
        - market: text (BIST | US | TEFAS | BEFAS | CRYPTO | CASH)
        - currency: text (TRY | USD | EUR)
        - name: text
        - last_price: numeric(20, 8) (check > 0)
        - price_source: text (yahoo | tefas | befas | binance | manual)
        - price_as_of: timestamptz
        - stale_since: timestamptz (null ise taze, dolu ise veri bayat)
        - last_error: text (nullable, gizli bilgi icermez)
        - updated_at: timestamptz
    fx_rates:
      pk: [base_currency, quote_currency, rate_date]
      columns:
        - base_currency: text (USD | EUR)
        - quote_currency: text (TRY)
        - rate_date: date
        - rate: numeric(18, 6) (check > 0)
        - source: text (tcmb | tcmb_historical)
        - stale_since: timestamptz
        - updated_at: timestamptz
    cpi_rates:
      pk: period_month (date, ayin ilk gunu YYYY-MM-01)
      columns:
        - period_month: date
        - monthly_change_pct: numeric(10, 4)
        - yearly_change_pct: numeric(10, 4)
        - index_value: numeric(14, 4) (check > 0)
        - source: text (tuik | manual)
        - updated_at: timestamptz
    transactions:
      pk: id (uuid)
      fk:
        - device_id -> devices(id) on delete cascade
        - asset_id -> assets(id) on delete restrict
      columns:
        - id: uuid
        - device_id: uuid
        - asset_id: uuid
        - tx_type: text (BUY | SELL | DIVIDEND | BES_CONTRIBUTION | BES_STATE_MATCH)
        - quantity: numeric(20, 8) (check >= 0)
        - unit_price: numeric(20, 8) (check >= 0)
        - fee_amount: numeric(20, 8) (default 0, check >= 0)
        - currency: text (TRY | USD | EUR)
        - fx_rate_usd_try: numeric(18, 6) (check > 0, islem gunu tarihsel kur)
        - tx_date: date
        - notes: text
        - created_at: timestamptz
    cashflows:
      pk: id (uuid)
      fk:
        - device_id -> devices(id) on delete cascade
      columns:
        - id: uuid
        - device_id: uuid
        - flow_type: text (INCOME | FIXED_EXPENSE | VARIABLE_EXPENSE)
        - category: text
        - amount: numeric(18, 2) (check > 0)
        - currency: text (TRY | USD | EUR)
        - flow_date: date
        - is_recurring: boolean (default false)
        - created_at: timestamptz
    fire_settings:
      pk: device_id (uuid)
      fk:
        - device_id -> devices(id) on delete cascade
      columns:
        - device_id: uuid
        - annual_expense_target: numeric(18, 2) (check > 0)
        - withdrawal_rate: numeric(6, 4) (default 0.0400, check > 0 and <= 1)
        - expected_real_return: numeric(6, 4) (default 0.0500)
        - monthly_savings_target: numeric(18, 2) (default 0, check >= 0)
        - target_currency: text (default TRY)
        - updated_at: timestamptz

cron_pipeline:
  schedule: "*/15 * * * *"
  timeout_minutes: 5
  concurrency_group: kendi-rotan-cron-15m
  sources:
    bist_us_yahoo:
      module: cron/bist_us_yahoo.py
      markets: [BIST, US]
      timeout_seconds: 10
    tefas_befas:
      module: cron/tefas_befas.py
      markets: [TEFAS, BEFAS]
      timeout_seconds: 12
    kripto_tcmb:
      module: cron/kripto_tcmb.py
      markets: [CRYPTO, FX]
      timeout_seconds: 10
  poka_yoke:
    reject_conditions: [null, empty, non_numeric, NaN, Infinity, "<= 0", http_error, timeout]
    on_valid_quote:
      action: update_price_and_clear_stale_since
      stale_since: null
    on_invalid_quote:
      action: preserve_existing_valid_price
      stale_since: coalesce(existing_stale_since, now_utc)
    fx_missing_date_fallback: latest_prior_valid_business_day
```
