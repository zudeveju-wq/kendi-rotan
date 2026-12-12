"use client";

import React, { useMemo } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { usePortfolioChartFeed } from "@/components/charts/usePortfolioChartFeed";
import { CHART_INTERVAL_LABELS } from "@/core/finance";

export interface HoldingInlineChartProps {
  holding: HoldingRecord;
  usdTryRate: string;
}

/**
 * Varlık Detayı içindeki `Grafik` butonundan açılan tekil varlık fiyat grafiği.
 * Alan/Çizgi modları ve decimal.js temizlenmiş fiyat biçimiyle çalışır.
 */
export function HoldingInlineChart({ holding, usdTryRate }: HoldingInlineChartProps) {
  const singleList = useMemo(() => [holding], [holding]);
  const feed = usePortfolioChartFeed(singleList, usdTryRate, holding.symbol);

  return (
    <div data-testid="holding-inline-chart" data-right-price-scale="visible" className="min-w-0 w-full overflow-x-auto">
      <LightweightMarketChart
        title={`${feed.activeItem.displaySymbol} Fiyat Grafiği`}
        subtitle={feed.subtitle}
        points={feed.points}
        currency={feed.activeItem.currency}
        showTryEquivalent={feed.isCrypto}
        usdTryRate={usdTryRate}
        timeframe={feed.timeframe}
        onTimeframeChange={feed.setTimeframe}
        defaultViewMode="area"
        allowedViewModes={["area", "line"]}
        statusBadge={feed.statusBadge}
        loading={feed.historyLoading}
        intervalLabel={CHART_INTERVAL_LABELS[feed.timeframe]}
        height={230}
        showRangeMinMaxBar
      />
    </div>
  );
}
