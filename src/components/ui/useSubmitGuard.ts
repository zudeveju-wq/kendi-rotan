"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface UseSubmitGuardResult {
  isSubmitting: boolean;
  runGuarded: <T>(action: () => T | Promise<T>) => T | Promise<T> | undefined;
  resetGuard: () => void;
}

/**
 * Art arda çift tıklamada aynı işlemin iki kez yazılmasını önleyen
 * senkron ref + kısa soğuma süreli (cooldown) gönderim kilidi.
 */
export function useSubmitGuard(cooldownMs = 450): UseSubmitGuardResult {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const lockRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const releaseNow = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    lockRef.current = false;
    if (mountedRef.current) {
      setIsSubmitting(false);
    }
  }, []);

  const scheduleRelease = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    if (cooldownMs <= 0) {
      releaseNow();
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      lockRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }, cooldownMs);
  }, [cooldownMs, releaseNow]);

  const runGuarded = useCallback(
    <T,>(action: () => T | Promise<T>): T | Promise<T> | undefined => {
      if (lockRef.current) {
        return undefined;
      }
      lockRef.current = true;
      setIsSubmitting(true);
      try {
        const result = action();
        if (result instanceof Promise) {
          return result.then(
            (val) => {
              scheduleRelease();
              return val;
            },
            (err) => {
              releaseNow();
              throw err;
            },
          );
        }
        scheduleRelease();
        return result;
      } catch (err) {
        releaseNow();
        throw err;
      }
    },
    [releaseNow, scheduleRelease],
  );

  return { isSubmitting, runGuarded, resetGuard: releaseNow };
}
