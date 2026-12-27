import type {
  BesContract,
  BesPendingContribution,
  CustomPortfolio,
  DividendRecordInput,
  NetWorthSnapshot,
  RecurringCashflowTemplate,
} from "@/core/finance";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import type { QuickEntryRecord } from "@/components/dashboard/recordTypes";
import { diffByKey, type DiffAccumulator } from "./backupDiffCollections";
import {
  areRecordsSemanticallyEqual,
  DIFF_IGNORED_KEYS,
  DIFF_NUMERIC_KEYS,
} from "./backupDiffEquality";
import {
  formatBesContractSummary,
  formatBesPendingSummary,
  formatDividendSummary,
  formatPortfolioSummary,
  formatQuickEntrySummary,
  formatRecurringTemplateSummary,
  formatSnapshotSummary,
} from "./backupDiffFormatters";
import {
  describeBesContractChanges,
  describeBesPendingChanges,
  describeCategoryChanges,
  describeDividendChanges,
  describePortfolioChanges,
  describeQuickEntryChanges,
  describeTemplateChanges,
} from "./backupDiffFieldChanges";

export function diffBesCollections(
  acc: DiffAccumulator,
  curContracts: ReadonlyArray<BesContract>,
  tgtContracts: ReadonlyArray<BesContract>,
  curPending: ReadonlyArray<BesPendingContribution>,
  tgtPending: ReadonlyArray<BesPendingContribution>,
): void {
  const allContracts = acc.names.contracts;
  diffByKey(
    acc,
    curContracts,
    tgtContracts,
    (c) => c.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.besContract, DIFF_NUMERIC_KEYS.besContract),
    (c) => {
      const s = formatBesContractSummary(c);
      return {
        key: `besc:${c.id}`,
        kind: "bes_contract",
        kindLabel: "BES Sözleşmesi",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatBesContractSummary(prev);
      const sNext = formatBesContractSummary(next);
      return {
        key: `besc:${next.id}`,
        kind: "bes_contract",
        kindLabel: "BES Sözleşmesi",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeBesContractChanges(prev, next, acc.names),
      };
    },
  );

  diffByKey(
    acc,
    curPending,
    tgtPending,
    (p) => p.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.besPending, DIFF_NUMERIC_KEYS.besPending),
    (p) => {
      const s = formatBesPendingSummary(p, allContracts);
      return {
        key: `besp:${p.id}`,
        kind: "bes_pending",
        kindLabel: "BES Bekleyen Ödeme",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatBesPendingSummary(prev, allContracts);
      const sNext = formatBesPendingSummary(next, allContracts);
      return {
        key: `besp:${next.id}`,
        kind: "bes_pending",
        kindLabel: "BES Bekleyen Ödeme",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeBesPendingChanges(prev, next, acc.names),
      };
    },
  );
}

export function diffSecondaryCollections(
  acc: DiffAccumulator,
  params: {
    curTemplates: ReadonlyArray<RecurringCashflowTemplate>;
    tgtTemplates: ReadonlyArray<RecurringCashflowTemplate>;
    curDividends: ReadonlyArray<DividendRecordInput>;
    tgtDividends: ReadonlyArray<DividendRecordInput>;
    curPortfolios: ReadonlyArray<CustomPortfolio>;
    tgtPortfolios: ReadonlyArray<CustomPortfolio>;
    curCategories: ReadonlyArray<CustomCashflowCategory>;
    tgtCategories: ReadonlyArray<CustomCashflowCategory>;
    curQuickEntries: ReadonlyArray<QuickEntryRecord>;
    tgtQuickEntries: ReadonlyArray<QuickEntryRecord>;
    curSnapshots: ReadonlyArray<NetWorthSnapshot>;
    tgtSnapshots: ReadonlyArray<NetWorthSnapshot>;
  },
): void {
  diffByKey(
    acc,
    params.curTemplates,
    params.tgtTemplates,
    (t) => t.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.recurringTemplate, DIFF_NUMERIC_KEYS.recurringTemplate),
    (t) => {
      const s = formatRecurringTemplateSummary(t);
      return {
        key: `rec:${t.id}`,
        kind: "recurring_template",
        kindLabel: "Düzenli Şablon",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatRecurringTemplateSummary(prev);
      const sNext = formatRecurringTemplateSummary(next);
      return {
        key: `rec:${next.id}`,
        kind: "recurring_template",
        kindLabel: "Düzenli Şablon",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeTemplateChanges(prev, next, acc.names),
      };
    },
  );

  diffByKey(
    acc,
    params.curDividends,
    params.tgtDividends,
    (d) => d.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.dividend, DIFF_NUMERIC_KEYS.dividend),
    (d) => {
      const s = formatDividendSummary(d);
      return {
        key: `div:${d.id}`,
        kind: "dividend",
        kindLabel: "Temettü",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatDividendSummary(prev);
      const sNext = formatDividendSummary(next);
      return {
        key: `div:${next.id}`,
        kind: "dividend",
        kindLabel: "Temettü",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeDividendChanges(prev, next),
      };
    },
  );

  diffByKey(
    acc,
    params.curPortfolios,
    params.tgtPortfolios,
    (p) => p.id,
    (a, b) =>
      areRecordsSemanticallyEqual(
        { ...a, portfolioType: a.portfolioType ?? "genel" },
        { ...b, portfolioType: b.portfolioType ?? "genel" },
        DIFF_IGNORED_KEYS.portfolio,
      ),
    (p) => {
      const s = formatPortfolioSummary(p);
      return {
        key: `port:${p.id}`,
        kind: "portfolio",
        kindLabel: "Portföy",
        name: s.name,
        valueText: s.valueText,
      };
    },
    (prev, next) => ({
      key: `port:${next.id}`,
      kind: "portfolio",
      kindLabel: "Portföy",
      name: next.name,
      fieldChanges: describePortfolioChanges(prev, next),
    }),
  );

  diffByKey(
    acc,
    params.curCategories,
    params.tgtCategories,
    (c) => c.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.customCategory),
    (c) => ({
      key: `cat:${c.id}`,
      kind: "custom_category",
      kindLabel: "Özel Kategori",
      name: c.name,
      valueText: c.flow === "INCOME" ? "Gelir" : "Gider",
    }),
    (prev, next) => ({
      key: `cat:${next.id}`,
      kind: "custom_category",
      kindLabel: "Özel Kategori",
      name: next.name,
      fieldChanges: describeCategoryChanges(prev, next),
    }),
  );

  diffByKey(
    acc,
    params.curQuickEntries,
    params.tgtQuickEntries,
    (q) => q.id,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.quickEntry, DIFF_NUMERIC_KEYS.quickEntry),
    (q) => {
      const s = formatQuickEntrySummary(q);
      return {
        key: `qe:${q.id}`,
        kind: "quick_entry",
        kindLabel: "Hızlı Giriş",
        name: s.name,
        date: s.date,
        amount: s.amount,
      };
    },
    (prev, next) => {
      const sPrev = formatQuickEntrySummary(prev);
      const sNext = formatQuickEntrySummary(next);
      return {
        key: `qe:${next.id}`,
        kind: "quick_entry",
        kindLabel: "Hızlı Giriş",
        name: sNext.name,
        date: sNext.date,
        previousAmount: sPrev.amount,
        amount: sNext.amount,
        fieldChanges: describeQuickEntryChanges(prev, next, acc.names),
      };
    },
  );

  diffByKey(
    acc,
    params.curSnapshots,
    params.tgtSnapshots,
    (s) => s.month,
    (a, b) => areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.snapshot, DIFF_NUMERIC_KEYS.snapshot),
    (s) => {
      const f = formatSnapshotSummary(s);
      return {
        key: `snap:${s.month}`,
        kind: "snapshot",
        kindLabel: "Anlık Görüntü",
        name: f.name,
        date: f.date,
        amount: f.amount,
      };
    },
    (prev, next) => {
      const fPrev = formatSnapshotSummary(prev);
      const fNext = formatSnapshotSummary(next);
      return {
        key: `snap:${next.month}`,
        kind: "snapshot",
        kindLabel: "Anlık Görüntü",
        name: fNext.name,
        date: fNext.date,
        previousAmount: fPrev.amount,
        amount: fNext.amount,
      };
    },
  );
}
