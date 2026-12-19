"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { PersistStateResult } from "./portfolioStoreStorage";

export interface StorageProtectionLockController {
  readonly locked: boolean;
  readonly lockedRef: React.MutableRefObject<boolean>;
  lock: () => void;
  unlock: () => void;
  syncFromPersistResult: (result: PersistStateResult, allowCorruptOverwrite?: boolean) => void;
  clearRestoreError: () => void;
  recordRestoreBuildError: (error: unknown) => void;
  recordRestorePersistFailure: (result: PersistStateResult) => void;
  getLastRestoreError: () => string | null;
}

/**
 * Yerel depolama koruma kilidinin bellek durumunu ve geri yukleme hata nedenini yonetir.
 * Kilit acildiginda hem ref hem React state senkron guncellenir; Drive ve persist yollari
 * aninda fail-closed tepki verir.
 */
export function useStorageProtectionLock(): StorageProtectionLockController {
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);
  const lastRestoreErrorRef = useRef<string | null>(null);

  const lock = useCallback(() => {
    if (!lockedRef.current) {
      lockedRef.current = true;
      setLocked(true);
    }
  }, []);

  const unlock = useCallback(() => {
    if (lockedRef.current) {
      lockedRef.current = false;
      setLocked(false);
    }
  }, []);

  const syncFromPersistResult = useCallback(
    (result: PersistStateResult, allowCorruptOverwrite = false) => {
      if (result.blockedCorruptOverwrite || result.blockedUnreadableWrite) {
        lock();
        return;
      }
      if (result.written && allowCorruptOverwrite) {
        unlock();
      }
    },
    [lock, unlock],
  );

  const clearRestoreError = useCallback(() => {
    lastRestoreErrorRef.current = null;
  }, []);

  const recordRestoreBuildError = useCallback((error: unknown) => {
    lastRestoreErrorRef.current =
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : "Yedek verisi doğrulanamadığı için geri yüklenemedi. Mevcut verileriniz korundu.";
  }, []);

  const recordRestorePersistFailure = useCallback((result: PersistStateResult) => {
    lastRestoreErrorRef.current = result.blockedUnreadableWrite
      ? "Yedek verisi okunabilirlik doğrulamasından geçemediği için kaydedilmedi. Mevcut verileriniz korundu."
      : "Tarayıcı depolama alanı dolu olduğu için yedek kaydedilemedi. Eski verileri temizleyip tekrar deneyin.";
  }, []);

  const getLastRestoreError = useCallback(() => lastRestoreErrorRef.current, []);

  return useMemo(
    () => ({
      locked,
      lockedRef,
      lock,
      unlock,
      syncFromPersistResult,
      clearRestoreError,
      recordRestoreBuildError,
      recordRestorePersistFailure,
      getLastRestoreError,
    }),
    [
      clearRestoreError,
      getLastRestoreError,
      lock,
      locked,
      recordRestoreBuildError,
      recordRestorePersistFailure,
      syncFromPersistResult,
      unlock,
    ],
  );
}
