"use client";

import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { findDuplicateManualTrade, type DuplicateTradeMatch } from "@/components/dashboard/recordTrade";
import type { HoldingRecord, PortfolioTradeSubmitInput } from "@/components/dashboard/recordTypes";
import { canonicalLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import { MaskedMetric } from "@/components/privacy/MaskedAmount";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import {
  ASSET_CLASSES, ASSET_CLASS_LABELS, buildOpeningSeedTrade, previewTradeImpact,
  resolveFallbackPortfolioId, sanitizeCustomPortfolios, toDecimal,
  type AssetClass, type AssetSubType, type CurrencyCode, type CustomPortfolio, type TradeSide,
} from "@/core/finance";
import { DuplicateTradeWarningBanner } from "./DuplicateTradeWarningBanner";
import { SymbolAutocomplete, type SymbolSuggestionItem } from "./SymbolAutocomplete";
import { defaultCurrencyForClass, getTodayIso, resolveTradeQuantity } from "./tradeFormHelpers";
import { TradeFxInputField, TradeImpactPreview, useHistoricalFxLookup } from "./TradeImpactPreview";

export interface TradeEntrySingleFormProps {
  holdings: HoldingRecord[];
  usdTryRate: string;
  presetHolding?: HoldingRecord | null;
  initialSide?: TradeSide;
  portfolios?: readonly CustomPortfolio[];
  defaultPortfolioId?: string;
  onClose: () => void;
  onSubmitTrade: (input: PortfolioTradeSubmitInput) => void;
  actionHost?: HTMLElement | null;
}

export function TradeEntrySingleForm({
  holdings,
  usdTryRate,
  presetHolding,
  initialSide = "buy",
  portfolios,
  defaultPortfolioId,
  onClose,
  onSubmitTrade,
  actionHost = null,
}: TradeEntrySingleFormProps) {
  const safePortfolios = useMemo(
    () => (portfolios && portfolios.length > 0 ? sanitizeCustomPortfolios(portfolios) : []),
    [portfolios],
  );
  const initialPortfolioId =
    presetHolding?.portfolioId ??
    (defaultPortfolioId && safePortfolios.some((p) => p.id === defaultPortfolioId)
      ? defaultPortfolioId
      : safePortfolios.length > 0
        ? resolveFallbackPortfolioId(safePortfolios)
        : undefined);
  const [portfolioId, setPortfolioId] = useState<string | undefined>(initialPortfolioId);
  const [side, setSide] = useState<TradeSide>(initialSide);
  const [selectedHoldingId, setSelectedHoldingId] = useState<string>(presetHolding?.id ?? "");
  const [symbol, setSymbol] = useState(presetHolding?.symbol ?? "");
  const [name, setName] = useState(presetHolding?.name ?? "");
  const [assetClass, setAssetClass] = useState<AssetClass>(presetHolding?.assetClass ?? "BIST");
  const [subType, setSubType] = useState<AssetSubType | undefined>(presetHolding?.subType);
  const [currency, setCurrency] = useState<CurrencyCode>(
    presetHolding?.currency ?? defaultCurrencyForClass(presetHolding?.assetClass ?? "BIST"),
  );
  const [tradeDate, setTradeDate] = useState<string>(getTodayIso);
  const [entryMode, setEntryMode] = useState<"quantity" | "amount">("quantity");
  const [quantity, setQuantity] = useState("");
  const [amountTry, setAmountTry] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [feeAmount, setFeeAmount] = useState("0");
  const [liveUnitPrice, setLiveUnitPrice] = useState<string | undefined>(undefined);
  const [livePriceCurrency, setLivePriceCurrency] = useState<CurrencyCode | undefined>(undefined);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [duplicateMatch, setDuplicateMatch] = useState<DuplicateTradeMatch | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();

  const { fxAtTradeDate, setFxAtTradeDate, refreshHistoricalFx, fxStatus, fxLoading } =
    useHistoricalFxLookup(tradeDate, usdTryRate);

  const openHoldings = useMemo(
    () =>
      holdings.filter((item) => {
        try {
          return toDecimal(item.quantity).gt(0);
        } catch {
          return false;
        }
      }),
    [holdings],
  );

  const activeHolding = useMemo(() => {
    if (presetHolding) return presetHolding;
    if (selectedHoldingId) return holdings.find((item) => item.id === selectedHoldingId) ?? null;
    const clean = symbol.trim().toUpperCase();
    if (!clean) return null;
    return (
      holdings.find(
        (item) => item.assetClass === assetClass && item.symbol.trim().toUpperCase() === clean,
      ) ?? null
    );
  }, [presetHolding, selectedHoldingId, holdings, symbol, assetClass]);

  const handleSelectSuggestion = (item: SymbolSuggestionItem) => {
    setSelectedHoldingId("");
    setSymbol(item.symbol);
    setName(item.name);
    setAssetClass(item.assetClass);
    setSubType(item.subType);
    setCurrency(item.currency === "USD" ? "USD" : "TRY");
    if (item.lastPrice) {
      setLiveUnitPrice(item.lastPrice);
      setLivePriceCurrency(item.currency);
      if (!unitPrice.trim()) setUnitPrice(item.lastPrice);
    }
  };

  const handlePickExistingHolding = (holdingId: string) => {
    setSelectedHoldingId(holdingId);
    const found = holdings.find((item) => item.id === holdingId);
    if (found) {
      setSymbol(found.symbol);
      setName(found.name);
      setAssetClass(found.assetClass);
      setSubType(found.subType);
      setCurrency(found.currency);
    }
  };

  const resolvedQuantity = resolveTradeQuantity(entryMode, quantity, amountTry, unitPrice);
  const submittedQuantity =
    entryMode === "amount" ? resolvedQuantity : canonicalLocaleDecimal(resolvedQuantity);

  const preview = useMemo(() => {
    const unitPriceValue = canonicalLocaleDecimal(unitPrice);
    const feeValue = canonicalLocaleDecimal(feeAmount.trim() || "0");
    const fxValue = canonicalLocaleDecimal(fxAtTradeDate);
    if (!submittedQuantity.trim() || !unitPriceValue.trim() || !fxValue.trim()) return null;
    try {
      const baseTrades = activeHolding
        ? Array.isArray(activeHolding.trades) && activeHolding.trades.length > 0
          ? activeHolding.trades
          : toDecimal(activeHolding.quantity).gt(0)
            ? [buildOpeningSeedTrade(activeHolding, usdTryRate)]
            : []
        : [];
      return previewTradeImpact(activeHolding?.id ?? "preview-asset", baseTrades, {
        id: "preview-trade",
        side,
        tradeDate,
        quantity: submittedQuantity,
        unitPrice: unitPriceValue,
        feeAmount: feeValue,
        currency,
        fxAtTradeDate: fxValue,
      });
    } catch {
      return null;
    }
  }, [activeHolding, currency, feeAmount, fxAtTradeDate, side, submittedQuantity, tradeDate, unitPrice, usdTryRate]);

  const commitTrade = () => {
    setError(null);
    setDuplicateMatch(null);
    try {
      runGuarded(() => {
        onSubmitTrade({
          holdingId: presetHolding?.id || selectedHoldingId || undefined,
          symbol, name, assetClass, subType, currency, side, tradeDate,
          quantity: submittedQuantity,
          unitPrice: canonicalLocaleDecimal(unitPrice),
          feeAmount: canonicalLocaleDecimal(feeAmount.trim() || "0"),
          fxAtTradeDate: canonicalLocaleDecimal(fxAtTradeDate),
          liveUnitPrice, livePriceCurrency,
          note: note.trim() || undefined,
          portfolioId: presetHolding?.portfolioId ?? portfolioId,
        });
        if (!isVersionWriteBlocked()) onClose();
      });
    } catch (err) { setError(err instanceof Error ? err.message : "İşlem kaydedilemedi."); }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!duplicateMatch) {
      const found = findDuplicateManualTrade(holdings, {
        symbol, assetClass, subType, side, tradeDate,
        quantity: submittedQuantity, unitPrice: canonicalLocaleDecimal(unitPrice),
      }, safePortfolios);
      if (found) { setDuplicateMatch(found); return; }
    }
    commitTrade();
  };

  const isLockedAsset = Boolean(presetHolding);

  const submitBar = (
    <div className="flex items-center justify-between gap-2 border-t">
      <span className="text-xs text-slate-500">Güncel değer canlı fiyattan otomatik hesaplanır.</span>
      <button type="submit" form="trade-entry-single-form" disabled={isSubmitting} data-testid="trade-entry-submit" className="kr-btn-primary">
        {side === "buy" ? "Alımı Kaydet" : "Satımı Kaydet"}
      </button>
    </div>
  );

  return (
    <>
    <form id="trade-entry-single-form" onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="İşlem yönü">
        {(["buy", "sell"] as const).map((option) => {
          const active = side === option;
          const tone = option === "buy" ? "var(--positive-text)" : "var(--negative-text)";
          const soft = option === "buy" ? "var(--positive-soft)" : "var(--negative-soft)";
          return (
            <button
              key={option}
              type="button"
              data-testid={`trade-side-${option}`}
              onClick={() => setSide(option)}
              className="kr-touch-btn rounded-md border px-3 py-2 text-sm font-semibold"
              style={{
                borderColor: active ? tone : "var(--border-subtle)",
                backgroundColor: active ? soft : "var(--bg-surface-1)",
                color: active ? tone : "var(--text-secondary)",
              }}
            >
              {option === "buy" ? "Alım" : "Satım"}
            </button>
          );
        })}
      </div>

      {!isLockedAsset && side === "sell" && openHoldings.length > 0 ? (
        <label className="block text-xs text-slate-600">
          Portföyden Varlık Seç
          <select
            value={selectedHoldingId}
            onChange={(e) => handlePickExistingHolding(e.target.value)}
            data-testid="trade-sell-holding-select"
            className="input-field mt-1 w-full"
          >
            <option value="">-- Satılacak varlığı seçin --</option>
            {openHoldings.map((item) => (
              <option key={item.id} value={item.id}>
                {item.symbol} — {item.name} (Açık: {item.quantity})
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="block text-xs text-slate-600">
          <span>Sembol</span>
          {isLockedAsset ? (
            <input type="text" readOnly value={symbol} className="input-field kr-input-readonly mt-1 w-full" />
          ) : (
            <SymbolAutocomplete
              value={symbol}
              onChange={(val) => {
                setSelectedHoldingId("");
                setSymbol(val);
              }}
              onSelect={handleSelectSuggestion}
              placeholder="Örn: THYAO.IS, VOO, ALTIN, AFT"
            />
          )}
        </div>

        <label className="block text-xs text-slate-600">
          Varlık Sınıfı
          <select
            value={assetClass}
            disabled={isLockedAsset}
            onChange={(e) => {
              const next = e.target.value as AssetClass;
              setAssetClass(next);
              setSubType(undefined);
              setCurrency(defaultCurrencyForClass(next));
            }}
            className={`input-field mt-1 w-full ${isLockedAsset ? "kr-input-readonly" : ""}`}
          >
            {ASSET_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {ASSET_CLASS_LABELS[cls]}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Açıklama (İsteğe bağlı)
          <input
            type="text"
            placeholder="Örn: Türk Hava Yolları"
            value={name}
            readOnly={isLockedAsset}
            onChange={(e) => setName(e.target.value)}
            className={`input-field mt-1 w-full ${isLockedAsset ? "kr-input-readonly" : ""}`}
          />
        </label>

        <label className="block text-xs text-slate-600">
          İşlem Tarihi
          <input
            type="date"
            value={tradeDate}
            onChange={(e) => setTradeDate(e.target.value)}
            data-testid="trade-entry-date"
            className="input-field kr-tabular mt-1 w-full"
          />
        </label>

        <div className="block text-xs text-slate-600">
          <span className="mb-1 grid grid-cols-2 gap-2" role="group" aria-label="Miktar girişi">
            <button type="button" data-testid="trade-entry-mode-qty" onClick={() => setEntryMode("quantity")} className="kr-touch-btn rounded-md border px-2 text-xs font-semibold" style={{ borderColor: entryMode === "quantity" ? "var(--accent-primary)" : "var(--border-subtle)", color: entryMode === "quantity" ? "var(--accent-primary)" : "var(--text-secondary)" }}>Adet ile</button>
            <button type="button" data-testid="trade-entry-mode-amount" onClick={() => setEntryMode("amount")} className="kr-touch-btn rounded-md border px-2 text-xs font-semibold" style={{ borderColor: entryMode === "amount" ? "var(--accent-primary)" : "var(--border-subtle)", color: entryMode === "amount" ? "var(--accent-primary)" : "var(--text-secondary)" }}>Tutar ({currency === "USD" ? "USD" : "TL"}) ile</button>
          </span>
          {entryMode === "quantity" ? (
            <input type="text" inputMode="decimal" placeholder="Örn: 100" value={quantity} onChange={(e) => setQuantity(e.target.value)} data-testid="trade-entry-qty" className="input-field kr-tabular mt-1 w-full" />
          ) : (
            <input type="text" inputMode="decimal" placeholder="Örn: 1500,00" value={amountTry} onChange={(e) => setAmountTry(e.target.value)} data-testid="trade-entry-amount" className="input-field kr-tabular mt-1 w-full" />
          )}
          {entryMode === "amount" ? (
            <p className="kr-tabular mt-1 text-[11px] text-slate-500" data-testid="trade-entry-derived-qty">
              Adet {resolvedQuantity ? <MaskedMetric value={resolvedQuantity} className="kr-tabular" /> : "—"}
            </p>
          ) : null}
        </div>

        <div className="block text-xs text-slate-600">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="trade-entry-price-input">Birim Fiyat ({currency})</label>
            <span className="inline-flex gap-1" role="group" aria-label="İşlem para birimi">
              <button type="button" data-testid="trade-entry-currency-try" aria-pressed={currency === "TRY"} onClick={() => setCurrency("TRY")} className="kr-touch-btn rounded border px-2 text-[11px] font-semibold" style={{ borderColor: currency === "TRY" ? "var(--accent-primary)" : "var(--border-subtle)", color: currency === "TRY" ? "var(--accent-primary)" : "var(--text-secondary)" }}>TRY</button>
              <button type="button" data-testid="trade-entry-currency-usd" aria-pressed={currency === "USD"} onClick={() => setCurrency("USD")} className="kr-touch-btn rounded border px-2 text-[11px] font-semibold" style={{ borderColor: currency === "USD" ? "var(--accent-primary)" : "var(--border-subtle)", color: currency === "USD" ? "var(--accent-primary)" : "var(--text-secondary)" }}>USD</button>
            </span>
          </div>
          <input id="trade-entry-price-input" type="text" inputMode="decimal" placeholder={currency === "USD" ? "Örn: 520.50" : "Örn: 285.40"} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} data-testid="trade-entry-price" className="input-field kr-tabular mt-1 w-full" />
        </div>

        <label className="block text-xs text-slate-600">
          Komisyon ({currency}, isteğe bağlı)
          <input type="text" inputMode="decimal" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} data-testid="trade-entry-fee" className="input-field kr-tabular mt-1 w-full" />
        </label>

        <TradeFxInputField
          value={fxAtTradeDate}
          onChange={setFxAtTradeDate}
          onRefresh={refreshHistoricalFx}
          status={fxStatus}
          loading={fxLoading}
        />
      </div>

      <label className="block text-xs text-slate-600">
        Not (İsteğe bağlı)
        <input type="text" placeholder="Örn: Kademeli alım #2" value={note} onChange={(e) => setNote(e.target.value)} className="input-field mt-1 w-full" />
      </label>

      {safePortfolios.length > 0 ? (
        <label className="block text-xs text-slate-600">
          Portföy
          <select
            value={portfolioId ?? ""}
            disabled={isLockedAsset}
            onChange={(e) => setPortfolioId(e.target.value)}
            data-testid="trade-entry-portfolio-select"
            className={`input-field mt-1 w-full ${isLockedAsset ? "kr-input-readonly" : ""}`}
          >
            {safePortfolios.map((pf) => (
              <option key={pf.id} value={pf.id}>
                {pf.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {preview ? <TradeImpactPreview side={side} appliedTrade={preview.appliedTrade} replay={preview.replay} /> : null}
      {duplicateMatch ? (
        <DuplicateTradeWarningBanner match={duplicateMatch} onCancel={() => setDuplicateMatch(null)} onConfirm={commitTrade} />
      ) : null}
      {error ? <p className="kr-alert-error">{error}</p> : null}
      {actionHost ? null : submitBar}
    </form>
    {actionHost ? createPortal(submitBar, actionHost) : null}
    </>
  );
}
