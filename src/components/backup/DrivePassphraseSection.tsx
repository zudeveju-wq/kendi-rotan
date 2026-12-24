"use client";

import React from "react";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";

export interface DrivePassphraseSectionProps {
  drivePassphrase: string;
  onChangePassphrase: (value: string) => void;
  passphraseOpen: boolean;
  onTogglePassphraseOpen: () => void;
  e2eeEnabled: boolean;
  e2eeSyncPaused?: boolean;
  sessionUnlocked: boolean;
  onLockSession: () => void;
  onUnlockSession?: () => void;
  unlockBusy?: boolean;
  unlockDisabled?: boolean;
}

function PassphraseInputRow(props: {
  drivePassphrase: string;
  onChangePassphrase: (value: string) => void;
  showUnlock: boolean;
  canUnlock: boolean;
  unlockBusy: boolean;
  onUnlockSession?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="password"
        autoComplete="new-password"
        aria-label="Gelişmiş gizlilik yedek parolası"
        minLength={MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH}
        value={props.drivePassphrase}
        onChange={(e) => props.onChangePassphrase(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && props.canUnlock) {
            e.preventDefault();
            props.onUnlockSession?.();
          }
        }}
        placeholder={`İsteğe bağlı: en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakterlik şifreleme parolası`}
        data-testid="drive-e2ee-passphrase-input"
        className="min-w-[200px] flex-1 min-h-[48px] rounded-md border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900"
      />
      {props.showUnlock ? (
        <button
          type="button"
          disabled={!props.canUnlock}
          onClick={props.onUnlockSession}
          data-testid="drive-e2ee-unlock-btn"
          className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 py-2 text-xs font-semibold"
        >
          {props.unlockBusy ? "Doğrulanıyor..." : "Kilidi aç"}
        </button>
      ) : null}
    </div>
  );
}

export function DrivePassphraseSection({
  drivePassphrase,
  onChangePassphrase,
  passphraseOpen,
  onTogglePassphraseOpen,
  e2eeEnabled,
  e2eeSyncPaused = false,
  sessionUnlocked,
  onLockSession,
  onUnlockSession,
  unlockBusy = false,
  unlockDisabled = false,
}: DrivePassphraseSectionProps) {
  const trimmedLen = drivePassphrase.trim().length;
  const isPassphraseTooShort =
    trimmedLen > 0 && trimmedLen < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;
  const canUnlock =
    !sessionUnlocked &&
    Boolean(onUnlockSession) &&
    !unlockBusy &&
    !unlockDisabled &&
    trimmedLen >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;

  return (
    <div className="rounded-md border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="space-y-0.5">
          <span className="block text-xs font-semibold leading-relaxed text-slate-900">
            Gelişmiş Gizlilik — İsteğe Bağlı Şifreli Yedekleme
          </span>
          <span
            role="status"
            data-testid="drive-session-status-badge"
            className="block text-[11px] text-slate-600"
          >
            {sessionUnlocked
              ? "Gelişmiş Gizlilik bu oturumda açık. Uygulama kapanınca veya kilitlenince tekrar parola gerekir."
              : e2eeEnabled
                ? "Bu yedek için Gelişmiş Gizlilik (şifreli) koruma aktif; şifresiz gönderim kapalıdır."
                : "Standart yedekleme için parola gerekmez. Ek gizlilik isterseniz cihaz içi şifreleme ekleyebilirsiniz."}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sessionUnlocked ? (
            <button
              type="button"
              onClick={onLockSession}
              data-testid="drive-session-lock-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-2 text-xs font-semibold"
            >
              Oturumu Kilitle
            </button>
          ) : null}
          <button
            type="button"
            onClick={onTogglePassphraseOpen}
            aria-expanded={passphraseOpen}
            data-testid="drive-e2ee-passphrase-toggle"
            className="kr-touch-btn min-h-[48px] px-3 py-2 text-xs font-semibold text-slate-700 underline underline-offset-2"
          >
            {passphraseOpen ? "Gizle" : "Parola Ekle / Çöz"}
          </button>
        </div>
      </div>

      {passphraseOpen ? (
        <div className="space-y-2 pt-0.5">
          <PassphraseInputRow
            drivePassphrase={drivePassphrase}
            onChangePassphrase={onChangePassphrase}
            showUnlock={!sessionUnlocked && Boolean(onUnlockSession) && (e2eeEnabled || e2eeSyncPaused)}
            canUnlock={canUnlock}
            unlockBusy={unlockBusy}
            onUnlockSession={onUnlockSession}
          />
          {isPassphraseTooShort ? (
            <p
              role="status"
              data-testid="drive-e2ee-passphrase-validation"
              className="text-[11px] font-medium text-amber-800"
            >
              Yedek parolası en az {MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.
            </p>
          ) : null}
          <p className="text-[11px] text-slate-600">
            Parola belirlediğinizde yedeğiniz cihazınızdan çıkmadan şifrelenir (AES-256-GCM +
            Argon2id). Google hesabınız tek başına şifreli yedeği açamaz; yeni cihazda aynı
            parolayı girmeniz gerekir. Parola unutulursa şifreli yedek kurtarılamaz.
          </p>
        </div>
      ) : null}
    </div>
  );
}
