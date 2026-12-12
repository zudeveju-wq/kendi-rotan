-- Kendi Rotan - Neon Postgres Semasi (Strictly NUMERIC, zero FLOAT/REAL/DOUBLE)
-- Idempotent DDL: guvenle tekrar calistirilabilir.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Anonim cihazlar (e-posta/sifre yok, yalnizca tek yonlu kurtarma kodu hash'i)
CREATE TABLE IF NOT EXISTS devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recovery_code_hash TEXT NOT NULL UNIQUE,
    privacy_mode_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Varliklar ve cron fiyat durumu (Poka-Yoke: stale_since ile bayatlik takibi)
CREATE TABLE IF NOT EXISTS assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    symbol TEXT NOT NULL,
    market TEXT NOT NULL CHECK (
        market IN ('BIST', 'US', 'TEFAS', 'BEFAS', 'CRYPTO', 'CASH', 'COMMODITY', 'FX', 'EUROBOND', 'BYF')
    ),
    currency TEXT NOT NULL CHECK (currency IN ('TRY', 'USD', 'EUR', 'GBP', 'JPY', 'CHF')),
    name TEXT NOT NULL DEFAULT '',
    last_price NUMERIC(20, 8) CHECK (last_price IS NULL OR last_price > 0),
    price_source TEXT NOT NULL DEFAULT 'manual'
        CHECK (price_source IN ('yahoo', 'tefas', 'befas', 'binance', 'tcmb', 'manual')),
    is_delayed BOOLEAN NOT NULL DEFAULT FALSE,
    delay_minutes INTEGER NOT NULL DEFAULT 0 CHECK (delay_minutes >= 0),
    price_as_of TIMESTAMPTZ,
    stale_since TIMESTAMPTZ,
    last_error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_assets_symbol_market UNIQUE (symbol, market)
);

CREATE INDEX IF NOT EXISTS idx_assets_market_stale ON assets (market, stale_since);

-- Mevcut kurulumlarda dar currency CHECK'ini genisletir (GBP/JPY/CHF yerli fiyat).
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_currency_check;
ALTER TABLE assets ADD CONSTRAINT assets_currency_check
    CHECK (currency IN ('TRY', 'USD', 'EUR', 'GBP', 'JPY', 'CHF'));

-- 3. Doviz kurlari (TCMB guncel ve tarihsel kur kayitlari)
CREATE TABLE IF NOT EXISTS fx_rates (
    base_currency TEXT NOT NULL CHECK (base_currency IN ('USD', 'EUR')),
    quote_currency TEXT NOT NULL DEFAULT 'TRY' CHECK (quote_currency IN ('TRY')),
    rate_date DATE NOT NULL,
    rate NUMERIC(18, 6) NOT NULL CHECK (rate > 0),
    source TEXT NOT NULL DEFAULT 'tcmb' CHECK (source IN ('tcmb', 'tcmb_historical')),
    stale_since TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (base_currency, quote_currency, rate_date)
);

CREATE INDEX IF NOT EXISTS idx_fx_rates_lookup
    ON fx_rates (base_currency, quote_currency, rate_date DESC);

-- 4. TUFE (enflasyon) donemsel oranlari
CREATE TABLE IF NOT EXISTS cpi_rates (
    period_month DATE PRIMARY KEY,
    monthly_change_pct NUMERIC(10, 4) NOT NULL,
    yearly_change_pct NUMERIC(10, 4) NOT NULL,
    index_value NUMERIC(14, 4) NOT NULL CHECK (index_value > 0),
    source TEXT NOT NULL DEFAULT 'tuik' CHECK (source IN ('tuik', 'manual')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Portfoy islemleri (her islem kendi gunundeki USD/TRY kuruyla saklanir)
CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
    tx_type TEXT NOT NULL CHECK (
        tx_type IN ('BUY', 'SELL', 'DIVIDEND', 'BES_CONTRIBUTION', 'BES_STATE_MATCH')
    ),
    quantity NUMERIC(20, 8) NOT NULL CHECK (quantity >= 0),
    unit_price NUMERIC(20, 8) NOT NULL CHECK (unit_price >= 0),
    fee_amount NUMERIC(20, 8) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
    currency TEXT NOT NULL CHECK (currency IN ('TRY', 'USD', 'EUR')),
    fx_rate_usd_try NUMERIC(18, 6) NOT NULL CHECK (fx_rate_usd_try > 0),
    tx_date DATE NOT NULL,
    import_fingerprint TEXT,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_device_date
    ON transactions (device_id, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_asset
    ON transactions (asset_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_device_import_fingerprint
    ON transactions (device_id, import_fingerprint)
    WHERE import_fingerprint IS NOT NULL;

-- 6. Gelir-gider nakit akislari
CREATE TABLE IF NOT EXISTS cashflows (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    flow_type TEXT NOT NULL CHECK (
        flow_type IN ('INCOME', 'FIXED_EXPENSE', 'VARIABLE_EXPENSE')
    ),
    category TEXT NOT NULL,
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL DEFAULT 'TRY' CHECK (currency IN ('TRY', 'USD', 'EUR')),
    flow_date DATE NOT NULL,
    is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cashflows_device_date
    ON cashflows (device_id, flow_date DESC);

-- 7. FIRE (%4 kurali) hedef ayarlari
CREATE TABLE IF NOT EXISTS fire_settings (
    device_id UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    annual_expense_target NUMERIC(18, 2) NOT NULL CHECK (annual_expense_target > 0),
    withdrawal_rate NUMERIC(6, 4) NOT NULL DEFAULT 0.0400
        CHECK (withdrawal_rate > 0 AND withdrawal_rate <= 1),
    expected_real_return NUMERIC(6, 4) NOT NULL DEFAULT 0.0500,
    monthly_savings_target NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (monthly_savings_target >= 0),
    target_currency TEXT NOT NULL DEFAULT 'TRY' CHECK (target_currency IN ('TRY', 'USD', 'EUR')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. [LEGACY / KULLANIM DISI] Eski Neon Bulut Kasasi tablosu (API/UI kaldirildi; mevcut DB kurulumlari icin DDL korunuyor).
CREATE TABLE IF NOT EXISTS encrypted_vault_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    record_type TEXT NOT NULL CHECK (
        record_type IN ('portfolio', 'transaction', 'cashflow', 'fire_settings', 'full_vault')
    ),
    envelope_version INTEGER NOT NULL DEFAULT 2 CHECK (envelope_version >= 2),
    alg TEXT NOT NULL DEFAULT 'AES-256-GCM' CHECK (alg = 'AES-256-GCM'),
    kdf TEXT NOT NULL DEFAULT 'Argon2id' CHECK (kdf = 'Argon2id'),
    pq_kem TEXT NOT NULL DEFAULT 'ML-KEM-768-ready'
        CHECK (pq_kem IN ('ML-KEM-768-ready', 'ML-KEM-768-hybrid')),
    ciphertext TEXT NOT NULL CHECK (length(ciphertext) > 0),
    auth_tag TEXT NOT NULL CHECK (length(auth_tag) > 0),
    iv TEXT NOT NULL CHECK (length(iv) > 0),
    salt TEXT NOT NULL CHECK (length(salt) > 0),
    key_version INTEGER NOT NULL DEFAULT 1 CHECK (key_version >= 1),
    vault_version INTEGER NOT NULL DEFAULT 1 CHECK (vault_version >= 1),
    kdf_params_json TEXT NOT NULL,
    pq_kem_meta_json TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_vault_device_iv UNIQUE (device_id, iv),
    CONSTRAINT uq_vault_device_type_version UNIQUE (device_id, record_type, vault_version)
);

CREATE INDEX IF NOT EXISTS idx_encrypted_vault_device_type
    ON encrypted_vault_records (device_id, record_type, vault_version DESC, updated_at DESC);

-- 9. Anonim gunluk urun istatistikleri (sifir PII, sifir cihaz ID, sifir finansal tutar; yalnizca toplu sayac)
CREATE TABLE IF NOT EXISTS anonymous_daily_stats (
    stat_date DATE NOT NULL,
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'app_open',
            'trade_added',
            'cashflow_added',
            'vault_sync',
            'notification_opt_in',
            'notification_opt_out',
            'android_widget_refresh'
        )
    ),
    platform TEXT NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android', 'pwa')),
    event_count INTEGER NOT NULL DEFAULT 1 CHECK (event_count >= 1),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (stat_date, event_type, platform)
);

CREATE INDEX IF NOT EXISTS idx_anonymous_daily_stats_date
    ON anonymous_daily_stats (stat_date DESC);

-- 9b. Anonim gunluk teknik hata kodlari (yalnizca sabit opak KR-* kodlari, sifir PII, sifir serbest metin)
CREATE TABLE IF NOT EXISTS anonymous_daily_error_counts (
    stat_date DATE NOT NULL,
    error_code TEXT NOT NULL CHECK (
        error_code IN (
            'KR-NET-01',
            'KR-MKT-01',
            'KR-DRV-01',
            'KR-DRV-02',
            'KR-E2EE-01',
            'KR-BCK-01',
            'KR-IMP-01',
            'KR-PWA-01',
            'KR-UI-01',
            'KR-UNK-01'
        )
    ),
    platform TEXT NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android', 'pwa')),
    error_count INTEGER NOT NULL DEFAULT 1 CHECK (error_count >= 1),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (stat_date, error_code, platform)
);

CREATE INDEX IF NOT EXISTS idx_anonymous_daily_error_counts_date
    ON anonymous_daily_error_counts (stat_date DESC);

-- 10. Resmi aylik TR TUFE ve ABD CPI-U makro enflasyon endeks serileri
CREATE TABLE IF NOT EXISTS macro_cpi_series (
    series_code TEXT NOT NULL CHECK (series_code IN ('TR_CPI', 'US_CPI')),
    period_ym TEXT NOT NULL CHECK (period_ym ~ '^[0-9]{4}-[0-9]{2}$'),
    index_value NUMERIC(18, 6) NOT NULL CHECK (index_value > 0),
    monthly_pct NUMERIC(10, 4),
    source TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (series_code, period_ym)
);

CREATE INDEX IF NOT EXISTS idx_macro_cpi_series_lookup
    ON macro_cpi_series (series_code, period_ym DESC);
