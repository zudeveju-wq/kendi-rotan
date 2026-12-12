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

function pushBackGuardSentinel(targetWindow: Window = window): void {
  const currentState =
    targetWindow.history.state && typeof targetWindow.history.state === "object"
      ? (targetWindow.history.state as Record<string, unknown>)
      : {};
  targetWindow.history.pushState({ ...currentState, [BACK_GUARD_STATE_FLAG]: true }, "");
}

function hasBackGuardSentinel(targetWindow: Window = window): boolean {
  if (!targetWindow.history.state || typeof targetWindow.history.state !== "object") {
    return false;
  }
  return Boolean((targetWindow.history.state as Record<string, unknown>)[BACK_GUARD_STATE_FLAG]);
}

function ensureBackGuardSentinel(targetWindow: Window = window): boolean {
  if (hasBackGuardSentinel(targetWindow)) {
    return false;
  }
  pushBackGuardSentinel(targetWindow);
  return true;
}

export interface MobileBackGuardRuntimeOptions {
  targetWindow: Window;
  targetDocument?: Document;
  isStandaloneOrApp: boolean;
  getState: () => {
    hasOpenOverlay: boolean;
    activeTab: AppTab;
    onCloseTopOverlay: () => void;
    onGoOverview: () => void;
    showToast: (message: string, tone?: ActionToastTone, durationMs?: number) => void;
  };
  now?: () => number;
}

/**
 * Chrome History Manipulation Intervention uyumlu geri tusu koruyucusunu baglar:
 * - Ilk yuklemede kullanici etkilesimi olmadan pushState yapmaz.
 * - Ilk gercek kullanici etkilesiminde (pointerdown / keydown, once + passive) sentinel'i tek sefer kurar.
 * - popstate geldiginde 3 kademeli karar motorunu calistirir ve cift sentinel eklemez.
 */
export function attachMobileBackGuard({
  targetWindow,
  targetDocument,
  isStandaloneOrApp,
  getState,
  now = () => Date.now(),
}: MobileBackGuardRuntimeOptions): () => void {
  if (!isStandaloneOrApp) {
    return () => {};
  }

  let lastBackPressAtMs: number | null = null;
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  let allowExit = false;
  let gestureArmed = false;

  const clearResetTimer = () => {
    if (resetTimer !== null) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  const removeGestureListeners = () => {
    targetWindow.removeEventListener("pointerdown", handleFirstGesture);
    targetWindow.removeEventListener("keydown", handleFirstGesture);
  };

  const handleFirstGesture = () => {
    if (gestureArmed) {
      return;
    }
    gestureArmed = true;
    removeGestureListeners();
    ensureBackGuardSentinel(targetWindow);
  };

  const handlePopState = () => {
    if (allowExit) {
      allowExit = false;
      return;
    }

    const current = getState();
    const hasDomDialog =
      targetDocument !== undefined &&
      targetDocument.querySelector('[role="dialog"][aria-modal="true"]') !== null;
    const decision = resolveMobileBackAction({
      isStandaloneOrApp: true,
      hasOpenOverlay: current.hasOpenOverlay || hasDomDialog,
      activeTab: current.activeTab,
      lastBackPressAtMs,
      nowMs: now(),
    });

    clearResetTimer();
    lastBackPressAtMs = decision.nextLastBackPressAtMs;

    if (decision.action === "close_overlay") {
      current.onCloseTopOverlay();
    } else if (decision.action === "go_overview") {
      current.onGoOverview();
    } else if (decision.action === "warn_exit") {
      current.showToast(decision.message, "info", decision.durationMs);
      resetTimer = setTimeout(() => {
        resetTimer = null;
        lastBackPressAtMs = null;
      }, decision.durationMs);
    } else if (decision.action === "allow_exit") {
      allowExit = true;
      targetWindow.history.back();
      return;
    }

    if (decision.pushSentinel) {
      gestureArmed = true;
      removeGestureListeners();
      ensureBackGuardSentinel(targetWindow);
    }
  };

  const passiveOnce: AddEventListenerOptions = { once: true, passive: true };
  targetWindow.addEventListener("pointerdown", handleFirstGesture, passiveOnce);
  targetWindow.addEventListener("keydown", handleFirstGesture, passiveOnce);
  targetWindow.addEventListener("popstate", handlePopState);

  return () => {
    clearResetTimer();
    removeGestureListeners();
    targetWindow.removeEventListener("popstate", handlePopState);
  };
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

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    return attachMobileBackGuard({
      targetWindow: window,
      targetDocument: typeof document !== "undefined" ? document : undefined,
      isStandaloneOrApp: isStandaloneAppMode(isAndroidApp),
      getState: () => latestRef.current,
    });
  }, [isAndroidApp]);
}
