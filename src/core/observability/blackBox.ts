/**
 * Kendi Rotan — Cihaz İçi Allowlist Kara Kutu (localStorage)
 *
 * Yalnızca sabit şemadaki opak teknik olayları halka tampon (ring buffer)
 * olarak cihaz içinde tutar. Finansal veri, tutar, sembol, not, e-posta,
 * token veya URL asla kabul edilmez ve saklanmaz.
 */

import {
  KR_ERROR_CATALOG,
  isKrErrorCode,
  isKrModule,
  isKrSeverity,
  type KrErrorCode,
  type KrModule,
  type KrSeverity,
} from "./errorCatalog";

export const BLACK_BOX_STORAGE_KEY = "kr_blackbox_v1";
export const BLACK_BOX_MAX_EVENTS = 200;

export const BLACK_BOX_PLATFORMS = ["web", "pwa", "android-twa", "ios-pwa"] as const;
export type BlackBoxPlatform = (typeof BLACK_BOX_PLATFORMS)[number];

const BLACK_BOX_PLATFORM_SET = new Set<string>(BLACK_BOX_PLATFORMS);
const SAFE_VERSION_CHARS = /[^a-zA-Z0-9._-]/g;

export interface BlackBoxEvent {
  ts: string;
  appVersion: string;
  platform: BlackBoxPlatform;
  module: KrModule;
  code: KrErrorCode;
  severity: KrSeverity;
  httpStatus?: number;
}

export interface RecordBlackBoxInput {
  code: KrErrorCode;
  module?: KrModule;
  severity?: KrSeverity;
  httpStatus?: number;
}

/**
 * Log Injection koruması: \r, \n, \t ve tüm ASCII kontrol karakterlerini
 * (\x00-\x1f, \x7f) temizler. ESLint `no-control-regex` kuralına takılmamak
 * için karakter kodu tabanlı temizlik kullanılır.
 */
export function stripControlCharacters(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += value[i];
    }
  }
  return out;
}

function sanitizeVersion(raw: unknown): string {
  if (typeof raw !== "string") return "v1.0";
  const cleaned = stripControlCharacters(raw).trim().replace(SAFE_VERSION_CHARS, "").slice(0, 24);
  return cleaned || "v1.0";
}

function sanitizeIsoTimestamp(raw: unknown): string {
  if (typeof raw === "string") {
    const cleaned = stripControlCharacters(raw).trim();
    const parsed = Date.parse(cleaned);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

function sanitizeHttpStatus(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    return undefined;
  }
  return raw >= 100 && raw <= 599 ? raw : undefined;
}

export function resolveAppVersion(): string {
  const buildId = process.env.NEXT_PUBLIC_BUILD_ID;
  if (buildId && buildId.trim().length > 0) {
    return sanitizeVersion(`v1.0-${buildId.trim()}`);
  }
  return "v1.0";
}

export function detectBlackBoxPlatform(): BlackBoxPlatform {
  if (typeof window === "undefined") {
    return "web";
  }
  const nav = window.navigator;
  const ua = nav?.userAgent ?? "";
  if (/KendiRotanAndroid/i.test(ua) || "KendiRotanAndroid" in window) {
    return "android-twa";
  }
  const isStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  if (isIos && isStandalone) {
    return "ios-pwa";
  }
  if (isStandalone) {
    return "pwa";
  }
  return "web";
}

function detectViewportCategory(): "mobil" | "masaüstü" {
  if (typeof window === "undefined") {
    return "masaüstü";
  }
  return window.innerWidth < 768 ? "mobil" : "masaüstü";
}

function getSafeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Yapısal allowlist doğrulayıcısı: Yalnızca izin verilen alanlar kopyalanır;
 * bilinmeyen tüm alanlar (tutar, sembol, e-posta, token, serbest metin vb.) atılır.
 */
function sanitizeEventRecord(raw: unknown): BlackBoxEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const source = raw as Record<string, unknown>;
  const safeCode: KrErrorCode = isKrErrorCode(source.code) ? source.code : "KR-UNK-01";
  const catalogEntry = KR_ERROR_CATALOG[safeCode];
  const safeModule: KrModule = isKrModule(source.module) ? source.module : catalogEntry.module;
  const safeSeverity: KrSeverity = isKrSeverity(source.severity)
    ? source.severity
    : catalogEntry.severity;
  const safePlatform: BlackBoxPlatform =
    typeof source.platform === "string" && BLACK_BOX_PLATFORM_SET.has(source.platform)
      ? (source.platform as BlackBoxPlatform)
      : "web";
  const httpStatus = sanitizeHttpStatus(source.httpStatus);

  const event: BlackBoxEvent = {
    ts: sanitizeIsoTimestamp(source.ts),
    appVersion: sanitizeVersion(source.appVersion),
    platform: safePlatform,
    module: safeModule,
    code: safeCode,
    severity: safeSeverity,
  };
  if (httpStatus !== undefined) {
    event.httpStatus = httpStatus;
  }
  return event;
}

export function readBlackBoxEvents(storage: Storage | null = getSafeStorage()): BlackBoxEvent[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(BLACK_BOX_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const clean: BlackBoxEvent[] = [];
    for (const item of parsed) {
      const sanitized = sanitizeEventRecord(item);
      if (sanitized) {
        clean.push(sanitized);
      }
    }
    return clean.slice(-BLACK_BOX_MAX_EVENTS);
  } catch {
    return [];
  }
}

export function recordBlackBoxEvent(
  input: RecordBlackBoxInput,
  storage: Storage | null = getSafeStorage(),
): BlackBoxEvent | null {
  const safeCode: KrErrorCode = isKrErrorCode(input.code) ? input.code : "KR-UNK-01";
  const catalogEntry = KR_ERROR_CATALOG[safeCode];
  const safeModule: KrModule = isKrModule(input.module) ? input.module : catalogEntry.module;
  const safeSeverity: KrSeverity = isKrSeverity(input.severity)
    ? input.severity
    : catalogEntry.severity;
  const httpStatus = sanitizeHttpStatus(input.httpStatus);

  const event: BlackBoxEvent = {
    ts: new Date().toISOString(),
    appVersion: resolveAppVersion(),
    platform: detectBlackBoxPlatform(),
    module: safeModule,
    code: safeCode,
    severity: safeSeverity,
  };
  if (httpStatus !== undefined) {
    event.httpStatus = httpStatus;
  }

  if (!storage) {
    return event;
  }

  try {
    const existing = readBlackBoxEvents(storage);
    const next = [...existing, event].slice(-BLACK_BOX_MAX_EVENTS);
    storage.setItem(BLACK_BOX_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Kota / gizli sekme hatası uygulamayı asla kırmaz.
  }

  return event;
}

export function clearBlackBoxEvents(storage: Storage | null = getSafeStorage()): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(BLACK_BOX_STORAGE_KEY);
  } catch {
    // Sessizce yoksay.
  }
}

/**
 * Yalnızca sürüm, platform, ekran boyutu kategorisi ve son N olayın
 * `[tarih | modül | KR-kod | httpStatus]` satırlarını içeren düz metin tanı özeti üretir.
 * Portföy, varlık, tutar, not, e-posta, token veya URL ASLA içermez.
 */
export function buildMaskedDiagnosticSummary(
  limit = 15,
  storage: Storage | null = getSafeStorage(),
): string {
  const safeLimit = Number.isFinite(limit) ? Math.min(50, Math.max(1, Math.trunc(limit))) : 15;
  const events = readBlackBoxEvents(storage).slice(-safeLimit);
  const lines: string[] = [
    "Kendi Rotan Teknik Tanı Özeti",
    `Sürüm: ${resolveAppVersion()}`,
    `Platform: ${detectBlackBoxPlatform()}`,
    `Ekran: ${detectViewportCategory()}`,
    `Kayıt Sayısı: ${events.length}`,
  ];

  if (events.length === 0) {
    lines.push("Son Olaylar: Kayıtlı teknik olay bulunmuyor.");
  } else {
    lines.push("Son Olaylar:");
    for (const ev of events) {
      const dateText = stripControlCharacters(ev.ts).slice(0, 19).replace("T", " ");
      const statusPart = ev.httpStatus !== undefined ? ` | HTTP ${ev.httpStatus}` : "";
      lines.push(`[${dateText} | ${ev.module} | ${ev.code}${statusPart}]`);
    }
  }

  return lines.join("\n");
}
