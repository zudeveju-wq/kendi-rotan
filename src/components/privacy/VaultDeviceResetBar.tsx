"use client";

import React, { useState } from "react";

export interface VaultDeviceResetBarProps {
  onResetToDemo: () => void;
  onClearAll: () => void;
}

export function VaultDeviceResetBar({
  onResetToDemo,
  onClearAll,
}: VaultDeviceResetBarProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
      <button
        type="button"
        onClick={() => {
          setConfirmClear(false);
          onResetToDemo();
        }}
        data-testid="reset-demo-btn"
        className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
      >
        Örnek Veriye Dön
      </button>
      {!confirmClear ? (
        <button
          type="button"
          onClick={() => setConfirmClear(true)}
          data-testid="clear-all-btn"
          className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-rose-800 hover:bg-rose-100"
        >
          Tüm Veriyi Sil
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setConfirmClear(false);
            onClearAll();
          }}
          data-testid="confirm-clear-btn"
          className="kr-touch-btn rounded-md border border-slate-300 bg-rose-100 px-3 py-1.5 text-sm font-semibold text-rose-800"
        >
          Silmeyi Onayla
        </button>
      )}
    </div>
  );
}
