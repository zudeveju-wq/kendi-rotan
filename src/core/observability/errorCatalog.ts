/**
 * Kendi Rotan — Opak Hata Kataloğu (OWASP CWE-209 Koruması)
 *
 * Kullanıcı arayüzüne veya tanı özetine asla ham `err.message`, `err.stack`,
 * SQL metni, iç dosya yolu veya tam URL sızdırılmaz. Yalnızca bu katalogdaki
 * sabit opak `KR-*` kodları ve sakin Türkçe metinler döndürülür.
 */

export const KR_MODULES = [
  "backup",
  "drive",
  "e2ee",
  "market",
  "import",
  "pwa",
  "ui",
  "store",
  "stats",
] as const;

export type KrModule = (typeof KR_MODULES)[number];

export const KR_SEVERITIES = ["info", "warn", "error"] as const;

export type KrSeverity = (typeof KR_SEVERITIES)[number];

export const KR_ERROR_CODES = [
  "KR-NET-01",
  "KR-MKT-01",
  "KR-DRV-01",
  "KR-DRV-02",
  "KR-E2EE-01",
  "KR-BCK-01",
  "KR-IMP-01",
  "KR-PWA-01",
  "KR-UI-01",
  "KR-UNK-01",
] as const;

export type KrErrorCode = (typeof KR_ERROR_CODES)[number];

export interface KrErrorCatalogEntry {
  readonly code: KrErrorCode;
  readonly module: KrModule;
  readonly severity: KrSeverity;
  readonly title: string;
  readonly description: string;
  readonly action: string;
}

export const KR_ERROR_CATALOG: Readonly<Record<KrErrorCode, KrErrorCatalogEntry>> = {
  "KR-NET-01": {
    code: "KR-NET-01",
    module: "market",
    severity: "warn",
    title: "Bağlantı zaman aşımına uğradı",
    description: "Sunucuya şu an ulaşılamıyor. Mevcut verileriniz cihazınızda güvenle korunuyor.",
    action: "İnternet bağlantınızı kontrol edip kısa süre sonra yeniden deneyin.",
  },
  "KR-MKT-01": {
    code: "KR-MKT-01",
    module: "market",
    severity: "warn",
    title: "Piyasa fiyatları yenilenemedi",
    description: "Güncel fiyat verisi alınamadı. Son kayıtlı değerler gösterilmeye devam ediyor.",
    action: "Bir süre sonra yenileme düğmesini tekrar kullanabilirsiniz.",
  },
  "KR-DRV-01": {
    code: "KR-DRV-01",
    module: "drive",
    severity: "warn",
    title: "Google Drive oturumu yenilenmeli",
    description: "Google Drive erişim süreniz dolduğu için eşitleme duraklatıldı.",
    action: "Ayarlar bölümünden Google Drive oturumunuzu yenileyin.",
  },
  "KR-DRV-02": {
    code: "KR-DRV-02",
    module: "drive",
    severity: "error",
    title: "Google Drive işlemi tamamlanamadı",
    description: "Yedek dosyası Google Drive üzerinden okunamadı veya yazılamadı. Mevcut verileriniz korundu.",
    action: "Bağlantınızı kontrol edip işlemi yeniden deneyin.",
  },
  "KR-E2EE-01": {
    code: "KR-E2EE-01",
    module: "e2ee",
    severity: "warn",
    title: "Şifreli yedek doğrulanamadı",
    description: "Yedek parolası eksik veya hatalı olduğu için şifreli yedek açılamadı.",
    action: "Yedek parolanızı kontrol edip tekrar deneyin.",
  },
  "KR-BCK-01": {
    code: "KR-BCK-01",
    module: "backup",
    severity: "error",
    title: "Yerel yedek dosyası oluşturulamadı",
    description: "Yedek dosyası indirilirken veya paylaşılırken bir aksaklık oluştu. Cihazdaki verileriniz korundu.",
    action: "Tarayıcı indirme izinlerini kontrol edip tekrar deneyin.",
  },
  "KR-IMP-01": {
    code: "KR-IMP-01",
    module: "import",
    severity: "warn",
    title: "Dosya biçimi okunamadı",
    description: "Seçilen dosya beklenen yedek veya CSV biçimine uymuyor.",
    action: "Geçerli bir Kendi Rotan yedek dosyası veya CSV şablonu seçin.",
  },
  "KR-PWA-01": {
    code: "KR-PWA-01",
    module: "pwa",
    severity: "warn",
    title: "Uygulama sürümü yenileniyor",
    description: "Yeni bir güncelleme yüklendiği için bazı ekran parçaları yeniden alınmalıdır.",
    action: "Sayfayı yenileyerek güncel sürümle devam edin.",
  },
  "KR-UI-01": {
    code: "KR-UI-01",
    module: "ui",
    severity: "error",
    title: "Bu ekranda beklenmeyen bir aksaklık oluştu",
    description: "Portföy ve işlem verileriniz cihazınızda güvenle korunuyor; yalnızca ekran görünümü durduruldu.",
    action: "Sayfayı yenileyebilir veya teknik özetle sorun bildirebilirsiniz.",
  },
  "KR-UNK-01": {
    code: "KR-UNK-01",
    module: "ui",
    severity: "error",
    title: "Beklenmeyen bir teknik aksaklık oluştu",
    description: "İşlem şu an tamamlanamadı. Mevcut verileriniz cihazınızda güvenle korunuyor.",
    action: "Kısa süre sonra tekrar deneyin; sürerse sorun bildirimi paylaşın.",
  },
};

const KR_MODULE_SET = new Set<string>(KR_MODULES);
const KR_SEVERITY_SET = new Set<string>(KR_SEVERITIES);
const KR_ERROR_CODE_SET = new Set<string>(KR_ERROR_CODES);

export function isKrModule(value: unknown): value is KrModule {
  return typeof value === "string" && KR_MODULE_SET.has(value);
}

export function isKrSeverity(value: unknown): value is KrSeverity {
  return typeof value === "string" && KR_SEVERITY_SET.has(value);
}

export function isKrErrorCode(value: unknown): value is KrErrorCode {
  return typeof value === "string" && KR_ERROR_CODE_SET.has(value);
}

export function getKrErrorEntry(code: KrErrorCode): KrErrorCatalogEntry {
  return { ...KR_ERROR_CATALOG[code] };
}

function inferSafeCodeFromError(err: unknown): KrErrorCode | null {
  if (!err || typeof err !== "object") {
    return null;
  }

  const candidate = err as { name?: unknown; code?: unknown };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const code = typeof candidate.code === "string" ? candidate.code : "";

  if (isKrErrorCode(code)) {
    return code;
  }

  if (name === "ChunkLoadError") {
    return "KR-PWA-01";
  }
  if (name === "TimeoutError" || name === "AbortError") {
    return "KR-NET-01";
  }

  switch (code) {
    case "PASSPHRASE_REQUIRED":
    case "DECRYPTION_FAILED":
    case "WRONG_PASSPHRASE":
      return "KR-E2EE-01";
    case "UNAUTHORIZED":
    case "AUTH_FAILED":
    case "TOKEN_EXPIRED":
      return "KR-DRV-01";
    case "INVALID_JSON":
    case "TOO_LARGE":
    case "UNSUPPORTED_VERSION":
    case "INVALID_ENVELOPE":
      return "KR-IMP-01";
    default:
      return null;
  }
}

/**
 * CWE-209 korumalı güvenli hata çözümleyici:
 * Ham hata mesajı, stack trace, SQL sorgusu, dosya yolu veya URL ASLA döndürülmez.
 */
export function resolveSafeError(
  err: unknown,
  fallbackCode: KrErrorCode = "KR-UNK-01",
): KrErrorCatalogEntry {
  const safeFallback = isKrErrorCode(fallbackCode) ? fallbackCode : "KR-UNK-01";
  const inferred = inferSafeCodeFromError(err);
  return getKrErrorEntry(inferred ?? safeFallback);
}

export function formatSafeErrorSummary(entry: KrErrorCatalogEntry): string {
  return `${entry.description} (Kod: ${entry.code})`;
}
