"use client";

import React, { useEffect, useState } from "react";

/**
 * Tarayici cevrimdisi oldugunda sakin, tek satirlik bilgi gosterir;
 * baglanti geri geldiginde otomatik olarak kapanir.
 */
export function OfflineStatusBanner() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const syncOnline = () => {
      setIsOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    };
    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-status-banner"
      className="kr-tone-gold rounded-md border px-3 py-2 text-xs font-medium"
    >
      Çevrimdışı mod — kayıtlı verilerin gösteriliyor
    </div>
  );
}
