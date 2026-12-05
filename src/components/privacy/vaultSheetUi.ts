export type VaultSheetTab = "sync" | "restore";

export interface VaultSheetUiState {
  tab: VaultSheetTab;
  emptySyncWarning: boolean;
}

const DEMO_HOLDING_IDS = new Set(["h-1", "h-2", "h-3", "h-4"]);
const DEMO_CASHFLOW_IDS = new Set(["cf-1", "cf-2", "cf-3"]);

export const EMPTY_SYNC_WARNING_TEXT =
  "Bu cihazda henüz kişisel veri yok. Mevcut bulut kasanızı açmak için 'Kasayı Aç & Geri Yükle' sekmesini kullanmak ister misiniz?";

export const VAULT_RESTORE_LEAD =
  "Başka cihazdaki şifreli kasanızı veya .json yedeğinizi bu cihaza getirin. Mevcut cihazdaki verinin üzerine buluttaki kasanız açılır.";

export interface PersonalDataProbe {
  holdings: ReadonlyArray<{ id: string }>;
  cashflows: ReadonlyArray<{ id: string }>;
  quickEntries?: ReadonlyArray<unknown>;
  netWorthSnapshots: ReadonlyArray<unknown>;
  dividends?: ReadonlyArray<unknown>;
  recurringTemplates?: ReadonlyArray<unknown>;
}

/**
 * 0 varlık veya yalnızca örnek başlangıç kayıtları: bulut kasasının üzerine yazılmamalı.
 */
export function deviceLacksPersonalData(state: PersonalDataProbe): boolean {
  if ((state.quickEntries?.length ?? 0) > 0) return false;
  if (state.netWorthSnapshots.length > 0) return false;
  if ((state.dividends?.length ?? 0) > 0) return false;
  if ((state.recurringTemplates?.length ?? 0) > 0) return false;
  if (!state.cashflows.every((item) => DEMO_CASHFLOW_IDS.has(item.id))) return false;
  if (state.holdings.length === 0) return true;
  return (
    state.holdings.length <= DEMO_HOLDING_IDS.size &&
    state.holdings.every((item) => DEMO_HOLDING_IDS.has(item.id))
  );
}

export function shouldWarnBeforeVaultSync(params: {
  lacksPersonalData: boolean;
  isFreshGeneratedKey: boolean;
  recoveryCode: string;
}): boolean {
  return (
    params.lacksPersonalData &&
    !params.isFreshGeneratedKey &&
    params.recoveryCode.trim().length > 0
  );
}

type VaultSheetAction =
  | { type: "select-tab"; tab: VaultSheetTab }
  | { type: "sync-attempt"; warn: boolean }
  | { type: "confirm-sync" }
  | { type: "go-restore" };

export function reduceVaultSheetUi(state: VaultSheetUiState, action: VaultSheetAction): VaultSheetUiState {
  switch (action.type) {
    case "select-tab":
      return { tab: action.tab, emptySyncWarning: false };
    case "sync-attempt":
      return { ...state, emptySyncWarning: action.warn };
    case "confirm-sync":
      return { ...state, emptySyncWarning: false };
    case "go-restore":
      return { tab: "restore", emptySyncWarning: false };
    default:
      return state;
  }
}
