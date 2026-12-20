import { resolvePortfolioType } from "@/core/finance/customPortfolios";
import {
  createDefaultState,
  DEFAULT_BES_SETTINGS,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";

export const EXTERNAL_ADOPT_REDIRECT_RESTORE_CANCEL_MESSAGE =
  "Veriler başka bir sekmede güncellendi; geri yükleme iptal edildi. Yedeği yeniden açın.";

/**
 * Anlamsal geri yükleme imzasından bilinçli olarak çıkarılan üst düzey alanlar.
 * (Açılış normalleştirmesi, cihaz kimliği veya canlı piyasa kuru kaynaklı farkları ayıklar.)
 */
export const SEMANTIC_SIGNATURE_EXCLUDED_TOP_LEVEL_KEYS = [
  "version",
  "deviceId",
  "vaultVersion",
  "syncedVaultDeviceId",
  "usdTryRate",
] as const satisfies readonly (keyof StoredAppState)[];

const EXCLUDED_TOP_LEVEL_KEY_SET = new Set<string>(SEMANTIC_SIGNATURE_EXCLUDED_TOP_LEVEL_KEYS);

/** Varlık kaydında canlı piyasa fiyatı yenilemesiyle değişebilen alanlar (çıkarma listesi). */
export const SEMANTIC_SIGNATURE_EXCLUDED_HOLDING_KEYS = [
  "marketValueTry",
  "unitPrice",
  "priceSource",
  "priceAsOf",
  "staleSince",
  "lastError",
] as const;

const EXCLUDED_HOLDING_KEY_SET = new Set<string>(SEMANTIC_SIGNATURE_EXCLUDED_HOLDING_KEYS);

const OPTIONAL_ARRAY_TOP_LEVEL_KEYS = [
  "cashflows",
  "customCashflowCategories",
  "recurringTemplates",
  "dividends",
  "besContracts",
  "besPendingContributions",
  "termDeposits",
  "debts",
  "netWorthSnapshots",
  "quickEntries",
] as const;

function stripExcludedHoldingFields(holding: HoldingRecord): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const key of Object.keys(holding).sort()) {
    if (EXCLUDED_HOLDING_KEY_SET.has(key)) continue;
    const value = (holding as unknown as Record<string, unknown>)[key];
    if (value !== undefined) {
      normalized[key] = value;
    }
  }
  return normalized;
}

/**
 * Yönlendirme öncesi/sonrası karşılaştırma için çıkarma listeli anlamsal imza üretir.
 * `StoredAppState` üst düzey alanlarının tamamı kendiliğinden imzaya girer; yalnızca
 * `SEMANTIC_SIGNATURE_EXCLUDED_TOP_LEVEL_KEYS` ve varlık içi canlı piyasa fiyat alanları
 * çıkarılır. Yeni bir kullanıcı alanı eklendiğinde imza otomatik kapsar.
 */
export function buildSemanticRestoreSignature(state: StoredAppState): string {
  const rawRecord = state as unknown as Record<string, unknown>;
  const keySet = new Set<string>([
    ...Object.keys(rawRecord),
    "isDemoData",
    "displayCurrency",
    "includeDebtsInNetWorth",
    "portfolios",
    "holdings",
    "besSettings",
    "besBasketTemplate",
    "deletedRecords",
    ...OPTIONAL_ARRAY_TOP_LEVEL_KEYS,
  ]);
  const optionalArraySet = new Set<string>(OPTIONAL_ARRAY_TOP_LEVEL_KEYS);
  const normalized: Record<string, unknown> = {};

  for (const key of Array.from(keySet).sort()) {
    if (EXCLUDED_TOP_LEVEL_KEY_SET.has(key)) continue;
    if (key === "isDemoData") {
      normalized[key] = state.isDemoData === true;
    } else if (key === "displayCurrency") {
      normalized[key] = state.displayCurrency ?? "TRY";
    } else if (key === "includeDebtsInNetWorth") {
      normalized[key] = state.includeDebtsInNetWorth !== false;
    } else if (key === "besSettings") {
      normalized[key] = state.besSettings ?? DEFAULT_BES_SETTINGS;
    } else if (key === "besBasketTemplate") {
      normalized[key] = state.besBasketTemplate ?? null;
    } else if (key === "deletedRecords") {
      normalized[key] = state.deletedRecords ?? {};
    } else if (key === "portfolios") {
      normalized[key] = (state.portfolios ?? []).map((p) => ({
        ...p,
        portfolioType: resolvePortfolioType(p.portfolioType),
      }));
    } else if (key === "holdings") {
      normalized[key] = (state.holdings ?? []).map(stripExcludedHoldingFields);
    } else if (optionalArraySet.has(key)) {
      normalized[key] = rawRecord[key] ?? [];
    } else {
      normalized[key] = rawRecord[key];
    }
  }
  return JSON.stringify(normalized);
}

/**
 * Anlamsal imzanın SHA-256 hex özetini üretir (`sessionStorage`'a yalnızca özet yazılır;
 * ham veri, tutar veya kişisel veri saklanmaz).
 */
export async function computeSemanticStateFingerprint(state: StoredAppState): Promise<string> {
  if (!globalThis.crypto?.subtle?.digest) {
    return "";
  }
  const encoded = new TextEncoder().encode(buildSemanticRestoreSignature(state));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Dönüş anında `localStorage`'daki güncel kayıtlı durumu uygulamanın okuma yolundan geçirip
 * anlamsal parmak izini yeniden hesaplar.
 */
export async function readCurrentPersistedSemanticFingerprint(
  fallbackState: StoredAppState,
): Promise<string> {
  let effectiveState = fallbackState;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = parseStoredAppState(raw, createDefaultState());
        if (parsed) {
          effectiveState = parsed;
        }
      }
    }
  } catch {
    // Depolama erişilemiyorsa bellek durumuna düş.
  }
  return computeSemanticStateFingerprint(effectiveState);
}
