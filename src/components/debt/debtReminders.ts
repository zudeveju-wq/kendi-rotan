"use client";

import {
  buildDebtIcsCalendar,
  daysUntilDebtDue,
  type DebtRecord,
} from "@/core/finance";
import { hasAndroidNotificationBridge } from "@/components/notifications/androidNotificationBridge";

export const DEBT_REMINDER_ENABLED_KEY = "kendi_rotan_debt_reminders_enabled_v1";
export const DEBT_REMINDER_LAST_DATE_KEY = "kendi_rotan_debt_reminders_last_date_v1";

export function isDebtLocalReminderEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEBT_REMINDER_ENABLED_KEY) === "true";
  } catch {
    return false;
  }
}

export function setDebtLocalReminderEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEBT_REMINDER_ENABLED_KEY, enabled ? "true" : "false");
  } catch {
    // Depolama kotasi/ozel mod hatasi arayuzu kirmaz
  }
}

/**
 * Opsiyonel yerel tarayıcı hatırlatıcısı (varsayılan kapalı, günde en fazla 1 kez).
 * Kilit ekranı gizliliği için bildirim metninde ASLA parasal tutar yer almaz.
 */
export function maybeSendCalmDebtReminder(
  debts: ReadonlyArray<DebtRecord>,
  asOfIsoDate: string,
): boolean {
  if (typeof window === "undefined" || !isDebtLocalReminderEnabled()) return false;
  try {
    if (window.localStorage.getItem(DEBT_REMINDER_LAST_DATE_KEY) === asOfIsoDate) {
      return false;
    }
  } catch {
    return false;
  }

  const upcomingCount = debts.filter((debt) => {
    if (debt.status !== "active" || debt.deletedAt || (!debt.dueDay && !debt.firstDueDate)) return false;
    try {
      const days = daysUntilDebtDue(debt, asOfIsoDate);
      return days !== null && days >= 0 && days <= 3;
    } catch {
      return false;
    }
  }).length;

  if (upcomingCount === 0) return false;
  const body =
    upcomingCount === 1
      ? "Önümüzdeki 3 gün içinde 1 planlı ödemeniz var."
      : `Önümüzdeki 3 gün içinde ${upcomingCount} planlı ödemeniz var.`;

  if (hasAndroidNotificationBridge()) {
    try {
      window.localStorage.setItem(DEBT_REMINDER_LAST_DATE_KEY, asOfIsoDate);
    } catch {
      // yoksay
    }
    return true;
  }

  if ("Notification" in window && window.Notification.permission === "granted") {
    try {
      new window.Notification("Kendi Rotan — Ödeme Hatırlatması", { body });
      window.localStorage.setItem(DEBT_REMINDER_LAST_DATE_KEY, asOfIsoDate);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function buildIcsFilename(debts: DebtRecord | ReadonlyArray<DebtRecord>): string {
  if (!Array.isArray(debts)) {
    const single = debts as DebtRecord;
    const slug = single.title
      .toLocaleLowerCase("tr-TR")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 28);
    return `kendi-rotan-odeme-${slug || "borc"}.ics`;
  }
  return "kendi-rotan-odeme-takvimi.ics";
}

/**
 * RFC 5545 .ics dosyasını Web Share API veya gecikmeli URL.revokeObjectURL ile indirir/paylaşır.
 */
export async function exportDebtIcsCalendar(
  debts: DebtRecord | ReadonlyArray<DebtRecord>,
  asOfIsoDate: string,
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const icsContent = buildDebtIcsCalendar(debts, { asOfIsoDate });
  const fileName = buildIcsFilename(debts);
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });

  try {
    if (typeof File === "function" && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      const file = new File([blob], fileName, { type: "text/calendar;charset=utf-8" });
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "Ödeme Hatırlatıcısı" });
        return true;
      }
    }
  } catch {
    // Paylaşım iptal edilirse indirmeye düşmeden sessizce dön
  }

  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
