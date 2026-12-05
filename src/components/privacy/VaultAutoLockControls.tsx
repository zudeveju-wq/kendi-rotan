"use client";

import React, { useEffect, useState } from "react";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  DEFAULT_VAULT_AUTOLOCK_MINUTES,
  VAULT_AUTOLOCK_PREF_EVENT,
  dispatchVaultAutoLockPrefEvent,
  dispatchVaultLockedEvent,
  isVaultAutoLockMinutes,
  readVaultAutoLockMinutes,
  writeVaultAutoLockMinutes,
  type VaultAutoLockMinutes,
} from "@/components/privacy/vaultAutoLock";
import { clearDeviceVaultKey } from "@/components/privacy/vaultDeviceKeyStore";
import { clearSessionVaultKey } from "@/components/privacy/vaultRecoveryHelpers";

export interface VaultAutoLockBannerProps {
  onDismiss: () => void;
}

/**
 * Otomatik veya manuel kasa kilidi sonrasi gorunen sakin bildirim seridi.
 */
export function VaultAutoLockBanner({ onDismiss }: VaultAutoLockBannerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="vault-autolock-banner"
      className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs font-medium"
      style={{
        backgroundColor: "var(--bg-surface-1)",
        borderColor: "var(--accent-primary)",
        color: "var(--text-primary)",
      }}
    >
      <span>Güvenlik için kasa oturumu kilitlendi ve tutarlar gizlendi.</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Kilit bildirimini kapat"
        data-testid="vault-autolock-banner-dismiss"
        className="kr-touch-btn shrink-0 rounded-md border px-3 text-xs font-semibold"
        style={{
          minWidth: "48px",
          minHeight: "48px",
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--bg-surface-2)",
          color: "var(--text-primary)",
        }}
      >
        Tamam
      </button>
    </div>
  );
}

export interface VaultAutoLockSectionProps {
  onManualLock: () => void;
}

const OPTION_LABELS: Array<{ value: VaultAutoLockMinutes; label: string }> = [
  { value: 5, label: "5 dk" },
  { value: 15, label: "15 dk (Varsayılan)" },
  { value: 30, label: "30 dk" },
  { value: 0, label: "Kapalı" },
];

/**
 * PrivacyAndBackupSheet icindeki Otomatik Kasa Kilidi suresi secici ve manuel kilitleme dugmesi.
 */
export function VaultAutoLockSection({ onManualLock }: VaultAutoLockSectionProps) {
  const { setPrivacyMode } = usePrivacy();
  const [minutes, setMinutes] = useState<VaultAutoLockMinutes>(DEFAULT_VAULT_AUTOLOCK_MINUTES);

  useEffect(() => {
    setMinutes(readVaultAutoLockMinutes());
    const onPrefChange = (event: Event) => {
      const next = (event as CustomEvent<VaultAutoLockMinutes>).detail;
      if (typeof next === "number" && isVaultAutoLockMinutes(next)) {
        setMinutes(next);
      }
    };
    window.addEventListener(VAULT_AUTOLOCK_PREF_EVENT, onPrefChange);
    return () => {
      window.removeEventListener(VAULT_AUTOLOCK_PREF_EVENT, onPrefChange);
    };
  }, []);

  const handleSelectChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const parsed = Number(event.target.value);
    if (!Number.isInteger(parsed) || !isVaultAutoLockMinutes(parsed)) {
      return;
    }
    setMinutes(parsed);
    writeVaultAutoLockMinutes(parsed);
    dispatchVaultAutoLockPrefEvent(parsed);
  };

  const handleLockNow = () => {
    clearSessionVaultKey();
    void clearDeviceVaultKey();
    setPrivacyMode(true);
    onManualLock();
    dispatchVaultLockedEvent("manual");
  };

  return (
    <div
      data-testid="vault-autolock-section"
      className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-end sm:justify-between"
      style={{
        backgroundColor: "var(--bg-surface-2)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <label
          htmlFor="vault-autolock-select"
          className="block text-xs font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          Otomatik Kasa Kilidi
        </label>
        <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
          Belirlenen süre boyunca işlem yapılmazsa veya sekme arka planda kalırsa geçici kasa
          anahtarı temizlenir ve tutarlar gizlenir.
        </p>
        <select
          id="vault-autolock-select"
          data-testid="vault-autolock-select"
          value={minutes}
          onChange={handleSelectChange}
          className="input-field mt-1 min-h-[48px] w-full sm:max-w-[220px]"
        >
          {OPTION_LABELS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        onClick={handleLockNow}
        data-testid="vault-lock-now-btn"
        className="kr-touch-btn shrink-0 rounded-md border px-3 py-2 text-xs font-semibold"
        style={{
          borderColor: "var(--accent-primary)",
          backgroundColor: "var(--bg-surface-1)",
          color: "var(--text-primary)",
        }}
      >
        Kasayı Şimdi Kilitle
      </button>
    </div>
  );
}
