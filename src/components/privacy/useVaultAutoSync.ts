"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DRIVE_SYNC_META_EVENT,
  readDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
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
  getDeviceVaultKey,
  isAutoSyncEnabled,
  type DeviceVaultKeyRecord,
} from "@/components/privacy/vaultDeviceKeyStore";
import { markVaultDirty, readVaultSyncMeta } from "@/components/privacy/vaultOfflineQueue";

export interface UseVaultAutoSyncOptions {
  state: StoredAppState;
  hydrated: boolean;
  userMutationSeq: number;
  isLocked: boolean;
  onSyncedVersion: (nextVersion: number, vaultDeviceId?: string) => void;
  onRemotePulled: (nextState: StoredAppState) => void;
  onRemoteMerged?: (
    remoteState: StoredAppState,
    isLocalDirty?: boolean,
    options?: { keepDirty?: boolean },
  ) => void;
  debounceMs?: number;
  pullThrottleMs?: number;
  fetchImpl?: typeof fetch;
  /** Google Drive oto-senkron aktifken cift bulut cakismasini onlemek icin eski kasayi frenler. */
  pausedByDriveSync?: boolean;
}

export interface UseVaultAutoSyncResult {
  isAutoSyncing: boolean;
  hasDeviceKey: boolean;
  pausedByDriveSync: boolean;
  passphraseRequiredNotice: string | null;
  dismissPassphraseNotice: () => void;
  triggerPullCheck: (force?: boolean) => Promise<void>;
}

/**
 * Cihaz ici disa aktarilamaz CryptoKey ile otomatik arka plan E2EE push (1500ms debounce)
 * ve pull (acilis / visibilitychange / online, min 20sn throttle) hook'u.
 * Ag istegi sirasinda kullanici yeni mutasyon yaparsa (userMutationSeq artarsa) yerel state'i
 * asla korlemesine ezmez; kayipsiz birlestirir veya yerel degisikligi koruyup yeniden push planlar.
 */
export function useVaultAutoSync(options: UseVaultAutoSyncOptions): UseVaultAutoSyncResult {
  const {
    state,
    hydrated,
    userMutationSeq,
    isLocked,
    onSyncedVersion,
    onRemotePulled,
    onRemoteMerged,
    debounceMs = AUTO_PUSH_DEBOUNCE_MS,
    pullThrottleMs = AUTO_PULL_THROTTLE_MS,
    fetchImpl,
    pausedByDriveSync = false,
  } = options;

  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const [hasDeviceKey, setHasDeviceKey] = useState(false);
  const [driveSyncActiveInStorage, setDriveSyncActiveInStorage] = useState<boolean>(() =>
    readDriveAutoSyncEnabled(),
  );
  const effectivePausedByDrive = pausedByDriveSync || driveSyncActiveInStorage;
  const pausedByDriveRef = useRef(effectivePausedByDrive);
  pausedByDriveRef.current = effectivePausedByDrive;
  const [passphraseRequiredNotice, setPassphraseRequiredNotice] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const userMutationSeqRef = useRef(userMutationSeq);
  userMutationSeqRef.current = userMutationSeq;
  const isLockedRef = useRef(isLocked);
  isLockedRef.current = isLocked;
  const onSyncedRef = useRef(onSyncedVersion);
  onSyncedRef.current = onSyncedVersion;
  const onPulledRef = useRef(onRemotePulled);
  onPulledRef.current = onRemotePulled;
  const onMergedRef = useRef(onRemoteMerged);
  onMergedRef.current = onRemoteMerged;

  const deviceKeyRef = useRef<DeviceVaultKeyRecord | null>(null);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHandledMutationRef = useRef<number>(userMutationSeq);
  const lastPullCheckAtRef = useRef<number>(0);
  const inFlightRef = useRef(false);
  const pendingPushAfterFlightRef = useRef(false);
  const initialPullDoneRef = useRef(false);
  const authPausedRef = useRef(false);
  const schedulePushRef = useRef<() => void>(() => {});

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

  const isSyncBlocked = () =>
    isLockedRef.current ||
    pausedByDriveRef.current ||
    readDriveAutoSyncEnabled() ||
    !isAutoSyncEnabled() ||
    authPausedRef.current;

  const scheduleDebouncedPush = useCallback(() => {
    if (isSyncBlocked() || readVaultSyncMeta().lastConflict !== null) {
      return;
    }

    cancelPendingPush();
    pushTimerRef.current = setTimeout(() => {
      pushTimerRef.current = null;
      if (inFlightRef.current) {
        pendingPushAfterFlightRef.current = true;
        return;
      }
      void (async () => {
        if (isSyncBlocked()) return;
        const keyRecord = deviceKeyRef.current ?? (await refreshDeviceKey());
        if (!keyRecord) return;
        if (readVaultSyncMeta().lastConflict !== null) return;
        if (inFlightRef.current) {
          pendingPushAfterFlightRef.current = true;
          return;
        }

        const startedMutationSeq = userMutationSeqRef.current;
        inFlightRef.current = true;
        setIsAutoSyncing(true);
        try {
          const result = await autoPushVaultWithDeviceKey({
            state: stateRef.current,
            keyRecord,
            fetchImpl,
          });
          const mutatedDuringFlight = userMutationSeqRef.current !== startedMutationSeq;
          if (result.status === "synced") {
            if (mutatedDuringFlight) {
              if (result.mergedState && onMergedRef.current) {
                onMergedRef.current(result.mergedState, true, { keepDirty: true });
              } else {
                onSyncedRef.current(result.vaultVersion, result.vaultDeviceId);
              }
              markVaultDirty();
              pendingPushAfterFlightRef.current = true;
            } else if (result.mergedState) {
              onPulledRef.current(result.mergedState);
            } else {
              onSyncedRef.current(result.vaultVersion, result.vaultDeviceId);
            }
            setPassphraseRequiredNotice(null);
          } else if (result.status === "passphrase_required") {
            setPassphraseRequiredNotice(result.message);
          } else if (result.status === "auth_required") {
            authPausedRef.current = true;
            pendingPushAfterFlightRef.current = false;
            setPassphraseRequiredNotice(result.message);
          }
        } catch {
          // Zero-Knowledge veya beklenmedik hata durumunda sessizce koru
        } finally {
          inFlightRef.current = false;
          setIsAutoSyncing(false);
          if (pendingPushAfterFlightRef.current) {
            pendingPushAfterFlightRef.current = false;
            schedulePushRef.current();
          }
        }
      })();
    }, debounceMs);
  }, [cancelPendingPush, debounceMs, fetchImpl, refreshDeviceKey]);

  schedulePushRef.current = scheduleDebouncedPush;

  const triggerPullCheck = useCallback(
    async (force = false) => {
      if (!hydrated || isSyncBlocked() || inFlightRef.current) {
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
      if (inFlightRef.current) {
        return;
      }

      const startedMutationSeq = userMutationSeqRef.current;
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
        const mutatedDuringFlight = userMutationSeqRef.current !== startedMutationSeq;
        if (result.status === "pulled") {
          if (mutatedDuringFlight) {
            if (onMergedRef.current) {
              onMergedRef.current(result.state, true, { keepDirty: true });
            }
            markVaultDirty();
            pendingPushAfterFlightRef.current = true;
          } else {
            onPulledRef.current(result.state);
          }
          setPassphraseRequiredNotice(null);
        } else if (result.status === "passphrase_required") {
          setPassphraseRequiredNotice(result.message);
        } else if (result.status === "auth_required") {
          authPausedRef.current = true;
          pendingPushAfterFlightRef.current = false;
          cancelPendingPush();
          setPassphraseRequiredNotice(result.message);
        }
      } finally {
        inFlightRef.current = false;
        setIsAutoSyncing(false);
        if (pendingPushAfterFlightRef.current) {
          pendingPushAfterFlightRef.current = false;
          schedulePushRef.current();
        }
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
      pendingPushAfterFlightRef.current = false;
      deviceKeyRef.current = null;
      setHasDeviceKey(false);
    };

    const handleDriveMetaChanged = () => {
      const nextPaused = readDriveAutoSyncEnabled();
      setDriveSyncActiveInStorage(nextPaused);
      if (nextPaused) {
        cancelPendingPush();
        pendingPushAfterFlightRef.current = false;
      }
    };

    window.addEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, handleKeyChanged);
    window.addEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
    window.addEventListener(DRIVE_SYNC_META_EVENT, handleDriveMetaChanged);
    return () => {
      window.removeEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, handleKeyChanged);
      window.removeEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
      window.removeEventListener(DRIVE_SYNC_META_EVENT, handleDriveMetaChanged);
      cancelPendingPush();
    };
  }, [cancelPendingPush, refreshDeviceKey]);

  useEffect(() => {
    if (effectivePausedByDrive) {
      cancelPendingPush();
      pendingPushAfterFlightRef.current = false;
    }
  }, [cancelPendingPush, effectivePausedByDrive]);

  // isLocked true oldugunda bekleyen zamanlayiciyi durdur; acildiginda anahtari yeniden yukleyip devam et
  useEffect(() => {
    if (isLocked) {
      cancelPendingPush();
      pendingPushAfterFlightRef.current = false;
      deviceKeyRef.current = null;
      setHasDeviceKey(false);
    } else {
      void refreshDeviceKey().then((keyRecord) => {
        if (
          keyRecord &&
          hydrated &&
          !isLockedRef.current &&
          readVaultSyncMeta().dirty &&
          readVaultSyncMeta().lastConflict === null
        ) {
          scheduleDebouncedPush();
        }
      });
    }
  }, [cancelPendingPush, hydrated, isLocked, refreshDeviceKey, scheduleDebouncedPush]);

  // Auto-Push: kullanici verisi degistiginde 1500ms debounce ile tekil gonderim
  useEffect(() => {
    if (!hydrated || userMutationSeq <= lastHandledMutationRef.current) {
      return;
    }
    lastHandledMutationRef.current = userMutationSeq;
    scheduleDebouncedPush();
  }, [hydrated, scheduleDebouncedPush, userMutationSeq]);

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
    pausedByDriveSync: effectivePausedByDrive,
    passphraseRequiredNotice,
    dismissPassphraseNotice,
    triggerPullCheck,
  };
}
