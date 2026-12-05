"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeCrossTabMessages } from "@/components/dashboard/crossTabSync";
import {
  VAULT_SYNC_META_EVENT,
  flushQueuedVaultSync,
  readVaultOutbox,
  readVaultSyncMeta,
  type QueuedVaultSyncItem,
  type VaultSyncMeta,
} from "@/components/privacy/vaultOfflineQueue";

export interface UseVaultSyncStatusOptions {
  onSyncedVersion?: (nextVersion: number, vaultDeviceId?: string) => void;
}

export interface UseVaultSyncStatusResult {
  isOnline: boolean;
  isSyncing: boolean;
  outbox: QueuedVaultSyncItem[];
  meta: VaultSyncMeta;
  triggerFlush: () => Promise<void>;
}

/**
 * Bulut senkron durumunu, cevrimdisi kuyrugu ve otomatik yeniden gonderim
 * (ilk acilis + online olayi) akisini yonetir.
 */
export function useVaultSyncStatus(
  options: UseVaultSyncStatusOptions = {},
): UseVaultSyncStatusResult {
  const { onSyncedVersion } = options;
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [outbox, setOutbox] = useState<QueuedVaultSyncItem[]>([]);
  const [meta, setMeta] = useState<VaultSyncMeta>({
    dirty: false,
    lastSyncedAtIso: null,
    lastConflict: null,
  });

  const flushingRef = useRef(false);
  const onSyncedRef = useRef(onSyncedVersion);
  onSyncedRef.current = onSyncedVersion;

  const refreshFromStorage = useCallback(() => {
    setOutbox(readVaultOutbox());
    setMeta(readVaultSyncMeta());
  }, []);

  const triggerFlush = useCallback(async () => {
    if (flushingRef.current) {
      return;
    }
    const pending = readVaultOutbox();
    if (pending.length === 0) {
      refreshFromStorage();
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setIsOnline(false);
      refreshFromStorage();
      return;
    }
    flushingRef.current = true;
    setIsSyncing(true);
    try {
      const result = await flushQueuedVaultSync();
      if (result.status === "synced") {
        onSyncedRef.current?.(result.vaultVersion, result.vaultDeviceId);
      }
    } catch {
      // Hata durumunda kuyruk korunur; UI durumu depodan yenilenir.
    } finally {
      flushingRef.current = false;
      setIsSyncing(false);
      refreshFromStorage();
    }
  }, [refreshFromStorage]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onlineNow = typeof navigator === "undefined" ? true : navigator.onLine !== false;
    setIsOnline(onlineNow);
    refreshFromStorage();

    if (onlineNow && readVaultOutbox().length > 0) {
      void triggerFlush();
    }

    const handleOnline = () => {
      setIsOnline(true);
      void triggerFlush();
    };
    const handleOffline = () => {
      setIsOnline(false);
      refreshFromStorage();
    };
    const handleMetaEvent = () => {
      refreshFromStorage();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(VAULT_SYNC_META_EVENT, handleMetaEvent);
    const unsubscribeCrossTab = subscribeCrossTabMessages((message) => {
      if (message.type === "VAULT_META_UPDATED" || message.type === "STATE_UPDATED") {
        refreshFromStorage();
      }
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(VAULT_SYNC_META_EVENT, handleMetaEvent);
      unsubscribeCrossTab();
    };
  }, [refreshFromStorage, triggerFlush]);

  return {
    isOnline,
    isSyncing,
    outbox,
    meta,
    triggerFlush,
  };
}
