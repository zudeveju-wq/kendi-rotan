"use client";

import React, { useState } from "react";
import { generateVaultRecoveryCodeV2 } from "@/core/crypto";

export interface VaultRecoverySetupPreviewProps {
  /** Sentetik testler icin onceden uretilmis 160-bit kurtarma kodu verilebilir. */
  initialRecoveryCode?: string;
  /** Kullanici kodu kaydettigini onayladiginda cagrilir; uzak yazim tetiklemez. */
  onConfirmSaved?: (recoveryCode: string) => void;
}

/**
 * Yalitilmis bagimsiz kurtarma kodu kurulum deneyimi (Paket 3.2.1-1).
 *
 * Bilincli sinir:
 * - Geri dondurulemez kurulum veya ortak Drive/localStorage yazimi YAPMAZ.
 * - Kullaniciya teknik jargon yuklemeden yedege nasil ulasilacagini ve iki yolun
 *   birlikte kaybolmasi halindeki riski sade Turkce ile aciklar.
 */
export function VaultRecoverySetupPreview({
  initialRecoveryCode,
  onConfirmSaved,
}: VaultRecoverySetupPreviewProps) {
  const [recoveryCode, setRecoveryCode] = useState<string | null>(initialRecoveryCode ?? null);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGenerate = () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setConfirmedSaved(false);
    try {
      const code = generateVaultRecoveryCodeV2();
      setRecoveryCode(code);
      setStatusMessage("Yeni bağımsız kurtarma kodunuz cihazınızda oluşturuldu.");
    } catch {
      setErrorMessage("Bu tarayıcıda güvenli kurtarma kodu oluşturulamadı.");
    }
  };

  const handleCopy = async () => {
    if (!recoveryCode) return;
    setErrorMessage(null);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(recoveryCode);
        setStatusMessage("Kurtarma kodu panoya kopyalandı. Güvenli bir yere kaydedin.");
      } else {
        setErrorMessage("Panoya kopyalama bu tarayıcıda desteklenmiyor; kodu elle not alın veya indirin.");
      }
    } catch {
      setErrorMessage("Panoya kopyalanamadı; kodu elle not alın veya metin dosyası olarak indirin.");
    }
  };

  const handleDownloadTxt = () => {
    if (!recoveryCode || typeof document === "undefined" || typeof URL === "undefined") return;
    setErrorMessage(null);
    try {
      const content = [
        "Kendi Rotan — Bağımsız Kurtarma Kodu",
        "",
        `Kurtarma Kodu: ${recoveryCode}`,
        "",
        "Önemli Hatırlatma:",
        "- Yedeğiniz seçtiğiniz Google hesabında bulunur.",
        "- Yedeğinizi kasa parolanızla veya bu kurtarma koduyla açabilirsiniz.",
        "- Hem kasa parolanız hem de bu kurtarma kodu kaybolursa verileriniz kurtarılamaz.",
      ].join("\n");
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "kendi-rotan-kurtarma-kodu.txt";
      anchor.click();
      URL.revokeObjectURL(url);
      setStatusMessage("Kurtarma kodu metin dosyası olarak indirildi.");
    } catch {
      setErrorMessage("Kurtarma kodu dosyası indirilemedi; kodu güvenli bir yere elle yazın.");
    }
  };

  const handleContinue = () => {
    if (!recoveryCode || !confirmedSaved) return;
    onConfirmSaved?.(recoveryCode);
    setStatusMessage("Kurtarma kodu kaydı onaylandı.");
  };

  return (
    <section
      aria-label="Bağımsız Kurtarma Kodu Kurulumu"
      data-testid="vault-recovery-setup-preview"
      className="kr-card p-4 space-y-4"
    >
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-slate-900">
          Bağımsız Kurtarma Kodunuzu Kaydedin
        </h3>
        <p className="text-xs leading-relaxed text-slate-600">
          Telefonunuzu değiştirirseniz veya kasa parolanızı unutursanız verilerinize yeniden
          ulaşabilmek için bu kurtarma kodunu güvenli bir yere kaydedin.
        </p>
      </div>

      <ul className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
        <li>• Yedeğiniz seçtiğiniz Google hesabıyla bulunur.</li>
        <li>• Yedeğinizi kasa parolanızla veya bu kurtarma koduyla açabilirsiniz.</li>
        <li className="font-medium text-amber-800">
          • Hem kasa parolanız hem de kurtarma kodunuz kaybolursa verileriniz kurtarılamaz.
        </li>
      </ul>

      {!recoveryCode ? (
        <button
          type="button"
          onClick={handleGenerate}
          data-testid="vault-recovery-generate-btn"
          className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
        >
          Kurtarma Kodu Oluştur
        </button>
      ) : (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-300 bg-white p-3">
            <p className="text-[11px] font-medium text-slate-600">Kurtarma Kodunuz</p>
            <code
              data-testid="vault-recovery-code-value"
              className="mt-1 block break-all font-mono text-sm font-semibold tracking-wider text-slate-900 kr-tabular"
            >
              {recoveryCode}
            </code>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              data-testid="vault-recovery-copy-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-xs font-semibold"
            >
              Kodu Kopyala
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              data-testid="vault-recovery-download-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-xs font-semibold"
            >
              Metin Dosyası İndir (.txt)
            </button>
          </div>

          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800">
            <input
              type="checkbox"
              checked={confirmedSaved}
              onChange={(e) => setConfirmedSaved(e.target.checked)}
              data-testid="vault-recovery-confirm-checkbox"
              className="h-5 w-5 shrink-0"
            />
            <span>
              Kurtarma kodumu güvenli bir yere kaydettim ve hem parolamı hem kodumu kaybedersem
              verilerimin kurtarılamayacağını anladım.
            </span>
          </label>

          <button
            type="button"
            disabled={!confirmedSaved}
            onClick={handleContinue}
            data-testid="vault-recovery-continue-btn"
            className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            Kaydettiğimi Onayla
          </button>
        </div>
      )}

      {statusMessage ? (
        <p role="status" data-testid="vault-recovery-status" className="text-xs font-medium text-slate-700">
          {statusMessage}
        </p>
      ) : null}

      {errorMessage ? (
        <p role="alert" data-testid="vault-recovery-error" className="kr-alert-error text-xs">
          {errorMessage}
        </p>
      ) : null}
    </section>
  );
}
