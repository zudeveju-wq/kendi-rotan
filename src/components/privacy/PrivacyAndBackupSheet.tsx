"use client";

import React, { useState } from "react";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";

export interface PrivacyAndBackupSheetProps {
  state: StoredAppState;
  onResetToDemo: () => void;
  onClearAll: () => void;
}

/**
 * Play Store Data Safety ve kullanici kontrolu icin anonim cihaz ozeti ve yedekleme karti.
 */
export function PrivacyAndBackupSheet({
  state,
  onResetToDemo,
  onClearAll,
}: PrivacyAndBackupSheetProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleExportJson = () => {
    if (typeof window === "undefined") {
      return;
    }
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kendi-rotan-yedek-${state.deviceId}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Yedek JSON dosyası cihazınıza indirildi.");
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">
          Anonimlik, Gizlilik ve Veri Kontrolü
        </h2>
        <p className="text-xs text-slate-500">
          E-posta, telefon numarası, reklam SDK&apos;sı veya üçüncü parti izleyici yoktur.
          Verileriniz cihazınızda saklanır.
        </p>
      </div>

      <div className="kr-alert-info space-y-1">
        <p className="text-xs font-semibold text-slate-800">
          Anonim Cihaz Kimliği: <span className="font-mono">{state.deviceId}</span>
        </p>
        <p className="text-xs text-slate-600">
          Play Store ve PWA standartlarına uygun olarak tüm verilerinizi tek dokunuşla dışa
          aktarabilir veya tamamen silebilirsiniz.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={handleExportJson} className="kr-btn-primary">
          Veriyi Dışa Aktar (JSON)
        </button>

        <button
          type="button"
          onClick={() => {
            onResetToDemo();
            setConfirmClear(false);
            setStatusMsg("Örnek başlangıç portföyü geri yüklendi.");
          }}
          className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          Örnek Veriye Dön
        </button>

        {!confirmClear ? (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-rose-800 hover:bg-rose-100"
          >
            Tüm Veriyi Sil
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClearAll();
              setConfirmClear(false);
              setStatusMsg("Tüm portföy ve nakit akışı kayıtları cihazdan silindi.");
            }}
            className="kr-touch-btn rounded-md border border-slate-300 bg-rose-100 px-3 py-1.5 text-sm font-semibold text-rose-800"
          >
            Silmeyi Onayla
          </button>
        )}
      </div>

      {statusMsg ? <p className="text-xs font-medium text-slate-700">{statusMsg}</p> : null}
    </section>
  );
}
