"use client";

import React from "react";
import { STORAGE_PROTECTION_BANNER_MESSAGE } from "./storageCorruptionGuard";

export interface StorageProtectionBannerProps {
  onOpenBackupSettings: () => void;
}

/**
 * Okunamayan yerel kayıt tespit edildiğinde koruma kilidinin açık olduğunu
 * sakin, kalıcı ve taşmasız bir şerit ile bildirir.
 */
export function StorageProtectionBanner({
  onOpenBackupSettings,
}: StorageProtectionBannerProps) {
  return (
    <section
      role="alert"
      aria-label="Veri koruma kilidi uyarısı"
      data-testid="storage-protection-banner"
      className="kr-card flex flex-col gap-2.5 border p-3 sm:flex-row sm:items-center sm:justify-between"
      style={{
        backgroundColor: "var(--gold-soft)",
        borderColor: "var(--warning)",
      }}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="break-words text-sm font-semibold text-slate-900">
          Kayıtlı verileriniz korunuyor
        </p>
        <p className="break-words text-xs text-slate-700">
          {STORAGE_PROTECTION_BANNER_MESSAGE}
        </p>
      </div>
      <button
        type="button"
        data-testid="storage-protection-backup-btn"
        onClick={onOpenBackupSettings}
        className="kr-btn-secondary kr-touch-btn min-h-[48px] shrink-0 whitespace-nowrap px-3 text-xs font-semibold sm:text-sm"
      >
        Yedekleme ve Sıfırlama
      </button>
    </section>
  );
}
