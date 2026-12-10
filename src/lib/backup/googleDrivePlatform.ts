import { isKendiRotanAndroidUserAgent } from "@/components/dashboard/androidAppUa";
import { hasAndroidDriveBridge } from "./googleDriveNativeBridge";

export interface PlatformEnv {
  userAgent?: string;
  maxTouchPoints?: number;
  platform?: string;
  standalone?: boolean;
  displayModeStandalone?: boolean;
}

export function readPlatformEnv(): PlatformEnv {
  if (typeof navigator === "undefined") {
    return {};
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  let displayModeStandalone = false;
  try {
    displayModeStandalone =
      typeof window !== "undefined" &&
      window.matchMedia?.("(display-mode: standalone)").matches === true;
  } catch {
    displayModeStandalone = false;
  }
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    platform: nav.platform,
    standalone: nav.standalone,
    displayModeStandalone,
  };
}

function isIos(env: PlatformEnv): boolean {
  const ua = env.userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return true;
  }
  // iPadOS 13+ masaustu UA ile gelir.
  return env.platform === "MacIntel" && (env.maxTouchPoints ?? 0) > 1;
}

/** Android WebView (veya iOS uygulama ici tarayici): Google OAuth bu ortamlarda engellenir. */
export function isEmbeddedWebView(env: PlatformEnv = readPlatformEnv()): boolean {
  if (hasAndroidDriveBridge()) return false;
  const ua = env.userAgent ?? "";
  if (isKendiRotanAndroidUserAgent(ua)) return false; // Native kabuk OAuth'u Custom Tabs'e tasir.
  if (/Android/i.test(ua)) {
    return /;\s*wv\)/i.test(ua) || (/Version\/\d+\.\d+/.test(ua) && /Chrome\//.test(ua));
  }
  if (isIos(env)) {
    return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|; wv\)/i.test(ua) || !/Safari\//.test(ua);
  }
  return false;
}

/** iOS Safari standalone PWA: popup guvenilir degildir, ayni origin /ayarlar donuslu akis kullanilir. */
export function shouldUseRedirectAuth(env: PlatformEnv = readPlatformEnv()): boolean {
  if (hasAndroidDriveBridge()) return false;
  if (isKendiRotanAndroidUserAgent(env.userAgent)) return true; // Android kabuk: redirect akisi.
  return isIos(env) && (env.standalone === true || env.displayModeStandalone === true);
}
