"use client";

import React, { useEffect, useState } from "react";
import type { VaultConflictInfo } from "@/components/privacy/VaultConflictBanner";
import {
  VAULT_SYNC_META_EVENT,
  readVaultOutbox,
  readVaultSyncMeta,
  type QueuedVaultSyncItem,
} from "@/components/privacy/vaultOfflineQueue";

/**
 * Kasa paneli icin cevrimdisi kuyruk, ag durumu ve 409 cakisma bilgisini
 * VAULT_SYNC_META_EVENT + online/offline olaylariyla canli takip eder.
 */
export function useVaultSheetSyncMeta(
  onConflictChange: (conflict: VaultConflictInfo | null) => void,
) {
  const [queuedItem, setQueuedItem] = useState<QueuedVaultSyncItem | null>(null);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const sync = () => {
      const items = readVaultOutbox();
      setQueuedItem(items.length > 0 ? items[items.length - 1]! : null);
      onConflictChange(readVaultSyncMeta().lastConflict);
      setIsOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    };
    sync();
    window.addEventListener(VAULT_SYNC_META_EVENT, sync);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener(VAULT_SYNC_META_EVENT, sync);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, [onConflictChange]);

  return { queuedItem, setQueuedItem, isOnline };
}

export interface VaultOfflineQueueBannerProps {
  item: QueuedVaultSyncItem;
  isOnline: boolean;
  busy: boolean;
  flushing: boolean;
  onFlushNow: () => void;
  onClearQueue: () => void;
}

/**
 * Cevrimdisi kuyrukta bekleyen Zero-Knowledge sifreli zarfi gosteren sakin bilgi seridi.
 */
export function VaultOfflineQueueBanner({
  item,
  isOnline,
  busy,
  flushing,
  onFlushNow,
  onClearQueue,
}: VaultOfflineQueueBannerProps) {
  return (
    <div
      role="status"
      data-testid="vault-offline-queue-banner"
      className="rounded-lg border kr-tone-gold p-3 space-y-2"
    >
      <p className="text-sm font-semibold">
        {isOnline
          ? `Çevrimdışı Kuyrukta Bekleyen Şifreli Kasa (${item.vaultTag})`
          : `Çevrimdışı · Kasa Kuyruğa Alındı (${item.vaultTag})`}
      </p>
      <p className="text-xs text-slate-800">
        {isOnline
          ? "Cihazınızda şifrelenmiş bir kasa zarfı gönderilmeyi bekliyor. İsterseniz şimdi sunucuya gönderebilir veya kuyruktan çıkarabilirsiniz."
          : "İnternet bağlantısı geri geldiğinde yalnızca şifreli kasa zarfınız otomatik olarak sunucuya gönderilecektir."}
      </p>
      <div className="flex flex-wrap gap-2">
        {isOnline ? (
          <button
            type="button"
            onClick={onFlushNow}
            disabled={busy}
            data-testid="vault-flush-queue-btn"
            className="kr-btn-primary text-xs"
          >
            {flushing ? "Gönderiliyor..." : "Kuyruğu Şimdi Gönder"}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onClearQueue}
          disabled={busy}
          data-testid="vault-clear-queue-btn"
          className="kr-touch-btn rounded-md border px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          Kuyruğu İptal Et
        </button>
      </div>
    </div>
  );
}
