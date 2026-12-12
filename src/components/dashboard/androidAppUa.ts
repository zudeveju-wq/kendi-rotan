const KENDI_ROTAN_ANDROID_UA_PATTERN = /\bKendiRotanAndroid\/\d+(?:\.\d+)*/i;

/**
 * Istegin Android uygulamasindan (orn. KendiRotanAndroid/1.0 User-Agent ile)
 * gelip gelmedigini belirler. Play Store ticari satis/odeme disi uygulama
 * kurallari geregi harici odeme ve destek baglantisini gizlemek icin kullanilir.
 */
export function isKendiRotanAndroidUserAgent(userAgent: string | null | undefined): boolean {
  if (typeof userAgent !== "string") {
    return false;
  }
  const trimmed = userAgent.trim();
  if (!trimmed) {
    return false;
  }
  return KENDI_ROTAN_ANDROID_UA_PATTERN.test(trimmed);
}
