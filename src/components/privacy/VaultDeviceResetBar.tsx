"use client";

import React, { useState } from "react";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";

export interface VaultDeviceResetBarProps {
  onResetToDemo: () => void;
  onClearAll: () => void;
  onDeleteCloudVault?: () => void;
  deletingCloudVault?: boolean;
  busy?: boolean;
}

export function VaultDeviceResetBar({
  onResetToDemo,
  onClearAll,
  onDeleteCloudVault,
  deletingCloudVault = false,
  busy = false,
}: VaultDeviceResetBarProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setConfirmClear(false);
          onResetToDemo();
        }}
        data-testid="reset-demo-btn"
        className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60"
      >
        Örnek Veriye Dön
      </button>
      {!confirmClear ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirmClear(true)}
          data-testid="clear-all-btn"
          className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-60"
        >
          Tüm Veriyi Sil
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setConfirmClear(false);
            onClearAll();
          }}
          data-testid="confirm-clear-btn"
          className="kr-touch-btn rounded-md border border-slate-300 bg-rose-100 px-3 py-1.5 text-sm font-semibold text-rose-800 disabled:opacity-60"
        >
          Silmeyi Onayla
        </button>
      )}
      {onDeleteCloudVault ? (
        <InlineConfirmButton
          label={deletingCloudVault ? "Bulut Kasası Siliniyor..." : "Bulut Kasasını Sil"}
          confirmLabel="Bulut Kasasını Kalıcı Sil"
          cancelLabel="Vazgeç"
          onConfirm={onDeleteCloudVault}
          disabled={busy}
          testId="delete-cloud-vault-btn"
          confirmTestId="confirm-delete-cloud-vault-btn"
          cancelTestId="cancel-delete-cloud-vault-btn"
          className="kr-btn-danger-soft kr-touch-btn min-h-[48px] px-3 py-1.5 text-sm font-medium"
        />
      ) : null}
    </div>
  );
}
