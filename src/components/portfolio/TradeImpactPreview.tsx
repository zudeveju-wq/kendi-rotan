"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { fetchHistoricalUsdTryRate } from "@/components/dashboard/historicalFxClient";
import { MaskedAmount, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  toDecimal,
  type PortfolioTradeRecord,
  type PortfolioTradeReplayResult,
  type TradeSide,
} from "@/core/finance";

function trimTrailingFxZeros(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes(".")) {
    return trimmed;
  }
  try {
    return toDecimal(trimmed)
      .toFixed()
      .replace(/(\.\d*?[1-9])0+$/, "$1")
      .replace(/\.0+$/, "");
  } catch {
    return trimmed.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
  }
}

/**
 * Seçilen işlem tarihine göre dahili /api/market-prices/fx-rate ucundan
 * tarihsel USD/TRY kurunu anonim olarak çeker.
 * Kullanıcı kur kutusuna elle özel bir kur yazmadığı sürece tarih değişince otomatik güncellenir;
 * `refreshHistoricalFx` ile elle yeniden zorlanabilir.
 */
export function useHistoricalFxLookup(
  tradeDate: string,
  initialRate: string,
): {
  fxAtTradeDate: string;
  setFxAtTradeDate: (next: string) => void;
  refreshHistoricalFx: () => void;
  fxStatus: string;
  fxLoading: boolean;
} {
  const [fxAtTradeDate, setFxAtTradeDateState] = useState(initialRate);
  const [fxStatus, setFxStatus] = useState("Güncel kur");
  const [fxLoading, setFxLoading] = useState(false);
  const manualOverrideRef = useRef(false);
  const requestSeqRef = useRef(0);

  const pullFx = useCallback((date: string, force: boolean) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return;
    }
    const reqId = ++requestSeqRef.current;
    setFxLoading(true);
    void fetchHistoricalUsdTryRate(date, { bypassCache: force }).then((rate) => {
      if (reqId !== requestSeqRef.current) {
        return;
      }
      setFxLoading(false);
      if (rate) {
        setFxAtTradeDateState(trimTrailingFxZeros(rate));
        setFxStatus(`Tarihsel kur (${date})`);
      } else {
        setFxStatus("Güncel kur (elle düzenlenebilir)");
      }
    });
  }, []);

  const setFxAtTradeDate = useCallback((next: string) => {
    manualOverrideRef.current = true;
    requestSeqRef.current += 1;
    setFxLoading(false);
    setFxAtTradeDateState(next);
    setFxStatus("Elle girildi");
  }, []);

  const refreshHistoricalFx = useCallback(() => {
    manualOverrideRef.current = false;
    pullFx(tradeDate, true);
  }, [pullFx, tradeDate]);

  useEffect(() => {
    if (manualOverrideRef.current) {
      return;
    }
    pullFx(tradeDate, false);
    return () => {
      requestSeqRef.current += 1;
    };
  }, [pullFx, tradeDate]);

  return { fxAtTradeDate, setFxAtTradeDate, refreshHistoricalFx, fxStatus, fxLoading };
}

export function TradeFxInputField({
  value,
  onChange,
  onRefresh,
  status,
  loading,
}: {
  value: string;
  onChange: (next: string) => void;
  onRefresh: () => void;
  status: string;
  loading: boolean;
}) {
  return (
    <div className="block text-xs text-slate-600">
      <span className="flex items-center justify-between gap-1">
        <label htmlFor="trade-entry-fx-input">İşlem Tarihi USD/TRY</label>
        <span className="text-[11px] text-slate-500" data-testid="trade-fx-status">
          {loading ? "Kur aranıyor..." : status}
        </span>
      </span>
      <div className="mt-1 flex items-center gap-1.5">
        <input
          id="trade-entry-fx-input"
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          data-testid="trade-entry-fx"
          className="input-field kr-tabular min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          data-testid="trade-entry-fx-refresh"
          className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-2 text-[11px] font-semibold text-slate-800 disabled:opacity-60"
        >
          Tarihten Getir
        </button>
      </div>
    </div>
  );
}

export function TradeImpactPreview({
  side,
  appliedTrade,
  replay,
}: {
  side: TradeSide;
  appliedTrade: PortfolioTradeRecord;
  replay: PortfolioTradeReplayResult;
}) {
  const { isPrivacyMode } = usePrivacy();
  return (
    <div
      data-testid="trade-impact-preview"
      className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs space-y-1"
    >
      <p className="font-semibold text-slate-800">
        {side === "buy"
          ? "Mühürlenecek Maliyet & WAC Önizlemesi"
          : "Satım & Gerçekleşen K/Z Önizlemesi"}
      </p>
      {side === "buy" ? (
        <div className="kr-tabular flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
          <span>
            İşlem Maliyeti: <MaskedAmount amount={appliedTrade.costTry} currency="TRY" />
          </span>
          <span>
            Tarihsel USD: <MaskedAmount amount={appliedTrade.costUsdHistorical} currency="USD" />
          </span>
          <span>
            Yeni Ort. Maliyet (WAC): <MaskedUnitPrice amount={replay.averageCostTry} currency="TRY" />
          </span>
        </div>
      ) : (
        <div className="kr-tabular flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
          <span>
            Satış Hasılatı: <MaskedAmount amount={appliedTrade.proceedsTry ?? "0"} currency="TRY" />
          </span>
          <span>
            Gerçekleşen K/Z:{" "}
            <MaskedAmount amount={appliedTrade.realizedPnlTry ?? "0"} currency="TRY" />
          </span>
          <span>
            Kalan Adet: <strong>{isPrivacyMode ? PRIVACY_MASK : replay.openQuantity}</strong>
          </span>
        </div>
      )}
    </div>
  );
}
