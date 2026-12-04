"use client";

import React from "react";

export interface VaultCredentialsFormProps {
  recoveryCode: string;
  passphrase: string;
  showPassphrase: boolean;
  isFreshGeneratedKey: boolean;
  copied: boolean;
  busyAction: string | null;
  onRecoveryCodeChange: (value: string) => void;
  onPassphraseChange: (value: string) => void;
  onToggleShowPassphrase: () => void;
  onGenerateCode: () => void;
  onCopyCode: () => void;
  onSubmitSync: (event: React.FormEvent<HTMLFormElement>) => void;
  onDownloadEncryptedBackup: () => void;
  onOpenRecoveryCard: () => void;
}

/**
 * Tarayici ve telefon Sifre Yoneticisi (iCloud Keychain, Google Password Manager, Bitwarden vb.)
 * uyumlu Zero-Knowledge kasa kimlik formu ve tek tikla yedekleme/kurtarma karti aksiyonlari.
 */
export function VaultCredentialsForm({
  recoveryCode,
  passphrase,
  showPassphrase,
  isFreshGeneratedKey,
  copied,
  busyAction,
  onRecoveryCodeChange,
  onPassphraseChange,
  onToggleShowPassphrase,
  onGenerateCode,
  onCopyCode,
  onSubmitSync,
  onDownloadEncryptedBackup,
  onOpenRecoveryCard,
}: VaultCredentialsFormProps) {
  return (
    <form
      onSubmit={onSubmitSync}
      method="post"
      autoComplete="on"
      data-testid="vault-credentials-form"
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="vault-recovery-code" className="block text-xs font-semibold text-slate-800">
            Kasa Anahtarı (XXXX-XXXX-XXXX-XXXX)
          </label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input
              id="vault-recovery-code"
              name="username"
              data-testid="vault-recovery-code-input"
              type="text"
              value={recoveryCode}
              onChange={(e) => onRecoveryCodeChange(e.target.value)}
              placeholder="Örn: ABCD-EFGH-JKLM-NPQR"
              className="input-field min-w-0 flex-1 font-mono"
              autoComplete="username"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
            />
            <button
              type="button"
              onClick={onGenerateCode}
              data-testid="vault-generate-code-btn"
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Anahtar Üret
            </button>
            <button
              type="button"
              onClick={onCopyCode}
              disabled={!recoveryCode.trim() || busyAction !== null}
              data-testid="vault-copy-code-btn"
              aria-label="Kasa anahtarını kopyala"
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              {copied ? "Kopyalandı" : "Kopyala"}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="vault-passphrase" className="block text-xs font-semibold text-slate-800">
            Ek Kasa Parolası (Opsiyonel — Yalnızca Yerel E2EE)
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="vault-passphrase"
              name="password"
              data-testid="vault-passphrase-input"
              type={showPassphrase ? "text" : "password"}
              value={passphrase}
              onChange={(e) => onPassphraseChange(e.target.value)}
              placeholder="İsteğe bağlı ek kasa parolası"
              className="input-field min-w-0 flex-1"
              autoComplete={isFreshGeneratedKey ? "new-password" : "current-password"}
            />
            <button
              type="button"
              onClick={onToggleShowPassphrase}
              data-testid="vault-toggle-passphrase-btn"
              aria-label={showPassphrase ? "Ek kasa parolasını gizle" : "Ek kasa parolasını göster"}
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {showPassphrase ? "Gizle" : "Göster"}
            </button>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-slate-500">
        Tarayıcı veya telefonunuzun Şifre Yöneticisi (iCloud Keychain, Google Şifre Yöneticisi,
        Bitwarden vb.) bu formu yerel olarak kaydedebilir; anahtarınız sunucuya asla gönderilmez.
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busyAction !== null}
          data-testid="vault-sync-btn"
          className="kr-btn-primary"
        >
          {busyAction === "sync" ? "Şifreleniyor..." : "Kasayı Şifrele & Senkronize Et"}
        </button>
        <button
          type="button"
          onClick={onDownloadEncryptedBackup}
          disabled={busyAction !== null}
          data-testid="vault-download-backup-btn"
          className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
        >
          {busyAction === "download" ? "Hazırlanıyor..." : "Şifreli Yedek İndir (.json)"}
        </button>
        <button
          type="button"
          onClick={onOpenRecoveryCard}
          disabled={busyAction !== null}
          data-testid="vault-recovery-card-btn"
          className="kr-touch-btn rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
        >
          Kasa Kurtarma Kartı
        </button>
      </div>
    </form>
  );
}
