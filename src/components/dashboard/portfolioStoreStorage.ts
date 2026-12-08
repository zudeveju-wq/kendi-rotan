"use client";

import { createAnonymousSession, isValidDeviceId } from "@/core/finance/anonymousSession";
import { migrateHoldingsToCustomPortfolios } from "@/core/finance";
import { resolveParsedDemoFlag } from "./demoDataMode";
import {
  SSR_PLACEHOLDER_DEVICE_ID,
  type StoredAppState,
} from "./portfolioStoreDefaults";
import {
  normalizeVaultVersion,
  sanitizeQuickEntries,
  sanitizeSnapshots,
} from "./recordCrud";
import { sanitizeDeletedRecords } from "./recordTombstones";
import {
  sanitizeBesBasketTemplate,
  sanitizeBesContracts,
  sanitizeBesPendingContributions,
  sanitizeBesSettings,
  sanitizeDividends,
  sanitizeRecurringTemplates,
} from "./recordSanitizers";

export function generateDeviceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    return createAnonymousSession({
      nextBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    }).deviceId;
  }
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return SSR_PLACEHOLDER_DEVICE_ID;
}

/**
 * localStorage'dan okunan JSON metnini guvenle ayristirip sanitize eder.
 * Hem ilk yuklemede hem de coklu sekme STATE_UPDATED senkronunda kullanilir.
 */
export function parseStoredAppState(
  raw: string,
  prev: StoredAppState,
): StoredAppState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAppState>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.holdings) ||
      !Array.isArray(parsed.cashflows)
    ) {
      return null;
    }
    const validId =
      isValidDeviceId(parsed.deviceId) && parsed.deviceId !== SSR_PLACEHOLDER_DEVICE_ID
        ? (parsed.deviceId as string)
        : prev.deviceId !== SSR_PLACEHOLDER_DEVICE_ID
          ? prev.deviceId
          : generateDeviceId();

    const migrated = migrateHoldingsToCustomPortfolios(
      parsed.holdings,
      parsed.portfolios ?? prev.portfolios,
    );

    const candidate: StoredAppState = {
      ...prev,
      ...parsed,
      deviceId: validId,
      vaultVersion: normalizeVaultVersion(parsed.vaultVersion, 0),
      syncedVaultDeviceId: isValidDeviceId(parsed.syncedVaultDeviceId)
        ? (parsed.syncedVaultDeviceId as string).toLowerCase()
        : undefined,
      portfolios: migrated.portfolios,
      holdings: migrated.holdings,
      recurringTemplates: sanitizeRecurringTemplates(parsed.recurringTemplates),
      dividends: sanitizeDividends(parsed.dividends),
      besSettings: sanitizeBesSettings(parsed.besSettings, prev.besSettings),
      besBasketTemplate: Object.prototype.hasOwnProperty.call(parsed, "besBasketTemplate")
        ? sanitizeBesBasketTemplate(parsed.besBasketTemplate)
        : null,
      besContracts: sanitizeBesContracts(parsed.besContracts),
      besPendingContributions: sanitizeBesPendingContributions(parsed.besPendingContributions),
      netWorthSnapshots: sanitizeSnapshots(parsed.netWorthSnapshots),
      quickEntries: sanitizeQuickEntries(parsed.quickEntries),
      deletedRecords: sanitizeDeletedRecords(parsed.deletedRecords),
    };
    return {
      ...candidate,
      isDemoData: resolveParsedDemoFlag(parsed, candidate),
    };
  } catch {
    return null;
  }
}
