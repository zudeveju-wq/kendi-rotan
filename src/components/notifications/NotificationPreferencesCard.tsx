"use client";

import React, { useEffect, useState } from "react";
import {
  ANDROID_NOTIFICATION_PERMISSION_EVENT,
  detectAnonymousPlatform,
  hasAndroidNotificationBridge,
  normalizePermissionState,
  publishAndroidNotificationPreferences,
  readPlatformNotificationPermissionStatus,
  reportAnonymousStat,
  requestPlatformNotificationPermission,
  type NotificationPermissionState,
} from "./androidNotificationBridge";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  loadNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferences,
} from "./notificationPreferences";

export interface NotificationPreferencesCardProps {
  isAndroidApp?: boolean;
}

const PERMISSION_LABELS: Record<NotificationPermissionState, string> = {
  granted: "İzin Verildi",
  denied: "Engellendi",
  prompt: "İzin Bekleniyor",
  unsupported: "Tarayıcıda Desteklenmiyor",
};

export function NotificationPreferencesCard({
  isAndroidApp = false,
}: NotificationPreferencesCardProps) {
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [hydrated, setHydrated] = useState(false);
  const [permission, setPermission] = useState<NotificationPermissionState>("prompt");
  const [bridgeAvailable, setBridgeAvailable] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadNotificationPreferences();
    setPrefs(loaded);
    setBridgeAvailable(hasAndroidNotificationBridge());
    setPermission(readPlatformNotificationPermissionStatus());
    setHydrated(true);
    publishAndroidNotificationPreferences(loaded);

    const handleAndroidPermissionEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ status?: string }>).detail;
      const nextStatus = normalizePermissionState(detail?.status);
      setPermission(nextStatus);
      if (nextStatus === "granted") {
        setStatusMsg("Bildirim izni verildi. Hatırlatmalar cihazınızda yerel olarak planlanacak.");
      } else if (nextStatus === "denied") {
        setStatusMsg("Bildirim izni reddedildi. Cihaz ayarlarından istediğiniz zaman açabilirsiniz.");
      }
    };
    window.addEventListener(ANDROID_NOTIFICATION_PERMISSION_EVENT, handleAndroidPermissionEvent);
    return () => {
      window.removeEventListener(
        ANDROID_NOTIFICATION_PERMISSION_EVENT,
        handleAndroidPermissionEvent,
      );
    };
  }, []);

  const persistPreferences = (
    next: NotificationPreferences,
    options?: { reportOptEvent?: "notification_opt_in" | "notification_opt_out" },
  ) => {
    const saved = saveNotificationPreferences(next);
    setPrefs(saved);
    const syncedToAndroid = publishAndroidNotificationPreferences(saved);
    setStatusMsg(
      syncedToAndroid
        ? "Bildirim tercihleri kaydedildi ve Android zamanlayıcısına aktarıldı."
        : "Bildirim tercihleri bu cihaza kaydedildi.",
    );

    if (saved.anonymousStatsOptIn && options?.reportOptEvent) {
      void reportAnonymousStat(options.reportOptEvent, detectAnonymousPlatform(isAndroidApp));
    }
  };

  const handleMasterToggle = (checked: boolean) => {
    const next: NotificationPreferences = {
      ...prefs,
      enabled: checked,
      dailyReminderEnabled: checked && !prefs.dailyReminderEnabled && !prefs.monthlySummaryEnabled && !prefs.besReminderEnabled
        ? true
        : prefs.dailyReminderEnabled,
    };
    persistPreferences(next, {
      reportOptEvent: checked ? "notification_opt_in" : "notification_opt_out",
    });
  };

  const handleRequestPermission = async () => {
    const nextStatus = await requestPlatformNotificationPermission();
    setPermission(nextStatus);
    if (nextStatus === "granted") {
      setStatusMsg("Bildirim izni verildi. Hatırlatmalar cihazınızda yerel olarak planlanacak.");
    } else if (nextStatus === "denied") {
      setStatusMsg("Bildirim izni reddedildi. Cihaz ayarlarından istediğiniz zaman açabilirsiniz.");
    }
  };

  const subControlsDisabled = !hydrated || !prefs.enabled;

  return (
    <section
      aria-label="Bildirim Tercihleri ve Anonim İstatistikler"
      data-testid="notification-preferences-card"
      className="kr-card p-4 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900">
            Bildirim Tercihleri &amp; Anonim İstatistikler
          </h2>
          <p className="text-xs text-slate-600">
            Hatırlatmalar cihazınızda yerel olarak planlanır (Zero-Knowledge). Finansal tutarlar
            bildirimlere veya sunucuya asla gönderilmez.
          </p>
        </div>
        <span
          data-testid="notif-permission-badge"
          className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700"
        >
          {bridgeAvailable || isAndroidApp ? "Android · " : ""}
          {PERMISSION_LABELS[permission]}
        </span>
      </div>

      {permission !== "granted" && permission !== "unsupported" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs text-slate-700">
            {permission === "denied"
              ? "Cihaz bildirim izni kapalı. Hatırlatmalar için sistem ayarlarından izin verebilirsiniz."
              : "Yerel hatırlatmaların zamanında ulaşması için bildirim izni verebilirsiniz."}
          </p>
          <button
            type="button"
            data-testid="notif-request-permission-btn"
            onClick={() => void handleRequestPermission()}
            className="kr-touch-target rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            Bildirim İznini İste
          </button>
        </div>
      ) : null}

      <div
        className="rounded-lg border p-3 space-y-3"
        style={{
          backgroundColor: "var(--bg-surface-2)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <label
          htmlFor="notif-master-toggle"
          className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-xs font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          <input
            id="notif-master-toggle"
            data-testid="notif-master-toggle"
            type="checkbox"
            checked={prefs.enabled}
            onChange={(e) => handleMasterToggle(e.target.checked)}
            className="h-5 w-5 shrink-0 rounded border-slate-300"
          />
          <span>Yerel hatırlatma bildirimlerini etkinleştir</span>
        </label>

        <div className={`space-y-2.5 pl-1 ${subControlsDisabled ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="notif-daily-toggle"
              className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs"
              style={{ color: "var(--text-primary)" }}
            >
              <input
                id="notif-daily-toggle"
                data-testid="notif-daily-toggle"
                type="checkbox"
                disabled={subControlsDisabled}
                checked={prefs.dailyReminderEnabled}
                onChange={(e) =>
                  persistPreferences({ ...prefs, dailyReminderEnabled: e.target.checked })
                }
                className="h-4 w-4 shrink-0 rounded border-slate-300"
              />
              <span>Günlük gelir/gider girişi hatırlatması</span>
            </label>
            <input
              aria-label="Günlük hatırlatma saati"
              data-testid="notif-daily-time"
              type="time"
              disabled={subControlsDisabled || !prefs.dailyReminderEnabled}
              value={prefs.dailyReminderTime}
              onChange={(e) =>
                persistPreferences({ ...prefs, dailyReminderTime: e.target.value })
              }
              className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900"
            />
          </div>

          <label
            htmlFor="notif-monthly-toggle"
            className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs"
            style={{ color: "var(--text-primary)" }}
          >
            <input
              id="notif-monthly-toggle"
              data-testid="notif-monthly-toggle"
              type="checkbox"
              disabled={subControlsDisabled}
              checked={prefs.monthlySummaryEnabled}
              onChange={(e) =>
                persistPreferences({ ...prefs, monthlySummaryEnabled: e.target.checked })
              }
              className="h-4 w-4 shrink-0 rounded border-slate-300"
            />
            <span>Ay sonu tasarruf ve bütçe değerlendirme hatırlatması</span>
          </label>

          <label
            htmlFor="notif-bes-toggle"
            className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs"
            style={{ color: "var(--text-primary)" }}
          >
            <input
              id="notif-bes-toggle"
              data-testid="notif-bes-toggle"
              type="checkbox"
              disabled={subControlsDisabled}
              checked={prefs.besReminderEnabled}
              onChange={(e) =>
                persistPreferences({ ...prefs, besReminderEnabled: e.target.checked })
              }
              className="h-4 w-4 shrink-0 rounded border-slate-300"
            />
            <span>BES düzenli ödeme ve valör/blokaj kontrol hatırlatması</span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label
              htmlFor="notif-quiet-toggle"
              className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs"
              style={{ color: "var(--text-primary)" }}
            >
              <input
                id="notif-quiet-toggle"
                data-testid="notif-quiet-toggle"
                type="checkbox"
                disabled={subControlsDisabled}
                checked={prefs.quietHoursEnabled}
                onChange={(e) =>
                  persistPreferences({ ...prefs, quietHoursEnabled: e.target.checked })
                }
                className="h-4 w-4 shrink-0 rounded border-slate-300"
              />
              <span>Sessiz saatler (bu aralıkta bildirim gönderme)</span>
            </label>
            <div className="flex items-center gap-1.5">
              <input
                aria-label="Sessiz saat başlangıcı"
                data-testid="notif-quiet-start"
                type="time"
                disabled={subControlsDisabled || !prefs.quietHoursEnabled}
                value={prefs.quietHoursStart}
                onChange={(e) =>
                  persistPreferences({ ...prefs, quietHoursStart: e.target.value })
                }
                className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900"
              />
              <span className="text-xs text-slate-500">–</span>
              <input
                aria-label="Sessiz saat bitişi"
                data-testid="notif-quiet-end"
                type="time"
                disabled={subControlsDisabled || !prefs.quietHoursEnabled}
                value={prefs.quietHoursEnd}
                onChange={(e) =>
                  persistPreferences({ ...prefs, quietHoursEnd: e.target.value })
                }
                className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900"
              />
            </div>
          </div>
        </div>
      </div>

      <div
        className="rounded-lg border p-3 space-y-1.5"
        style={{
          backgroundColor: "var(--bg-surface-2)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <label
          htmlFor="anon-stats-toggle"
          className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-xs font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          <input
            id="anon-stats-toggle"
            data-testid="anon-stats-toggle"
            type="checkbox"
            checked={prefs.anonymousStatsOptIn}
            onChange={(e) =>
              persistPreferences({ ...prefs, anonymousStatsOptIn: e.target.checked })
            }
            className="h-5 w-5 shrink-0 rounded border-slate-300"
          />
          <span>Anonim günlük kullanım sayaçlarına katkı ver (isteğe bağlı)</span>
        </label>
        <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
          Açık olduğunda yalnızca kimliksiz günlük toplam sayaçlar (platform türü ve genel özellik
          sayacı) kaydedilir. Cihaz ID, IP adresi, portföy sembolü veya finansal tutar asla
          toplanmaz.
        </p>
      </div>

      {statusMsg ? (
        <p role="status" data-testid="notif-status-msg" className="kr-alert-info text-xs font-medium">
          {statusMsg}
        </p>
      ) : null}
    </section>
  );
}
