"use client";

import React, { useState } from "react";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import type { QuickEntryEditPatch, QuickEntryRecord, SnapshotEditPatch } from "@/components/dashboard/recordTypes";
import { canonicalLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { PrivateNumberInput, RecordEditSheet, pickDraft } from "@/components/records/recordUi";
import type { NetWorthSnapshot } from "@/core/finance";

export function SnapshotEditSheet({
  snapshot,
  onClose,
  onSave,
}: {
  snapshot: NetWorthSnapshot;
  onClose: () => void;
  onSave: (patch: SnapshotEditPatch) => void;
}) {
  const { isPrivacyMode } = usePrivacy();
  const [month, setMonth] = useState(snapshot.month);
  const [netWorth, setNetWorth] = useState(isPrivacyMode ? "" : snapshot.netWorth);
  const [error, setError] = useState<string | null>(null);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      onSave({ month, netWorth: canonicalLocaleDecimal(pickDraft(netWorth, snapshot.netWorth, isPrivacyMode)) });
      if (!isVersionWriteBlocked()) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt güncellenemedi.");
    }
  };

  return (
    <RecordEditSheet title="Aylık net varlık kaydını düzenle" testId="snapshot-edit-sheet" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <label className="block text-xs text-slate-600">
          Ay
          <input className="input-field kr-tabular mt-1 w-full" value={month} onChange={(event) => setMonth(event.target.value)} data-testid="snapshot-edit-month" />
        </label>
        <PrivateNumberInput label="Net varlık (TL)" value={netWorth} masked={isPrivacyMode} testId="snapshot-edit-amount" onChange={setNetWorth} />
        {error ? <p className="kr-alert-error">{error}</p> : null}
        <button type="submit" className="kr-btn-primary" data-testid="snapshot-edit-save">Kaydet</button>
      </form>
    </RecordEditSheet>
  );
}

export function QuickEntryEditSheet({
  entry,
  onClose,
  onSave,
}: {
  entry: QuickEntryRecord;
  onClose: () => void;
  onSave: (patch: QuickEntryEditPatch) => void;
}) {
  const { isPrivacyMode } = usePrivacy();
  const [amount, setAmount] = useState(isPrivacyMode ? "" : entry.amount);
  const [tradeDate, setTradeDate] = useState(entry.tradeDate);
  const [fxAtTradeDate, setFx] = useState(isPrivacyMode ? "" : entry.fxAtTradeDate);
  const [error, setError] = useState<string | null>(null);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      onSave({
        amount: canonicalLocaleDecimal(pickDraft(amount, entry.amount, isPrivacyMode)),
        tradeDate,
        fxAtTradeDate: canonicalLocaleDecimal(pickDraft(fxAtTradeDate, entry.fxAtTradeDate, isPrivacyMode)),
      });
      if (!isVersionWriteBlocked()) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt güncellenemedi.");
    }
  };

  return (
    <RecordEditSheet title="Hızlı giriş kaydını düzenle" testId="quick-edit-sheet" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <PrivateNumberInput label="Tutar (TL)" value={amount} masked={isPrivacyMode} testId="quick-edit-amount" onChange={setAmount} />
        <label className="block text-xs text-slate-600">
          Alış tarihi
          <input className="input-field kr-tabular mt-1 w-full" type="date" value={tradeDate} onChange={(event) => setTradeDate(event.target.value)} data-testid="quick-edit-date" />
        </label>
        <PrivateNumberInput label="Alış USD/TRY kuru" value={fxAtTradeDate} masked={isPrivacyMode} testId="quick-edit-fx" onChange={setFx} />
        {error ? <p className="kr-alert-error">{error}</p> : null}
        <button type="submit" className="kr-btn-primary" data-testid="quick-edit-save">Kaydet</button>
      </form>
    </RecordEditSheet>
  );
}
