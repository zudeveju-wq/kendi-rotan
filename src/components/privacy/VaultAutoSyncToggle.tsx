"use client";

import React, { useEffect, useState } from "react";
import {
  VAULT_DEVICE_KEY_CHANGED_EVENT,
  hasActiveDeviceVaultKey,
  isAutoSyncEnabled,
  setAutoSyncEnabled,
} from "@/components/privacy/vaultDeviceKeyStore";

export function VaultAutoSyncToggle() {
  const [enabled, setEnabled] = useState(true);
  const [hasKey, setHasKey] = useState(false);

  useEffect(() => {
    let active = true;
    const syncState = () => {
      setEnabled(isAutoSyncEnabled());
      void hasActiveDeviceVaultKey().then((present) => {
        if (active) setHasKey(present);
      });
    };
    syncState();
    window.addEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, syncState);
    return () => {
      active = false;
      window.removeEventListener(VAULT_DEVICE_KEY_CHANGED_EVENT, syncState);
    };
  }, []);

  const handleToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.checked;
    setEnabled(next);
    setAutoSyncEnabled(next);
  };

  return (
    <div
      data-testid="vault-autosync-toggle-section"
      className="flex items-start justify-between gap-3 rounded-lg border p-3"
      style={{
        backgroundColor: "var(--bg-surface-2)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <label
          htmlFor="vault-autosync-checkbox"
          className="flex min-h-[48px] cursor-pointer items-center gap-2 text-xs font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          <input
            id="vault-autosync-checkbox"
            data-testid="vault-autosync-checkbox"
            type="checkbox"
            checked={enabled}
            onChange={handleToggle}
            className="h-5 w-5 shrink-0 rounded border-slate-300"
          />
          <span>Bu cihazda otomatik senkron açık</span>
        </label>
        <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
          {enabled
            ? hasKey
              ? "Aktif: Dışa aktarılamaz cihaz anahtarı (IndexedDB) ile değişiklikler sessizce şifrelenip senkronize edilir."
              : "Kasa kilidini açtığınızda veya yeni kasa oluşturduğunuzda bu cihazda otomatik E2EE senkron başlar."
            : "Kapalı: Cihaz içi anahtar temizlendi; yalnızca manuel senkronizasyon yapılır."}
        </p>
      </div>
    </div>
  );
}
