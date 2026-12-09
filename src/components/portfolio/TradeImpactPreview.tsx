"use client";

import React, { useEffect, useState } from "react";
import { MaskedAmount, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  type PortfolioTradeRecord,
  type PortfolioTradeReplayResult,
  type TradeSide,
} from "@/core/finance";

interface FxLookupResponse {
  found?: boolean;
  rateDate?: string | null;
  effectiveDate?: string | null;
  usdTry?: string | null;
  rate?: string | null;
  isFallback?: boolean;
  source?: "db" | "tcmb_historical" | "latest_fallback" | null;
}

function fxSourceLabel(source: FxLookupResponse["source"], rateDate?: string | null): string {
  if (source === "tcmb_historical") {
    return `TCMB arşiv (${rateDate ?? "tarihsel"})`;
  }
  if (source === "db") {
    return `Önbellek (${rateDate ?? "tarihsel"})`;
  }
  if (source === "latest_fallback") {
    return "Güncel kur (fallback)";
  }
  return "Varsayılan kur";
}

/**
 * Secilen islem tarihine gore dahili /api/market-prices/fx-rate ucundan
 * tarihsel USD/TRY kurunu anonim olarak ceker.
 */
export function useHistoricalFxLookup(
  tradeDate: string,
  initialRate: string,
): {
  fxAtTradeDate: string;
  setFxAtTradeDate: (next: string) => void;
  fxStatus: string;
  fxLoading: boolean;
} {
  const [fxAtTradeDate, setFxAtTradeDate] = useState(initialRate);
  const [fxStatus, setFxStatus] = useState("Güncel kur");
  const [fxLoading, setFxLoading] = useState(false);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) {
      return;
    }
    let cancelled = false;
    setFxLoading(true);
    fetch(`/api/market-prices/fx-rate?date=${encodeURIComponent(tradeDate)}`, {
      cache: "no-store",
    })
      .then(async (res) => (res.ok ? ((await res.json()) as FxLookupResponse) : null))
      .then((data) => {
        if (cancelled) {
          return;
        }
        const usdTry = data?.usdTry ?? data?.rate ?? null;
        if (usdTry && data?.found !== false) {
          setFxAtTradeDate(usdTry);
          setFxStatus(
            data?.isFallback
              ? "Güncel kur (fallback)"
              : fxSourceLabel(data?.source, data?.rateDate ?? data?.effectiveDate),
          );
        } else {
          setFxStatus("Güncel kur (elle düzenlenebilir)");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFxStatus("Güncel kur (çevrimdışı)");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setFxLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [tradeDate]);

  return { fxAtTradeDate, setFxAtTradeDate, fxStatus, fxLoading };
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
