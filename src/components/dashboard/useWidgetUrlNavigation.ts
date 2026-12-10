"use client";

import { useEffect, useRef } from "react";
import type { ActiveOverlaySheet } from "./DashboardOverlays";
import {
  clearNavigationUrlParams,
  parseInitialTab,
  parseWidgetNavigationIntent,
  writeSavedTab,
  type AppTab,
} from "./dashboardTab";

export interface UseWidgetUrlNavigationOptions {
  initialTab?: AppTab;
  isVaultLocked: boolean;
  setActiveTab: (tab: AppTab) => void;
  setOverviewSheet: (sheet: ActiveOverlaySheet) => void;
  setQuickAddOpen: (open: boolean) => void;
}

/**
 * Widget ve kısayol URL parametrelerini (?quick=expense|income, ?action=..., ?tab=...)
 * deterministik olarak uygular ve tek seferlik parametreleri history.replaceState ile temizler.
 */
export function useWidgetUrlNavigation({
  initialTab,
  isVaultLocked,
  setActiveTab,
  setOverviewSheet,
  setQuickAddOpen,
}: UseWidgetUrlNavigationOptions): void {
  const lockedRef = useRef(isVaultLocked);
  lockedRef.current = isVaultLocked;

  useEffect(() => {
    const applyIntent = (isInitialRun: boolean) => {
      const intent = parseWidgetNavigationIntent();

      if (intent.sheet || intent.openQuickAddDrawer) {
        setActiveTab("ozet");
        writeSavedTab("ozet");
        if (intent.openQuickAddDrawer) {
          if (!lockedRef.current) setQuickAddOpen(true);
        } else if (intent.sheet) {
          const allowedWhenLocked =
            intent.sheet === "cashflow" || intent.sheet === "cashflow_income";
          if (allowedWhenLocked || !lockedRef.current) {
            setOverviewSheet(intent.sheet);
          }
        }
        clearNavigationUrlParams("ozet");
        return;
      }

      if (intent.tab) {
        setActiveTab(intent.tab);
        writeSavedTab(intent.tab);
        clearNavigationUrlParams(intent.tab);
        return;
      }

      if (intent.hasNavigationParams) {
        clearNavigationUrlParams();
      }

      if (isInitialRun) {
        if (initialTab) {
          setActiveTab(initialTab);
          writeSavedTab(initialTab);
        } else {
          setActiveTab(parseInitialTab());
        }
      }
    };

    applyIntent(true);

    if (typeof window === "undefined") return;
    const onPopState = () => applyIntent(false);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, [initialTab, setActiveTab, setOverviewSheet, setQuickAddOpen]);
}
