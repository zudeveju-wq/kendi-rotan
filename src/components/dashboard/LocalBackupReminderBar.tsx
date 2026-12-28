"use client";

import React, { useEffect, useState } from "react";
import {
  BACKUP_REMINDER_MIN_RECORDS,
  LOCAL_BACKUP_STATE_EVENT,
  isBackupReminderSnoozed,
  readOnboardingDismissed,
  snoozeBackupReminder,
} from "@/components/backup/localBackupState";

export interface LocalBackupReminderBarProps {
  hydrated?: boolean;
  pricesReady?: boolean;
  recordCount: number;
  hasBackup: boolean;
  hasCompetingAlert: boolean;
  onOpenBackupSettings: () => void;
}

/**
 * Yalnız bu cihazda en az 3 aktif kaydı olup yedeği bulunmayan ve ilk açılış
 * kartını gizlemiş kullanıcıya sakin, 7 gün susturulabilir yedek hatırlatması.
 */
export function LocalBackupReminderBar({
  hydrated = true,
  pricesReady = true,
  recordCount,
  hasBackup,
  hasCompetingAlert,
  onOpenBackupSettings,
}: LocalBackupReminderBarProps) {
  const [ready, setReady] = useState(false);
  const [dismissedOnboarding, setDismissedOnboarding] = useState(false);
  const [snoozed, setSnoozed] = useState(false);

  useEffect(() => {
    const sync = () => {
      setDismissedOnboarding(readOnboardingDismissed());
      setSnoozed(isBackupReminderSnoozed());
    };
    sync();
    setReady(true);
    window.addEventListener(LOCAL_BACKUP_STATE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(LOCAL_BACKUP_STATE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (
    !hydrated ||
    !pricesReady ||
    !ready ||
    hasCompetingAlert ||
    hasBackup ||
    !dismissedOnboarding ||
    snoozed ||
    recordCount < BACKUP_REMINDER_MIN_RECORDS
  ) {
    return null;
  }

  return (
    <div
      role="status"
      aria-label="Yerel yedek hatırlatması"
      data-testid="local-backup-reminder-bar"
      className="kr-card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 w-full space-y-0.5 sm:flex-1">
        <p className="text-xs font-semibold text-slate-900">
          Kayıtlarınız yalnız bu cihazda
        </p>
        <p className="text-[11px] text-slate-600">
          Tarayıcı verisi silinirse veya cihaz değişirse kaybolur. Bir dakikada yedekleyebilirsiniz.
        </p>
      </div>
      <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
        <button
          type="button"
          onClick={onOpenBackupSettings}
          data-testid="local-backup-reminder-action-btn"
          className="kr-btn-primary kr-touch-btn min-h-[48px] flex-1 whitespace-nowrap px-4 py-2 text-xs font-semibold sm:flex-none"
        >
          Yedekle
        </button>
        <button
          type="button"
          onClick={() => {
            snoozeBackupReminder();
            setSnoozed(true);
          }}
          data-testid="local-backup-reminder-snooze-btn"
          className="kr-btn-secondary kr-touch-btn min-h-[48px] flex-1 whitespace-nowrap px-3 py-2 text-xs font-semibold sm:flex-none"
        >
          Daha sonra
        </button>
      </div>
    </div>
  );
}
