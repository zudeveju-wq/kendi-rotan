"use client";

/**
 * Kendi Rotan — İsteğe Bağlı (Opt-in) Anonim Hata Kodu Bildiricisi
 *
 * Yalnızca kullanıcı Ayarlar'dan anonim istatistik iznini açtıysa
 * (`anonymousStatsOptIn === true`) ve aynı `KR-*` kodu bu oturumda henüz
 * bildirilmediyse `/api/stats/anonymous` ucuna yalnızca sabit opak hata kodu
 * ve platform türünü gönderir. Serbest metin, stack trace, IP, cihaz ID veya
 * finansal veri asla gönderilmez.
 */

import { loadNotificationPreferences } from "@/components/notifications/notificationPreferences";
import type { AnonymousStatPlatform } from "@/core/db/anonymousStatsRepository";
import { detectBlackBoxPlatform } from "./blackBox";
import { isKrErrorCode, type KrErrorCode } from "./errorCatalog";

const reportedInSession = new Set<KrErrorCode>();

function mapAnonymousPlatform(): AnonymousStatPlatform {
  const platform = detectBlackBoxPlatform();
  if (platform === "android-twa") return "android";
  if (platform === "pwa" || platform === "ios-pwa") return "pwa";
  return "web";
}

export function resetReportedErrorsForTests(): void {
  reportedInSession.clear();
}

export async function reportAnonymousErrorCode(
  code: KrErrorCode,
  options?: {
    optInOverride?: boolean;
    fetchImpl?: typeof fetch;
    platform?: AnonymousStatPlatform;
  },
): Promise<boolean> {
  if (!isKrErrorCode(code)) {
    return false;
  }

  const optIn =
    options?.optInOverride !== undefined
      ? options.optInOverride
      : loadNotificationPreferences().anonymousStatsOptIn;

  if (!optIn) {
    return false;
  }

  if (reportedInSession.has(code)) {
    return false;
  }

  const fetchImpl = options?.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchImpl) {
    return false;
  }

  reportedInSession.add(code);
  const platform = options?.platform ?? mapAnonymousPlatform();

  try {
    const res = await fetchImpl("/api/stats/anonymous", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ errorCode: code, platform }),
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}
