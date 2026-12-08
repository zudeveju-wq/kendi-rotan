import type { StoredAppState } from "./portfolioStoreDefaults";
import { hasPersonalVaultData } from "./vaultConflictMerge";

/**
 * Uygulamanın şu an örnek (demo) veri modunda olup olmadığını döndürür.
 */
export function isDemoDataActive(state: Pick<StoredAppState, "isDemoData">): boolean {
  return state.isDemoData === true;
}

/**
 * localStorage'dan okunan bir durumun demo modunda kalıp kalmayacağını belirler.
 * - `isDemoData === false` ise daima false.
 * - `isDemoData === undefined` (eski kullanıcı kayıtları) ise ASLA demo sanılmaz -> false.
 * - `isDemoData === true` ise yalnızca kullanıcıya ait kişisel kayıt yoksa ve örnek veri duruyorsa true.
 */
export function resolveParsedDemoFlag(
  parsed: Partial<StoredAppState>,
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
 * Tüm örnek verileri temizleyip kullanıcıyı boş, gerçek veri moduna geçirir.
 */
export function clearDemoState(prev: StoredAppState): StoredAppState {
  return {
    ...prev,
    isDemoData: false,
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
}

/**
 * Mevcut kayıtları koruyarak demo veri bayrağını kapatır.
 */
export function markRealDataState(prev: StoredAppState): StoredAppState {
  if (!prev.isDemoData) {
    return prev;
  }
  return { ...prev, isDemoData: false };
}
