"use client";

import type { AnonymousStatEventType, AnonymousStatPlatform } from "@/core/db/anonymousStatsRepository";
import {
  sanitizeNotificationPreferences,
  type NotificationPreferences,
} from "./notificationPreferences";

export const ANDROID_NOTIFICATION_PERMISSION_EVENT = "kendi-rotan-android-notification-permission";

export type NotificationPermissionState = "granted" | "denied" | "prompt" | "unsupported";

export interface AndroidNotificationPreferencesPayload {
  version: 1;
  enabled: boolean;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string;
  monthlySummaryEnabled: boolean;
  besReminderEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
}

interface KendiRotanAndroidNotificationBridge {
  updateNotificationPreferences?: (jsonPayload: string) => void;
  requestNotificationPermission?: () => void;
  getNotificationPermissionStatus?: () => string;
}

interface WindowWithNotificationBridge extends Window {
  KendiRotanAndroid?: KendiRotanAndroidNotificationBridge;
}

function getAndroidBridge(): KendiRotanAndroidNotificationBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  return (window as WindowWithNotificationBridge).KendiRotanAndroid;
}

export function hasAndroidNotificationBridge(): boolean {
  const bridge = getAndroidBridge();
  return typeof bridge?.updateNotificationPreferences === "function";
}

/**
 * Android WorkManager yerel bildirim zamanlayıcısı için sıfır PII, sıfır finansal tutar içeren
 * sadeleştirilmiş tercih yükünü üretir.
 */
export function buildAndroidNotificationPayload(
  prefs: NotificationPreferences,
): AndroidNotificationPreferencesPayload {
  const clean = sanitizeNotificationPreferences(prefs);
  return {
    version: 1,
    enabled: clean.enabled,
    dailyReminderEnabled: clean.enabled && clean.dailyReminderEnabled,
    dailyReminderTime: clean.dailyReminderTime,
    monthlySummaryEnabled: clean.enabled && clean.monthlySummaryEnabled,
    besReminderEnabled: clean.enabled && clean.besReminderEnabled,
    quietHoursEnabled: clean.quietHoursEnabled,
    quietHoursStart: clean.quietHoursStart,
    quietHoursEnd: clean.quietHoursEnd,
  };
}

/**
 * Android WebView JavascriptInterface köprüsü mevcutsa bildirim tercihlerini JSON olarak iletir.
 */
export function publishAndroidNotificationPreferences(prefs: NotificationPreferences): boolean {
  const bridge = getAndroidBridge();
  if (typeof bridge?.updateNotificationPreferences !== "function") {
    return false;
  }
  try {
    const payload = buildAndroidNotificationPayload(prefs);
    bridge.updateNotificationPreferences(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function normalizePermissionState(raw: unknown): NotificationPermissionState {
  if (raw === "granted") return "granted";
  if (raw === "denied") return "denied";
  if (raw === "default" || raw === "prompt") return "prompt";
  return "unsupported";
}

export function readPlatformNotificationPermissionStatus(): NotificationPermissionState {
  const bridge = getAndroidBridge();
  if (typeof bridge?.getNotificationPermissionStatus === "function") {
    try {
      return normalizePermissionState(bridge.getNotificationPermissionStatus());
    } catch {
      return "prompt";
    }
  }
  if (typeof window !== "undefined" && "Notification" in window) {
    return normalizePermissionState(window.Notification.permission);
  }
  return "unsupported";
}

export async function requestPlatformNotificationPermission(): Promise<NotificationPermissionState> {
  const bridge = getAndroidBridge();
  if (typeof bridge?.requestNotificationPermission === "function") {
    try {
      bridge.requestNotificationPermission();
      return readPlatformNotificationPermissionStatus();
    } catch {
      return "prompt";
    }
  }
  if (typeof window !== "undefined" && "Notification" in window) {
    try {
      const result = await window.Notification.requestPermission();
      return normalizePermissionState(result);
    } catch {
      return "denied";
    }
  }
  return "unsupported";
}

export function detectAnonymousPlatform(isAndroidApp: boolean): AnonymousStatPlatform {
  if (isAndroidApp || hasAndroidNotificationBridge()) {
    return "android";
  }
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches
  ) {
    return "pwa";
  }
  return "web";
}

/**
 * Dahili /api/stats/anonymous ucuna yalnızca izin verilen olay türü ve platform bilgisini iletir.
 * Çevrimdışı veya veritabanı yapılandırılmamış ortamlarda kullanıcı deneyimini asla kesintiye uğratmaz.
 */
export async function reportAnonymousStat(
  eventType: AnonymousStatEventType,
  platform: AnonymousStatPlatform,
): Promise<void> {
  if (typeof fetch !== "function") {
    return;
  }
  try {
    await fetch("/api/stats/anonymous", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventType, platform }),
      keepalive: true,
    });
  } catch {
    // Sessizce yut: anonim sayac hatasi kullanici akisini bozmamali
  }
}
