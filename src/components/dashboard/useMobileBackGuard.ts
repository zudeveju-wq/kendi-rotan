"use client";

import { useEffect, useRef } from "react";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import type { AppTab } from "./dashboardTab";

export const DOUBLE_BACK_EXIT_WINDOW_MS = 2000;
export const MOBILE_BACK_EXIT_PROMPT = "Çıkmak için tekrar geri basın";
const BACK_GUARD_STATE_FLAG = "__krBackGuard";

export interface MobileBackDecisionInput {
  isStandaloneOrApp: boolean;
  hasOpenOverlay: boolean;
  activeTab: AppTab;
  lastBackPressAtMs: number | null;
  nowMs: number;
  windowMs?: number;
}

export type MobileBackDecision =
  | { action: "noop"; pushSentinel: false; nextLastBackPressAtMs: null }
  | { action: "close_overlay"; pushSentinel: true; nextLastBackPressAtMs: null }
  | { action: "go_overview"; pushSentinel: true; nextLastBackPressAtMs: null }
  | {
      action: "warn_exit";
      pushSentinel: true;
      nextLastBackPressAtMs: number;
      message: string;
      durationMs: number;
    }
  | { action: "allow_exit"; pushSentinel: false; nextLastBackPressAtMs: null };

/**
 * 3 kademeli mobil geri tusu karar motoru (saf fonksiyon):
 * 1. Acik cekmece/modal varsa kapatir ve sentinel kaydini tazeler.
 * 2. Aktif sekme `ozet` degilse `ozet` sekmesine doner ve sentinel kaydini tazeler.
 * 3. `ozet` sekmesindeyken ilk basista 2000 ms'lik uyari gosterir; 2000 ms icinde ikinci basista cikisa izin verir.
 * Normal tarayici sekmesinde (standalone/Android app disinda) cikis tuzagi kurmaz (`noop`).
 */
export function resolveMobileBackAction(input: MobileBackDecisionInput): MobileBackDecision {
  if (!input.isStandaloneOrApp) {
    return { action: "noop", pushSentinel: false, nextLastBackPressAtMs: null };
  }
  if (input.hasOpenOverlay) {
    return { action: "close_overlay", pushSentinel: true, nextLastBackPressAtMs: null };
  }
  if (input.activeTab !== "ozet") {
    return { action: "go_overview", pushSentinel: true, nextLastBackPressAtMs: null };
  }

  const windowMs = input.windowMs ?? DOUBLE_BACK_EXIT_WINDOW_MS;
  if (
    input.lastBackPressAtMs !== null &&
    input.nowMs >= input.lastBackPressAtMs &&
    input.nowMs - input.lastBackPressAtMs <= windowMs
  ) {
    return { action: "allow_exit", pushSentinel: false, nextLastBackPressAtMs: null };
  }

  return {
    action: "warn_exit",
    pushSentinel: true,
    nextLastBackPressAtMs: input.nowMs,
    message: MOBILE_BACK_EXIT_PROMPT,
    durationMs: windowMs,
  };
}

export function isStandaloneAppMode(isAndroidApp: boolean): boolean {
  if (isAndroidApp) {
    return true;
  }
  if (typeof window === "undefined") {
    return false;
  }
  const standaloneMedia = window.matchMedia?.("(display-mode: standalone)")?.matches === true;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standaloneMedia || iosStandalone;
}

function pushBackGuardSentinel(): void {
  if (typeof window === "undefined") {
    return;
  }
  const currentState =
    window.history.state && typeof window.history.state === "object"
      ? (window.history.state as Record<string, unknown>)
      : {};
  window.history.pushState({ ...currentState, [BACK_GUARD_STATE_FLAG]: true }, "");
}

function hasBackGuardSentinel(): boolean {
  if (typeof window === "undefined" || !window.history.state || typeof window.history.state !== "object") {
    return false;
  }
  return Boolean((window.history.state as Record<string, unknown>)[BACK_GUARD_STATE_FLAG]);
}

export interface UseMobileBackGuardOptions {
  isAndroidApp: boolean;
  hasOpenOverlay: boolean;
  activeTab: AppTab;
  onCloseTopOverlay: () => void;
  onGoOverview: () => void;
  showToast: (message: string, tone?: ActionToastTone, durationMs?: number) => void;
}

/**
 * Yalnizca kurulu PWA (standalone) veya Android TWA ortaminda 3 kademeli geri tusu korumasi kurar.
 */
export function useMobileBackGuard({
  isAndroidApp,
  hasOpenOverlay,
  activeTab,
  onCloseTopOverlay,
  onGoOverview,
  showToast,
}: UseMobileBackGuardOptions): void {
  const latestRef = useRef({
    hasOpenOverlay,
    activeTab,
    onCloseTopOverlay,
    onGoOverview,
    showToast,
  });
  latestRef.current = {
    hasOpenOverlay,
    activeTab,
    onCloseTopOverlay,
    onGoOverview,
    showToast,
  };

  const lastBackPressAtRef = useRef<number | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const allowExitRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const standalone = isStandaloneAppMode(isAndroidApp);
    if (!standalone) {
      return;
    }

    if (!hasBackGuardSentinel()) {
      pushBackGuardSentinel();
    }

    const clearResetTimer = () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };

    const handlePopState = () => {
      if (allowExitRef.current) {
        allowExitRef.current = false;
        return;
      }

      const current = latestRef.current;
      const hasDomDialog =
        typeof document !== "undefined" &&
        document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
      const decision = resolveMobileBackAction({
        isStandaloneOrApp: true,
        hasOpenOverlay: current.hasOpenOverlay || hasDomDialog,
        activeTab: current.activeTab,
        lastBackPressAtMs: lastBackPressAtRef.current,
        nowMs: Date.now(),
      });

      clearResetTimer();
      lastBackPressAtRef.current = decision.nextLastBackPressAtMs;

      if (decision.action === "close_overlay") {
        current.onCloseTopOverlay();
      } else if (decision.action === "go_overview") {
        current.onGoOverview();
      } else if (decision.action === "warn_exit") {
        current.showToast(decision.message, "info", decision.durationMs);
        resetTimerRef.current = setTimeout(() => {
          resetTimerRef.current = null;
          lastBackPressAtRef.current = null;
        }, decision.durationMs);
      } else if (decision.action === "allow_exit") {
        allowExitRef.current = true;
        window.history.back();
        return;
      }

      if (decision.pushSentinel) {
        pushBackGuardSentinel();
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      clearResetTimer();
      window.removeEventListener("popstate", handlePopState);
    };
  }, [isAndroidApp]);
}
