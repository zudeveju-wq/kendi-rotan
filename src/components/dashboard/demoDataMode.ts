import { createDefaultState, type StoredAppState } from "./portfolioStoreDefaults";
import { hasPersonalVaultData } from "./vaultDataCheck";

export const LEGACY_DEMO_MIGRATION_TOAST =
  "Örnek veriler kaldırıldı. Kendi kayıtlarınızı ekleyerek başlayın.";

/**
 * localStorage'dan okunan eski sürüm kaydının yalnızca değişmemiş örnek (demo) veri
 * içerip içermediğini belirler (KR-DEMO-KALDIR-01 A/B/C göç koşulu).
 * - `isDemoData !== true` ise daima false (C koruması: düzenlenmiş demo kalıntılarına dokunulmaz).
 * - Kişisel veri varsa daima false (B koruması).
 * - Yalnızca `isDemoData === true`, kişisel veri yok ve demo kayıtları varsa true.
 */
export function resolveParsedDemoFlag(
  parsed: Record<string, unknown>,
  candidate: StoredAppState,
): boolean {
  if (parsed.isDemoData !== true) {
    return false;
  }
  if (hasPersonalVaultData(candidate)) {
    return false;
  }
  return candidate.holdings.length > 0 || candidate.cashflows.length > 0;
}

/**
 * Eski örnek veri göçü: kayıtları temizleyip ayarları (deviceId, vaultVersion, fireSettings vb.) korur.
 */
export function clearVaultRecords(prev: StoredAppState): StoredAppState {
  const next: StoredAppState = {
    ...prev,
    holdings: [],
    cashflows: [],
    recurringTemplates: [],
    dividends: [],
    netWorthSnapshots: [],
    quickEntries: [],
    besBasketTemplate: null,
    besContracts: [],
    besPendingContributions: [],
  };
  delete (next as unknown as Record<string, unknown>).isDemoData;
  return next;
}

/**
 * "Tüm Verileri Temizle": kullanıcının girdiği her şeyi varsayılana döndürür.
 * Yalnız cihaz/eşitleme kimliği, kur, para birimi tercihi ve silme kayıtları korunur;
 * durum tipine sonradan eklenen alanlar kendiliğinden temizlenir.
 */
export function clearAllVaultData(prev: StoredAppState): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: prev.deviceId,
    vaultVersion: prev.vaultVersion,
    ...(prev.syncedVaultDeviceId ? { syncedVaultDeviceId: prev.syncedVaultDeviceId } : {}),
    displayCurrency: prev.displayCurrency,
    usdTryRate: prev.usdTryRate,
    ...(prev.deletedRecords ? { deletedRecords: prev.deletedRecords } : {}),
  };
}
