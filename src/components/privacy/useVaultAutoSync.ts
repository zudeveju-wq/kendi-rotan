"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { VAULT_LOCKED_EVENT } from "@/components/privacy/vaultAutoLock";
import {
  AUTO_PULL_THROTTLE_MS,
  AUTO_PUSH_DEBOUNCE_MS,
  autoPullVaultWithDeviceKey,
  autoPushVaultWithDeviceKey,
} from "@/components/privacy/vaultAutoSync";
import {
  VAULT_DEVICE_KEY_CHANGED_EVENT,
  clearDeviceVaultKey,
  getDeviceVaultKey,
  isAutoSyncEnabled,
  type DeviceVaultKeyRecord,
} from "@/components/privacy/vaultDeviceKeyStore";
import { readVaultSyncMeta } from "@/components/privacy/vaultOfflineQueue";

export interface UseVaultAutoSyncOptions {
  state: StoredAppState;
  hydrated: boolean;
  userMutationSeq: number;
  isLocked: boolean;
  onSyncedVersion: (nextVersion: number, vaultDeviceId?: string) => void;
  onRemotePulled: (nextState: StoredAppState) => void;
  debounceMs?: number;
  pullThrottleMs?: number;
  fetchImpl?: typeof fetch;
}

export interface UseVaultAutoSyncResult {
  isAutoSyncing: boolean;
  hasDeviceKey: boolean;
  passphraseRequiredNotice: string | null;
  dismissPassphraseNotice: () => void;
  triggerPullCheck: (force?: boolean) => Promise<void>;
}

/**
 * Cihaz ici disa aktarilamaz CryptoKey ile otomatik arka plan E2EE push (1500ms debounce)
 * ve pull (acilis / visibilitychange / online, min 20sn throttle) hook'u.
 * Kasa kilitlendiginde arka plan senkronunu aninda durdurur.
 */
export function useVaultAutoSync(options: UseVaultAutoSyncOptions): UseVaultAutoSyncResult {
  const {
    state,
    hydrated,
    userMutationSeq,
    isLocked,
    onSyncedVersion,
    onRemotePulled,
    debounceMs = AUTO_PUSH_DEBOUNCE_MS,
    pullThrottleMs = AUTO_PULL_THROTTLE_MS,
    fetchImpl,
  } = options;

  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const [hasDeviceKey, setHasDeviceKey] = useState(false);
  const [passphraseRequiredNotice, setPassphraseRequiredNotice] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const isLockedRef = useRef(isLocked);
  isLockedRef.current = isLocked;
  const onSyncedRef = useRef(onSyncedVersion);
  onSyncedRef.current = onSyncedVersion;
  const onPulledRef = useRef(onRemotePulled);
  onPulledRef.current = onRemotePulled;

  const deviceKeyRef = useRef<DeviceVaultKeyRecord | null>(null);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHandledMutationRef = useRef<number>(userMutationSeq);
  const lastPullCheckAtRef = useRef<number>(0);
  const inFlightRef = useRef(false);
  const initialPullDoneRef = useRef(false);
  const authPausedRef = useRef(false);

  const cancelPendingPush = useCallback(() => {
    if (pushTimerRef.current !== null) {
      clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
  }, []);

  const refreshDeviceKey = useCallback(async () => {
    if (isLockedRef.current || !isAutoSyncEnabled()) {
      deviceKeyRef.current = null;
      setHasDeviceKey(false);
      return null;
    }
    const keyRecord = await getDeviceVaultKey(stateRef.current.syncedVaultDeviceId);
    deviceKeyRef.current = keyRecord;
    setHasDeviceKey(keyRecord !== null);
    if (keyRecord) {
      setPassphraseRequiredNotice(null);
    }
    return keyRecord;
  }, []);

  const triggerPullCheck = useCallback(
    async (force = false) => {
      if (!hydrated || isLockedRef.current || !isAutoSyncEnabled() || inFlightRef.current || authPausedRef.current) {
        return;
      }
      const now = Date.now();
      if (!force && lastPullCheckAtRef.current > 0 && now - lastPullCheckAtRef.current < pullThrottleMs) {
        return;
      }
      const keyRecord = deviceKeyRef.current ?? (await refreshDeviceKey());
      if (!keyRecord) {
        return;
      }
      const meta = readVaultSyncMeta();
      if (meta.lastConflict !== null) {
        return;
      }

      lastPullCheckAtRef.current = now;
      inFlightRef.current = true;
      setIsAutoSyncing(true);
      try {
        const result = await autoPullVaultWithDeviceKey({
          localVersion: stateRef.current.vaultVersion ?? 0,
          isLocalDirty: meta.dirty,
          localState: stateRef.current,
          keyRecord,
          fetchImpl,
        });
        if (result.status === "pulled") {
          onPulledRef.current(result.state);
          setPassphraseRequiredNotice(null);
        } else if (result.status === "passphrase_required") {
          setPassphraseRequiredNotice(result.message);
        } else if (result.status === "auth_required") {
          authPausedRef.current = true;
          cancelPendingPush();
          setPassphraseRequiredNotice(result.message);
        }
      } finally {
        inFlightRef.current = false;
        setIsAutoSyncing(false);
      }
    },
    [cancelPendingPush, fetchImpl, hydrated, pullThrottleMs, refreshDeviceKey],
  );

  // Kilit ve cihaz anahtari olaylarini dinle
  useEffect(() => {
    if (typeof window === "undefined") return;
    void refreshDeviceKey();

    const handleKeyChanged = () => {
      authPausedRef.current = false;
      void refreshDeviceKey();
    };
    const handleVaultLocked = () => {
      cancelPendingPush();
      deviceKeyRef.current = null;
      setHasDeviceKey(false);
      void clearDeviceVaultKey();
    };

    window.addEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, handleKeyChanged);
    window.addEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
    return () => {
      window.removeEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, handleKeyChanged);
      window.removeEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
      cancelPendingPush();
    };
  }, [cancelPendingPush, refreshDeviceKey]);

  // isLocked true oldugunda bekleyen zamanlayiciyi durdur
  useEffect(() => {
    if (isLocked) {
      cancelPendingPush();
      deviceKeyRef.current = null;
      setHasDeviceKey(false);
    } else {
      void refreshDeviceKey();
    }
  }, [cancelPendingPush, isLocked, refreshDeviceKey]);

  // Auto-Push: kullanici verisi degistiginde 1500ms debounce ile tekil gonderim
  useEffect(() => {
    if (!hydrated || userMutationSeq <= lastHandledMutationRef.current) {
      return;
    }
    lastHandledMutationRef.current = userMutationSeq;

    if (isLockedRef.current || !isAutoSyncEnabled() || authPausedRef.current) {
      return;
    }
    if (readVaultSyncMeta().lastConflict !== null) {
      return;
    }

    cancelPendingPush();
    pushTimerRef.current = setTimeout(() => {
      pushTimerRef.current = null;
      void (async () => {
        if (isLockedRef.current || !isAutoSyncEnabled() || authPausedRef.current) return;
        const keyRecord = deviceKeyRef.current ?? (await refreshDeviceKey());
        if (!keyRecord) return;
        if (readVaultSyncMeta().lastConflict !== null) return;

        inFlightRef.current = true;
        setIsAutoSyncing(true);
        try {
          const result = await autoPushVaultWithDeviceKey({
            state: stateRef.current,
            keyRecord,
            fetchImpl,
          });
          if (result.status === "synced") {
            if (result.mergedState) {
              onPulledRef.current(result.mergedState);
            } else {
              onSyncedRef.current(result.vaultVersion, result.vaultDeviceId);
            }
            setPassphraseRequiredNotice(null);
          } else if (result.status === "passphrase_required") {
            setPassphraseRequiredNotice(result.message);
          } else if (result.status === "auth_required") {
            authPausedRef.current = true;
            setPassphraseRequiredNotice(result.message);
          }
        } catch {
          // Zero-Knowledge veya beklenmedik hata durumunda sessizce koru
        } finally {
          inFlightRef.current = false;
          setIsAutoSyncing(false);
        }
      })();
    }, debounceMs);
  }, [cancelPendingPush, debounceMs, fetchImpl, hydrated, refreshDeviceKey, userMutationSeq]);

  // Auto-Pull: acilis (hydration sonrasi), visibilitychange ve online olaylari
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") {
      return;
    }
    if (!initialPullDoneRef.current) {
      initialPullDoneRef.current = true;
      void triggerPullCheck(true);
    }

    const handleVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void triggerPullCheck(false);
      }
    };
    const handleOnline = () => {
      void triggerPullCheck(false);
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }
    window.addEventListener("online", handleOnline);
    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
      window.removeEventListener("online", handleOnline);
    };
  }, [hydrated, triggerPullCheck]);

  const dismissPassphraseNotice = useCallback(() => {
    setPassphraseRequiredNotice(null);
  }, []);

  return {
    isAutoSyncing,
    hasDeviceKey,
    passphraseRequiredNotice,
    dismissPassphraseNotice,
    triggerPullCheck,
  };
}
