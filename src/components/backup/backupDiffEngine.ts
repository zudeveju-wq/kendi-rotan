import {
  DEFAULT_BES_SETTINGS,
  type BesBasketTemplate,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { buildDurableRestoredState } from "@/components/dashboard/portfolioStoreStorage";
import {
  diffCashflows,
  diffDebtsAndTermDeposits,
  diffHoldings,
  type DiffAccumulator,
} from "./backupDiffCollections";
import {
  diffBesCollections,
  diffSecondaryCollections,
} from "./backupDiffSecondaryCollections";
import {
  decimalsEqual,
  formatBesBasketText,
  normalizeDecimalForDiff,
} from "./backupDiffFormatters";
import {
  describeBesBasketChanges,
  describeBesSettingsChanges,
  describeFireSettingsChanges,
} from "./backupDiffFieldChanges";
import type { BackupDiffEntry, BackupDiffResult } from "./backupDiffTypes";

const KNOWN_OR_TECHNICAL_KEYS = new Set<string>([
  "version",
  "deviceId",
  "vaultVersion",
  "syncedVaultDeviceId",
  "displayCurrency",
  "usdTryRate",
  "deletedRecords",
  "deletedTombstones",
  "isDemoData",
  "portfolios",
  "holdings",
  "cashflows",
  "customCashflowCategories",
  "recurringTemplates",
  "dividends",
  "besSettings",
  "besBasketTemplate",
  "besContracts",
  "besPendingContributions",
  "termDeposits",
  "debts",
  "includeDebtsInNetWorth",
  "netWorthSnapshots",
  "quickEntries",
  "fireSettings",
]);

function areBesBasketsEqual(
  a: BesBasketTemplate | null | undefined,
  b: BesBasketTemplate | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.includeStateContribution !== b.includeStateContribution) return false;
  if (a.stateSymbol !== b.stateSymbol) return false;
  if (a.funds.length !== b.funds.length) return false;
  return a.funds.every(
    (fund, idx) =>
      fund.symbol === b.funds[idx]?.symbol &&
      decimalsEqual(fund.weightPercent, b.funds[idx]?.weightPercent),
  );
}

function diffSettings(
  acc: DiffAccumulator,
  current: StoredAppState,
  target: StoredAppState,
): void {
  const curFire = current.fireSettings;
  const tgtFire = target.fireSettings;
  const fireEqual =
    decimalsEqual(curFire.annualExpense, tgtFire.annualExpense) &&
    decimalsEqual(curFire.withdrawalRate, tgtFire.withdrawalRate) &&
    decimalsEqual(curFire.expectedRealReturn, tgtFire.expectedRealReturn);
  if (fireEqual) {
    acc.unchangedCount += 1;
  } else {
    acc.changed.push({
      key: "setting:fireSettings",
      kind: "setting",
      kindLabel: "Ayar",
      name: "Finansal Özgürlük Ayarları",
      fieldChanges: describeFireSettingsChanges(curFire, tgtFire),
    });
  }

  const curBes = current.besSettings ?? DEFAULT_BES_SETTINGS;
  const tgtBes = target.besSettings ?? DEFAULT_BES_SETTINGS;
  const besEqual =
    decimalsEqual(curBes.tenureYears, tgtBes.tenureYears) &&
    Boolean(curBes.isRetired) === Boolean(tgtBes.isRetired) &&
    decimalsEqual(curBes.annualGrossMinimumWage, tgtBes.annualGrossMinimumWage);
  if (besEqual) {
    acc.unchangedCount += 1;
  } else {
    acc.changed.push({
      key: "setting:besSettings",
      kind: "setting",
      kindLabel: "Ayar",
      name: "BES Ayarları",
      fieldChanges: describeBesSettingsChanges(curBes, tgtBes),
    });
  }

  if (areBesBasketsEqual(current.besBasketTemplate, target.besBasketTemplate)) {
    acc.unchangedCount += 1;
  } else {
    acc.changed.push({
      key: "setting:besBasketTemplate",
      kind: "setting",
      kindLabel: "Ayar",
      name: "BES Sepet Şablonu",
      previousValueText: formatBesBasketText(current.besBasketTemplate),
      valueText: formatBesBasketText(target.besBasketTemplate),
      fieldChanges: describeBesBasketChanges(current.besBasketTemplate, target.besBasketTemplate),
    });
  }

  const curIncDebts = current.includeDebtsInNetWorth !== false;
  const tgtIncDebts = target.includeDebtsInNetWorth !== false;
  if (curIncDebts === tgtIncDebts) {
    acc.unchangedCount += 1;
  } else {
    acc.changed.push({
      key: "setting:includeDebtsInNetWorth",
      kind: "setting",
      kindLabel: "Ayar",
      name: "Borcun Net Varlıktan Düşülmesi",
      previousValueText: curIncDebts ? "Dahil" : "Hariç",
      valueText: tgtIncDebts ? "Dahil" : "Hariç",
    });
  }
}

function normalizeUnknownValue(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (typeof val === "number" || typeof val === "string") {
    return normalizeDecimalForDiff(val);
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function collectOtherFieldChanges(
  current: StoredAppState,
  target: StoredAppState,
): BackupDiffEntry[] {
  const other: BackupDiffEntry[] = [];
  const keys = new Set<string>([
    ...Object.keys(current as unknown as Record<string, unknown>),
    ...Object.keys(target as unknown as Record<string, unknown>),
  ]);
  for (const key of keys) {
    if (KNOWN_OR_TECHNICAL_KEYS.has(key)) continue;
    const curRec = current as unknown as Record<string, unknown>;
    const tgtRec = target as unknown as Record<string, unknown>;
    const curVal = Object.hasOwn(curRec, key) ? curRec[key] : undefined;
    const tgtVal = Object.hasOwn(tgtRec, key) ? tgtRec[key] : undefined;
    const curNorm = normalizeUnknownValue(curVal);
    const tgtNorm = normalizeUnknownValue(tgtVal);
    if (curNorm !== tgtNorm) {
      other.push({
        key: `other:${key}`,
        kind: "other",
        kindLabel: "Diğer",
        name: key,
        fieldName: key,
        previousValueText: curNorm || "Yok",
        valueText: tgtNorm || "Yok",
      });
    }
  }
  return other;
}

/**
 * D1: Cihazdaki durum ile gercekten yazilacak `buildDurableRestoredState(cihaz, yedek)`
 * sonucunu karsilastirir; ham yedek kullanilmaz.
 */
export function computeBackupStateDiff(
  currentState: StoredAppState,
  incomingState: Partial<StoredAppState>,
): BackupDiffResult {
  const normalizedCurrent = buildDurableRestoredState(currentState, currentState);
  const targetState = buildDurableRestoredState(normalizedCurrent, incomingState);
  const acc: DiffAccumulator = {
    added: [],
    removed: [],
    changed: [],
    unchangedCount: 0,
    // Hedef once gelir: ad degismisse yeni ad gosterilir
    names: {
      categories: [
        ...(targetState.customCashflowCategories ?? []),
        ...(normalizedCurrent.customCashflowCategories ?? []),
      ],
      portfolios: [...(targetState.portfolios ?? []), ...(normalizedCurrent.portfolios ?? [])],
      contracts: [...(targetState.besContracts ?? []), ...(normalizedCurrent.besContracts ?? [])],
      holdings: [...targetState.holdings, ...normalizedCurrent.holdings],
    },
  };

  diffCashflows(acc, normalizedCurrent.cashflows, targetState.cashflows);
  diffHoldings(acc, normalizedCurrent.holdings, targetState.holdings);
  diffDebtsAndTermDeposits(
    acc,
    normalizedCurrent.debts ?? [],
    targetState.debts ?? [],
    normalizedCurrent.termDeposits ?? [],
    targetState.termDeposits ?? [],
  );
  diffBesCollections(
    acc,
    normalizedCurrent.besContracts ?? [],
    targetState.besContracts ?? [],
    normalizedCurrent.besPendingContributions ?? [],
    targetState.besPendingContributions ?? [],
  );
  diffSecondaryCollections(acc, {
    curTemplates: normalizedCurrent.recurringTemplates ?? [],
    tgtTemplates: targetState.recurringTemplates ?? [],
    curDividends: normalizedCurrent.dividends ?? [],
    tgtDividends: targetState.dividends ?? [],
    curPortfolios: normalizedCurrent.portfolios ?? [],
    tgtPortfolios: targetState.portfolios ?? [],
    curCategories: normalizedCurrent.customCashflowCategories ?? [],
    tgtCategories: targetState.customCashflowCategories ?? [],
    curQuickEntries: normalizedCurrent.quickEntries ?? [],
    tgtQuickEntries: targetState.quickEntries ?? [],
    curSnapshots: normalizedCurrent.netWorthSnapshots,
    tgtSnapshots: targetState.netWorthSnapshots,
  });
  diffSettings(acc, normalizedCurrent, targetState);

  const otherChanges = collectOtherFieldChanges(normalizedCurrent, targetState);
  const hasVisibleChanges =
    acc.added.length > 0 ||
    acc.removed.length > 0 ||
    acc.changed.length > 0 ||
    otherChanges.length > 0;

  return {
    added: acc.added,
    removed: acc.removed,
    changed: acc.changed,
    otherChanges,
    unchangedCount: acc.unchangedCount,
    hasVisibleChanges,
  };
}
