"use client";

import React, { useEffect, useRef } from "react";

export interface VaultCredentialsFormProps {
  recoveryCode: string;
  passphrase: string;
  showPassphrase: boolean;
  isFreshGeneratedKey?: boolean;
  copied: boolean;
  busyAction: string | null;
  onRecoveryCodeChange: (value: string) => void;
  onPassphraseChange: (value: string) => void;
  onToggleShowPassphrase: () => void;
  onGenerateCode: () => void;
  onCopyCode: () => void;
  onClearSessionKey?: () => void;
  onSubmitSync: (event: React.FormEvent<HTMLFormElement>) => void;
  onDownloadEncryptedBackup: () => void;
  onOpenRecoveryCard: () => void;
  errorMessage?: string | null;
  showGenerateButton?: boolean;
  showSyncActions?: boolean;
}

/**
 * Tarayici gizli otomatik doldurmasindan korunan Zero-Knowledge kasa kimlik formu
 * ve tek tikla yedekleme/kurtarma karti aksiyonlari.
 */
export function VaultCredentialsForm({
  recoveryCode,
  passphrase,
  showPassphrase,
  copied,
  busyAction,
  onRecoveryCodeChange,
  onPassphraseChange,
  onToggleShowPassphrase,
  onGenerateCode,
  onCopyCode,
  onClearSessionKey,
  onSubmitSync,
  onDownloadEncryptedBackup,
  onOpenRecoveryCard,
  errorMessage = null,
  showGenerateButton = true,
  showSyncActions = true,
}: VaultCredentialsFormProps) {
  const hasPassphrase = passphrase.trim().length > 0;
  const recoveryInputRef = useRef<HTMLInputElement | null>(null);
  const passphraseInputRef = useRef<HTMLInputElement | null>(null);

  const isPassphraseError = Boolean(errorMessage && /parola|şifre çöz/i.test(errorMessage));
  const isRecoveryCodeError = Boolean(
    errorMessage && !isPassphraseError && /anahtar|biçim|XXXX|kurtarma/i.test(errorMessage),
  );

  useEffect(() => {
    if (isRecoveryCodeError) {
      recoveryInputRef.current?.focus();
    } else if (isPassphraseError) {
      passphraseInputRef.current?.focus();
    }
  }, [errorMessage, isPassphraseError, isRecoveryCodeError]);

  return (
    <form
      onSubmit={showSyncActions ? onSubmitSync : (event) => event.preventDefault()}
      method="post"
      autoComplete="off"
      data-testid="vault-credentials-form"
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col">
          <label
            htmlFor="vault-recovery-code"
            className="block text-xs font-semibold text-slate-800"
            style={isRecoveryCodeError ? { color: "var(--negative-text)" } : undefined}
          >
            Kasa Anahtarı (XXXX-XXXX-XXXX-XXXX)
          </label>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input
              ref={recoveryInputRef}
              id="vault-recovery-code"
              name="vault-recovery-code"
              data-testid="vault-recovery-code-input"
              data-lpignore="true"
              type="text"
              value={recoveryCode}
              onChange={(e) => onRecoveryCodeChange(e.target.value)}
              placeholder="Örn: ABCD-EFGH-JKLM-NPQR"
              aria-invalid={isRecoveryCodeError || undefined}
              aria-describedby={isRecoveryCodeError ? "vault-recovery-code-error" : undefined}
              className={`input-field min-h-[48px] min-w-0 flex-1 font-mono ${isRecoveryCodeError ? "kr-input-error" : ""}`}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
            />
            {showGenerateButton ? (
              <button
                type="button"
                onClick={onGenerateCode}
                data-testid="vault-generate-code-btn"
                className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                Anahtar Üret
              </button>
            ) : null}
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
          {isRecoveryCodeError ? (
            <p
              id="vault-recovery-code-error"
              data-testid="vault-recovery-code-error"
              className="mt-1.5 text-xs font-semibold"
              style={{ color: "var(--negative-text)" }}
            >
              {errorMessage}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col">
          <label
            htmlFor="vault-passphrase"
            className="block text-xs font-semibold text-slate-800"
            style={isPassphraseError ? { color: "var(--negative-text)" } : undefined}
          >
            Ek Kasa Parolası (Opsiyonel — Yalnızca Yerel E2EE)
          </label>
          <div className="mt-1 flex items-center gap-2">
            <input
              ref={passphraseInputRef}
              id="vault-passphrase"
              name="vault-passphrase"
              data-testid="vault-passphrase-input"
              data-lpignore="true"
              type={showPassphrase ? "text" : "password"}
              value={passphrase}
              onChange={(e) => onPassphraseChange(e.target.value)}
              placeholder="İsteğe bağlı ek kasa parolası"
              aria-invalid={isPassphraseError || undefined}
              aria-describedby={isPassphraseError ? "vault-passphrase-error" : undefined}
              className={`input-field min-h-[48px] min-w-0 flex-1 ${isPassphraseError ? "kr-input-error" : ""}`}
              autoComplete="off"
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
          {isPassphraseError ? (
            <p
              id="vault-passphrase-error"
              data-testid="vault-passphrase-error"
              className="mt-1.5 text-xs font-semibold"
              style={{ color: "var(--negative-text)" }}
            >
              {errorMessage}
            </p>
          ) : null}
          {hasPassphrase ? (
            <p
              data-testid="vault-passphrase-active-badge"
              className="mt-1.5 inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
            >
              Ek parola aktif — diğer cihazda da aynı parolayı girmelisiniz
            </p>
          ) : null}
        </div>
      </div>

      <p className="text-[11px] text-slate-500">
        Kasa anahtarınız yalnızca bu tarayıcı sekmesi açıkken bellekte tutulur ve sekme kapanınca
        silinir; sunucuya veya kalıcı depolamaya düz metin olarak asla yazılmaz.
      </p>

      <div className="flex flex-wrap gap-2">
        {showSyncActions ? (
          <>
            <button
              type="submit"
              disabled={busyAction !== null}
              data-testid="vault-sync-btn"
              className="kr-btn-primary kr-tabular"
            >
              {busyAction === "sync" ? "Şifreleniyor..." : "Kasayı Şifrele & Senkronize Et"}
            </button>
            <button
              type="button"
              onClick={onDownloadEncryptedBackup}
              disabled={busyAction !== null}
              data-testid="vault-download-backup-btn"
              className="kr-touch-btn kr-tabular rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              {busyAction === "download" ? "Hazırlanıyor..." : "Şifreli Yedek İndir (.json)"}
            </button>
            <button
              type="button"
              onClick={onOpenRecoveryCard}
              disabled={busyAction !== null}
              data-testid="vault-recovery-card-btn"
              className="kr-touch-btn kr-tabular rounded-md border px-3 text-sm font-semibold"
              style={{
                borderColor: "var(--positive)",
                backgroundColor: "var(--positive-soft)",
                color: "var(--positive-text)",
              }}
            >
              Kasa Kurtarma Kartı
            </button>
          </>
        ) : null}
        {onClearSessionKey && (recoveryCode.trim().length > 0 || hasPassphrase) ? (
          <button
            type="button"
            onClick={onClearSessionKey}
            disabled={busyAction !== null}
            data-testid="vault-clear-session-btn"
            className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Oturumdan Temizle
          </button>
        ) : null}
      </div>
      {errorMessage ? (
        <p role="alert" data-testid="vault-error-msg" className="kr-alert-error">
          {errorMessage}
        </p>
      ) : null}
    </form>
  );
}
