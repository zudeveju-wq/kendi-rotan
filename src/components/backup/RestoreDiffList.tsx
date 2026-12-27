"use client";

import React, { useState } from "react";
import { MaskedAmount, MaskedMetric, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK } from "@/core/finance";
import { decimalsEqual } from "./backupDiffFormatters";
import type { BackupDiffEntry, BackupDiffFieldValue, BackupDiffResult } from "./backupDiffTypes";

const INITIAL_GROUP_LIMIT = 5;

export interface RestoreDiffListProps {
  diff: BackupDiffResult;
  mode: "preview" | "conflict_prompt";
}

interface DiffGroupProps {
  groupKey: "added" | "removed" | "changed" | "other";
  title: string;
  entries: ReadonlyArray<BackupDiffEntry>;
  toneClass: string;
  showTransition: boolean;
}

function FieldValue({ value }: { value: BackupDiffFieldValue }) {
  if (value.type === "text") return <span className="break-words">{value.text}</span>;
  if (value.type === "quantity") return <MaskedMetric value={value.amount} />;
  if (value.type === "unitPrice") {
    return <MaskedUnitPrice amount={value.amount} currency={value.currency} />;
  }
  return <MaskedAmount amount={value.amount} currency={value.currency} />;
}

function hasAmountChanged(entry: BackupDiffEntry): boolean {
  const previous = entry.previousAmount;
  const next = entry.amount;
  if (!previous || !next) return false;
  return previous.currency !== next.currency || !decimalsEqual(previous.amount, next.amount);
}

function ChangedEntryValue({ entry }: { entry: BackupDiffEntry }) {
  const { isPrivacyMode } = usePrivacy();
  // Sablonda tutar aya baglidir; hangi ayin degistigi alan satirinda yazar
  const amountCarriesMonth = entry.kind === "recurring_template";
  if (!amountCarriesMonth && entry.previousAmount && entry.amount && hasAmountChanged(entry)) {
    return (
      <span className="kr-tabular inline-flex flex-wrap items-center gap-1 font-semibold text-slate-900">
        <MaskedAmount amount={entry.previousAmount.amount} currency={entry.previousAmount.currency} />
        <span aria-hidden="true">→</span>
        <MaskedAmount amount={entry.amount.amount} currency={entry.amount.currency} />
      </span>
    );
  }
  const first = entry.fieldChanges?.[0];
  if (first) {
    const others = (entry.fieldChanges?.length ?? 1) - 1;
    return (
      <span data-testid="restore-diff-field" className="kr-tabular break-words text-slate-700">
        {first.label}: <FieldValue value={first.previous} /> → <FieldValue value={first.next} />
        {others > 0 ? ` ve ${others} alan daha` : null}
      </span>
    );
  }
  if (entry.previousValueText || entry.valueText) {
    // Taninmayan alanin icinde tutar olabilir; gizlilik modunda tamami gizlenir
    const hidden = isPrivacyMode && entry.kind === "other";
    return (
      <span className="kr-tabular break-words text-slate-700">
        {hidden ? PRIVACY_MASK : `${entry.previousValueText ?? "—"} → ${entry.valueText ?? "—"}`}
      </span>
    );
  }
  return <span className="text-slate-700">Ayrıntısı değişti</span>;
}

function SingleEntryValue({ entry }: { entry: BackupDiffEntry }) {
  if (entry.amount) {
    return (
      <span className="kr-tabular font-semibold text-slate-900">
        {entry.quantity ? (
          <>
            <MaskedMetric value={entry.quantity} /> adet ·{" "}
          </>
        ) : null}
        <MaskedAmount amount={entry.amount.amount} currency={entry.amount.currency} />
      </span>
    );
  }
  if (entry.valueText) {
    return <span className="kr-tabular break-words text-slate-700">{entry.valueText}</span>;
  }
  return null;
}

function DiffGroupSection({
  groupKey,
  title,
  entries,
  toneClass,
  showTransition,
}: DiffGroupProps) {
  const [expanded, setExpanded] = useState(false);
  if (entries.length === 0) {
    return null;
  }
  const visible = expanded ? entries : entries.slice(0, INITIAL_GROUP_LIMIT);
  const remaining = entries.length - INITIAL_GROUP_LIMIT;

  return (
    <div
      data-testid={`restore-diff-group-${groupKey}`}
      className={`rounded-md border p-2.5 space-y-2 ${toneClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-900">
          {title} ({entries.length})
        </p>
      </div>
      <ul className="space-y-1.5">
        {visible.map((entry) => (
          <li
            key={entry.key}
            data-testid="restore-diff-row"
            data-diff-kind={entry.kind}
            className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          >
            <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                {entry.kindLabel}
              </span>
              <span className="font-medium text-slate-900 break-words">{entry.name}</span>
              {entry.date ? (
                <span className="kr-tabular text-[11px] text-slate-500">({entry.date})</span>
              ) : null}
            </div>
            <div className="min-w-0 max-w-full text-right">
              {showTransition ? <ChangedEntryValue entry={entry} /> : <SingleEntryValue entry={entry} />}
            </div>
          </li>
        ))}
      </ul>
      {remaining > 0 ? (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          data-testid={`restore-diff-toggle-${groupKey}`}
          className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-1.5 text-xs font-semibold"
        >
          {expanded ? "Daha az göster" : `Tümünü göster (${entries.length})`}
        </button>
      ) : null}
    </div>
  );
}

export function RestoreDiffList({ diff, mode }: RestoreDiffListProps) {
  const labels =
    mode === "conflict_prompt"
      ? {
          added: "Yalnız Drive'da",
          removed: "Yalnız bu cihazda",
          changed: "İkisinde farklı",
        }
      : {
          added: "Eklenecek",
          removed: "Listeden kalkacak",
          changed: "Değişecek",
        };

  return (
    <div data-testid="restore-diff-list" className="space-y-2.5 min-w-0">
      {!diff.hasVisibleChanges ? (
        <p
          data-testid="restore-diff-no-visible-changes"
          className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
        >
          Kayıtlarda görünür fark yok
        </p>
      ) : (
        <div className="space-y-2">
          <DiffGroupSection
            groupKey="added"
            title={labels.added}
            entries={diff.added}
            toneClass="border-emerald-300 bg-emerald-50"
            showTransition={false}
          />
          <DiffGroupSection
            groupKey="removed"
            title={labels.removed}
            entries={diff.removed}
            toneClass="border-rose-300 bg-rose-50"
            showTransition={false}
          />
          <DiffGroupSection
            groupKey="changed"
            title={labels.changed}
            entries={diff.changed}
            toneClass="border-amber-300 bg-amber-50"
            showTransition={true}
          />
          <DiffGroupSection
            groupKey="other"
            title="Diğer değişiklikler"
            entries={diff.otherChanges}
            toneClass="border-slate-300 bg-slate-50"
            showTransition={true}
          />
        </div>
      )}
      <p
        data-testid="restore-diff-unchanged"
        className="text-xs font-medium text-slate-600 kr-tabular"
      >
        Aynı kalacak: {diff.unchangedCount} kayıt
      </p>
    </div>
  );
}
