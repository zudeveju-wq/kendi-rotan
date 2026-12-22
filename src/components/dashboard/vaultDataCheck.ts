import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
} from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";

const DEMO_HOLDING_IDS = new Set(["h-1", "h-2", "h-3", "h-4"]);
const DEMO_CASHFLOW_IDS = new Set(["cf-1", "cf-2", "cf-3"]);

/**
 * Cihazda kullaniciya ait gercek kayit bulunup bulunmadigini belirler.
 * Yalnizca bos veya varsayilan demo kayitlari varsa false doner.
 */
export function hasPersonalVaultData(state: StoredAppState): boolean {
  if ((state.quickEntries?.length ?? 0) > 0) return true;
  if (state.netWorthSnapshots.length > 0) return true;
  if ((state.dividends?.length ?? 0) > 0) return true;
  if ((state.recurringTemplates?.length ?? 0) > 0) return true;
  if ((state.customCashflowCategories?.length ?? 0) > 0) return true;
  if ((state.besContracts?.length ?? 0) > 0) return true;
  if ((state.besPendingContributions?.length ?? 0) > 0) return true;
  if ((state.termDeposits?.length ?? 0) > 0) return true;
  if ((state.debts?.length ?? 0) > 0) return true;
  if (state.besBasketTemplate) return true;
  if (Array.isArray(state.portfolios) && state.portfolios.length > 0) {
    const isOnlyDefault =
      state.portfolios.length === 1 &&
      state.portfolios[0]?.id === DEFAULT_PORTFOLIO_ID &&
      state.portfolios[0]?.name === DEFAULT_PORTFOLIO_NAME;
    if (!isOnlyDefault) return true;
  }
  if (!state.cashflows.every((item) => DEMO_CASHFLOW_IDS.has(item.id))) return true;
  if (state.holdings.length === 0) return false;
  return !state.holdings.every(
    (item) => DEMO_HOLDING_IDS.has(item.id) && !(Array.isArray(item.trades) && item.trades.length > 0),
  );
}

/**
 * Cihazda herhangi bir finansal kayıt (varlık, nakit akışı veya kişisel alan) bulunup bulunmadığını belirler.
 * Düzenlenmiş veya korunmuş demo kimlikli kayıtları da kapsar (KR-DEMO-KALDIR-01 I/K koruması).
 */
export function hasAnyVaultRecords(state: StoredAppState): boolean {
  if (state.holdings.length > 0) return true;
  if (state.cashflows.length > 0) return true;
  return hasPersonalVaultData(state);
}
