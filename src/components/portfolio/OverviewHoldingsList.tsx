"use client";

import React, { useMemo, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  groupPortfolioHoldings,
  type AssetClass,
  type PortfolioSortKey,
} from "@/core/finance";
import { HoldingDetailSheet } from "./HoldingDetailSheet";
import { HoldingsMarketList } from "./HoldingsMarketList";

export function OverviewHoldingsList({
  holdings,
  usdTryRate,
}: {
  holdings: ReadonlyArray<HoldingRecord>;
  usdTryRate: string;
}) {
  const [categoryFilter, setCategoryFilter] = useState<AssetClass | "ALL">("ALL");
  const [sortBy, setSortBy] = useState<PortfolioSortKey>("value_desc");
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [detailId, setDetailId] = useState<string | null>(null);

  const allGroups = useMemo(
    () => groupPortfolioHoldings(holdings, { sortBy, categoryFilter: "ALL" }),
    [holdings, sortBy],
  );
  const visibleGroups = useMemo(() => {
    if (categoryFilter === "ALL") return allGroups;
    const filtered = allGroups.filter((group) => group.assetClass === categoryFilter);
    return filtered.length > 0 ? filtered : allGroups;
  }, [allGroups, categoryFilter]);
  const openCount = useMemo(
    () => allGroups.reduce((acc, group) => acc + group.holdingCount, 0),
    [allGroups],
  );
  const detailHolding = holdings.find((item) => item.id === detailId) ?? null;

  if (openCount === 0) return null;

  return (
    <div data-testid="overview-holdings" className="min-w-0">
      <HoldingsMarketList
        allGroups={allGroups}
        visibleGroups={visibleGroups}
        openCount={openCount}
        categoryFilter={categoryFilter}
        onCategoryFilter={setCategoryFilter}
        sortBy={sortBy}
        onSort={setSortBy}
        isExpanded={(assetClass) => !collapsedMap[assetClass]}
        onToggle={(assetClass) => {
          const currentlyExpanded = !collapsedMap[assetClass];
          setCollapsedMap((prev) => ({ ...prev, [assetClass]: currentlyExpanded }));
        }}
        onSelectDetail={setDetailId}
        usdTryRate={usdTryRate}
      />
      {detailHolding ? (
        <HoldingDetailSheet
          holding={detailHolding}
          usdTryRate={usdTryRate}
          onClose={() => setDetailId(null)}
        />
      ) : null}
    </div>
  );
}
