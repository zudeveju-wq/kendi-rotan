"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { publishCrossTabMessage, subscribeCrossTabMessages } from "@/components/dashboard/crossTabSync";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  DEFAULT_VAULT_AUTOLOCK_MINUTES,
  VAULT_AUTOLOCK_PREF_EVENT,
  VAULT_LOCKED_EVENT,
  dispatchVaultAutoLockPrefEvent,
  dispatchVaultLockedEvent,
  getRemainingAutoLockMs,
  getVaultAutoLockDurationMs,
  isVaultAutoLockMinutes,
  readVaultAutoLockMinutes,
  shouldLockOnVisibilityReturn,
  writeVaultAutoLockMinutes,
  type VaultAutoLockMinutes,
  type VaultLockReason,
} from "@/components/privacy/vaultAutoLock";
import {
  VAULT_DEVICE_KEY_CHANGED_EVENT,
  clearDeviceVaultKey,
  hasActiveDeviceVaultKey,
} from "@/components/privacy/vaultDeviceKeyStore";
import { clearSessionVaultKey } from "@/components/privacy/vaultRecoveryHelpers";

const ACTIVITY_THROTTLE_MS = 1000;

export interface UseVaultAutoLockResult {
  autoLockMinutes: VaultAutoLockMinutes;
  setAutoLockMinutes: (next: VaultAutoLockMinutes) => void;
  isVaultLocked: boolean;
  lockBannerVisible: boolean;
  dismissLockBanner: () => void;
  lockVaultNow: (reason?: VaultLockReason) => void;
}

/**
 * Hareketsizlik ve arka plan (visibilitychange) tabanli E2EE kasa otomatik kilit hook'u.
 * Sure doldugunda gecici kasa anahtarini siler, gizlilik modunu acar ve kilit bildirimini gosterir.
 */
export function useVaultAutoLock(): UseVaultAutoLockResult {
  const { setPrivacyMode } = usePrivacy();
  const [autoLockMinutes, setAutoLockMinutesState] = useState<VaultAutoLockMinutes>(
    DEFAULT_VAULT_AUTOLOCK_MINUTES,
  );
  const [isVaultLocked, setIsVaultLocked] = useState(false);
  const [lockBannerVisible, setLockBannerVisible] = useState(false);

  const lastActivityRef = useRef<number>(Date.now());
  const lastThrottleRef = useRef<number>(0);
  const hiddenAtRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setAutoLockMinutesState(readVaultAutoLockMinutes());
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const applyLocalLock = useCallback(
    (reason: VaultLockReason) => {
      clearTimer();
      hiddenAtRef.current = null;
      clearSessionVaultKey();
      void clearDeviceVaultKey();
      setIsVaultLocked(true);
      setPrivacyMode(true);
      setLockBannerVisible(true);
      dispatchVaultLockedEvent(reason);
    },
    [clearTimer, setPrivacyMode],
  );

  const lockVaultNow = useCallback(
    (reason: VaultLockReason = "manual") => {
      applyLocalLock(reason);
      publishCrossTabMessage("VAULT_LOCKED", reason);
    },
    [applyLocalLock],
  );

  const dismissLockBanner = useCallback(() => {
    setLockBannerVisible(false);
  }, []);

  const setAutoLockMinutes = useCallback((next: VaultAutoLockMinutes) => {
    if (!isVaultAutoLockMinutes(next)) {
      return;
    }
    writeVaultAutoLockMinutes(next);
    setAutoLockMinutesState(next);
    dispatchVaultAutoLockPrefEvent(next);
  }, []);

  // Baska bir bilesenden gelen tercih degisimi veya manuel kilit olaylarini senkronla
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const handlePrefEvent = (event: Event) => {
      const detail = (event as CustomEvent<VaultAutoLockMinutes>).detail;
      if (typeof detail === "number" && isVaultAutoLockMinutes(detail)) {
        setAutoLockMinutesState(detail);
      }
    };
    const handleLockedEvent = () => {
      setIsVaultLocked(true);
      setLockBannerVisible(true);
    };
    const handleDeviceKeyChanged = () => {
      void hasActiveDeviceVaultKey().then((present) => {
        if (present) {
          setIsVaultLocked(false);
        }
      });
    };
    window.addEventListener(VAULT_AUTOLOCK_PREF_EVENT, handlePrefEvent);
    window.addEventListener(VAULT_LOCKED_EVENT, handleLockedEvent);
    window.addEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, handleDeviceKeyChanged);
    const unsubscribeCrossTab = subscribeCrossTabMessages((message) => {
      if (message.type === "VAULT_LOCKED") {
        applyLocalLock(message.reason === "timeout" ? "timeout" : "manual");
      }
    });
    return () => {
      window.removeEventListener(VAULT_AUTOLOCK_PREF_EVENT, handlePrefEvent);
      window.removeEventListener(VAULT_LOCKED_EVENT, handleLockedEvent);
      window.removeEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, handleDeviceKeyChanged);
      unsubscribeCrossTab();
    };
  }, [applyLocalLock]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }
    const durationMs = getVaultAutoLockDurationMs(autoLockMinutes);
    if (durationMs === null) {
      clearTimer();
      hiddenAtRef.current = null;
      return;
    }

    const scheduleNextCheck = (delayMs: number) => {
      clearTimer();
      timerRef.current = setTimeout(() => {
        lockVaultNow("timeout");
      }, Math.max(0, delayMs));
    };

    lastActivityRef.current = Date.now();
    lastThrottleRef.current = lastActivityRef.current;
    scheduleNextCheck(durationMs);

    const recordActivity = () => {
      const now = Date.now();
      if (now - lastThrottleRef.current < ACTIVITY_THROTTLE_MS) {
        return;
      }
      lastThrottleRef.current = now;
      lastActivityRef.current = now;
      scheduleNextCheck(durationMs);
    };

    const handleVisibilityChange = () => {
      const now = Date.now();
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = now;
        return;
      }
      if (
        shouldLockOnVisibilityReturn(
          hiddenAtRef.current,
          lastActivityRef.current,
          now,
          autoLockMinutes,
        )
      ) {
        lockVaultNow("timeout");
        return;
      }
      hiddenAtRef.current = null;
      const remaining = getRemainingAutoLockMs(lastActivityRef.current, now, autoLockMinutes);
      if (remaining !== null) {
        scheduleNextCheck(remaining);
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "focus",
    ];
    for (const evt of activityEvents) {
      window.addEventListener(evt, recordActivity, { passive: true });
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearTimer();
      for (const evt of activityEvents) {
        window.removeEventListener(evt, recordActivity);
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [autoLockMinutes, clearTimer, lockVaultNow]);

  return {
    autoLockMinutes,
    setAutoLockMinutes,
    isVaultLocked,
    lockBannerVisible,
    dismissLockBanner,
    lockVaultNow,
  };
}
