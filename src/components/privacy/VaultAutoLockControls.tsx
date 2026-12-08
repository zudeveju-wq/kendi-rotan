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
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { tr } from "@/content/tr";

export interface VaultAutoLockBannerProps {
  onDismiss: () => void;
  onUnlock?: () => void;
}

/**
 * Otomatik veya manuel gizlilik kilidi sonrası görünen sakin bildirim şeridi.
 * Kullanıcı tek dokunuşla tutarları tekrar gösterebilir.
 */
export function VaultAutoLockBanner({ onDismiss, onUnlock }: VaultAutoLockBannerProps) {
  const { setPrivacyMode } = usePrivacy();

  const handleShowAmounts = () => {
    if (onUnlock) {
      onUnlock();
      return;
    }
    setPrivacyMode(false);
    onDismiss();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="vault-autolock-banner"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium"
      style={{
        backgroundColor: "var(--bg-surface-1)",
        borderColor: "var(--accent-primary)",
        color: "var(--text-primary)",
      }}
    >
      <span>{tr.privacy.lockedBanner}</span>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={handleShowAmounts}
          aria-label="Tutarları tekrar göster"
          data-testid="vault-autolock-show-btn"
          className="kr-btn-primary kr-touch-btn shrink-0 px-3 text-xs font-semibold"
        >
          {tr.privacy.unlockAmountsButton}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={tr.privacy.dismissLockBannerAria}
          data-testid="vault-autolock-banner-dismiss"
          className="kr-btn-secondary kr-touch-btn shrink-0 px-3 text-xs font-semibold"
        >
          {tr.common.close}
        </button>
      </div>
    </div>
  );
}

export interface VaultAutoLockSectionProps {
  onManualLock?: () => void;
}

const OPTION_LABELS: Array<{ value: VaultAutoLockMinutes; label: string }> = [
  { value: 5, label: "5 dk" },
  { value: 15, label: "15 dk (Varsayılan)" },
  { value: 30, label: "30 dk" },
  { value: 0, label: "Kapalı" },
];

/**
 * Ayarlar içindeki Otomatik Gizlilik Kilidi süresi seçici ve tek tıkla tutar gizleme düğmesi.
 * Oturumu, yerel veriyi veya kasa anahtarını ASLA silmez.
 */
export function VaultAutoLockSection({ onManualLock }: VaultAutoLockSectionProps) {
  const { setPrivacyMode } = usePrivacy();
  const { showToast } = useActionToast();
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
    showToast(
      parsed === 0
        ? "Otomatik gizlilik kilidi kapatıldı."
        : `Otomatik gizlilik kilidi ${parsed} dakika olarak ayarlandı.`,
      "info",
    );
  };

  const handleLockNow = () => {
    setPrivacyMode(true);
    onManualLock?.();
    dispatchVaultLockedEvent("manual");
    showToast("Tutarlar gizlendi. Oturumunuz ve verileriniz korundu.", "info");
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
          {tr.privacy.autoLockTitle}
        </label>
        <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
          {tr.privacy.autoLockHint}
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
        {tr.privacy.lockNowButton}
      </button>
    </div>
  );
}
