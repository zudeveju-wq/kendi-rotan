export const NOTIFICATION_PREFS_STORAGE_KEY = "kendi_rotan_notification_prefs_v1";

const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface NotificationPreferences {
  enabled: boolean;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string;
  monthlySummaryEnabled: boolean;
  besReminderEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  anonymousStatsOptIn: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: false,
  dailyReminderEnabled: false,
  dailyReminderTime: "20:30",
  monthlySummaryEnabled: false,
  besReminderEnabled: false,
  quietHoursEnabled: true,
  quietHoursStart: "22:00",
  quietHoursEnd: "08:00",
  anonymousStatsOptIn: false,
};

export function isValidClockTime(value: unknown): value is string {
  return typeof value === "string" && CLOCK_TIME_PATTERN.test(value.trim());
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readClockTime(value: unknown, fallback: string): string {
  return isValidClockTime(value) ? value.trim() : fallback;
}

/**
 * Yerel depolamadan veya harici girdiden gelen bildirim tercihlerini güvenli biçimde normalize eder.
 */
export function sanitizeNotificationPreferences(raw: unknown): NotificationPreferences {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  const source = raw as Record<string, unknown>;
  return {
    enabled: readBoolean(source.enabled, DEFAULT_NOTIFICATION_PREFERENCES.enabled),
    dailyReminderEnabled: readBoolean(
      source.dailyReminderEnabled,
      DEFAULT_NOTIFICATION_PREFERENCES.dailyReminderEnabled,
    ),
    dailyReminderTime: readClockTime(
      source.dailyReminderTime,
      DEFAULT_NOTIFICATION_PREFERENCES.dailyReminderTime,
    ),
    monthlySummaryEnabled: readBoolean(
      source.monthlySummaryEnabled,
      DEFAULT_NOTIFICATION_PREFERENCES.monthlySummaryEnabled,
    ),
    besReminderEnabled: readBoolean(
      source.besReminderEnabled,
      DEFAULT_NOTIFICATION_PREFERENCES.besReminderEnabled,
    ),
    quietHoursEnabled: readBoolean(
      source.quietHoursEnabled,
      DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnabled,
    ),
    quietHoursStart: readClockTime(
      source.quietHoursStart,
      DEFAULT_NOTIFICATION_PREFERENCES.quietHoursStart,
    ),
    quietHoursEnd: readClockTime(
      source.quietHoursEnd,
      DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnd,
    ),
    anonymousStatsOptIn: readBoolean(
      source.anonymousStatsOptIn,
      DEFAULT_NOTIFICATION_PREFERENCES.anonymousStatsOptIn,
    ),
  };
}

export function loadNotificationPreferences(): NotificationPreferences {
  if (typeof window === "undefined") {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    }
    return sanitizeNotificationPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
}

export function saveNotificationPreferences(
  prefs: NotificationPreferences,
): NotificationPreferences {
  const sanitized = sanitizeNotificationPreferences(prefs);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(NOTIFICATION_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Depolama kotasi/ozel mod hatasi arayuzu kirmaz
    }
  }
  return sanitized;
}
