import { captureDriveAuthSessionStamp } from "@/lib/backup/driveAuthSessionStamp";
import { BackupError } from "@/lib/backup/backupEnvelope";
import {
  decryptEncryptedDriveBackup,
  MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH,
} from "@/lib/backup/encryptedDriveBackup";
import {
  downloadBackupFromDrive,
  inspectRemoteDriveBackupState,
} from "@/lib/backup/googleDriveBackup";
import {
  clearPendingDriveIntent,
  formatBackupErrorMessage,
  savePendingDriveIntent,
} from "./backupUiHelpers";
import { readDriveSyncMeta, updateDriveSyncMeta } from "./driveAutoSyncState";
import { resolveDriveAccessToken } from "./driveBackupFlowHelpers";
import { unlockDriveSessionPassphrase } from "./driveSessionMemory";

export type DrivePassphraseUnlockResult =
  | { ok: true }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; error: string };

function isUnlockSessionStale(startedEpoch: number, isCancelled: () => boolean): boolean {
  if (isCancelled()) return true;
  const meta = readDriveSyncMeta();
  return (meta.syncSessionEpoch ?? 0) !== startedEpoch || meta.accountSwitchInProgress === true;
}

function resolveNonEncryptedUnlockError(remoteKind: string): string {
  if (remoteKind === "empty" || remoteKind === "standard_plain") {
    return "Drive'da şifreli yedek yok; şifreli yedeklemeyi başlatmak için parolayla yedek alın.";
  }
  if (remoteKind === "unsupported_v2") {
    return "Drive yedeği bu sürümde desteklenmeyen v2 biçimindedir; kilit açılamadı.";
  }
  return "Drive'da doğrulanabilir bir şifreli yedek bulunamadı; mevcut verileriniz korundu.";
}

async function verifyRemoteEncryptedHead(
  token: string,
  remote: Awaited<ReturnType<typeof inspectRemoteDriveBackupState>>,
  passphrase: string,
): Promise<boolean> {
  if (remote.kind === "encrypted_v1" && remote.rawJson) {
    await decryptEncryptedDriveBackup(remote.rawJson, passphrase);
    return true;
  }
  if (remote.kind === "conflict_branches" && remote.hasEncryptedHistory) {
    const encryptedHeads = remote.heads.filter((h) => h.mode === "encrypted_v1");
    let lastError: unknown = null;
    for (const target of encryptedHeads) {
      try {
        const rawJson = remote.headRawJsons?.[target.id];
        if (rawJson) {
          await decryptEncryptedDriveBackup(rawJson, passphrase);
        } else {
          await downloadBackupFromDrive(token, { fileId: target.id, passphrase });
        }
        return true;
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError) throw lastError;
  }
  return false;
}

/**
 * Madde 7 (F07): Kullanicinin girdigi parolayi uzaktaki sifreli Drive basina karsi dogrular.
 * Dogruysa oturum kilidini acar; yanlissa yerel veriye ve Drive'a dokunmadan hata doner.
 * Parola asla gunluge yazilmaz veya localStorage'a kaydedilmez.
 */
export async function executeDrivePassphraseUnlock(params: {
  passphrase: string;
  isCancelled: () => boolean;
}): Promise<DrivePassphraseUnlockResult> {
  const trimmed = params.passphrase.trim();
  if (trimmed.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) {
    return {
      ok: false,
      error: `Yedek parolası en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.`,
    };
  }
  const startStamp = captureDriveAuthSessionStamp();
  const startedEpoch = startStamp.epoch;
  savePendingDriveIntent("connect", Date.now(), { sessionStamp: startStamp });
  try {
    const token = await resolveDriveAccessToken(false, startStamp);
    if (!token) {
      return { ok: false, cancelled: true };
    }
    clearPendingDriveIntent();
    if (isUnlockSessionStale(startedEpoch, params.isCancelled)) {
      return { ok: false, cancelled: true };
    }
    const remote = await inspectRemoteDriveBackupState(token);
    if (isUnlockSessionStale(startedEpoch, params.isCancelled)) {
      return { ok: false, cancelled: true };
    }
    const verifiedEncrypted = await verifyRemoteEncryptedHead(token, remote, trimmed);
    if (isUnlockSessionStale(startedEpoch, params.isCancelled)) {
      return { ok: false, cancelled: true };
    }
    if (!verifiedEncrypted) {
      return { ok: false, error: resolveNonEncryptedUnlockError(remote.kind) };
    }
    unlockDriveSessionPassphrase(trimmed);
    updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: false, lastSyncErrorAt: null });
    return { ok: true };
  } catch (error) {
    clearPendingDriveIntent();
    if (isUnlockSessionStale(startedEpoch, params.isCancelled)) {
      return { ok: false, cancelled: true };
    }
    if (
      error instanceof BackupError &&
      (error.code === "DECRYPTION_FAILED" || error.code === "INVALID_PASSPHRASE")
    ) {
      return {
        ok: false,
        error: "Parola yanlış: şifreli Google Drive yedeği açamadı. Mevcut verileriniz korundu.",
      };
    }
    return {
      ok: false,
      error: formatBackupErrorMessage(
        error,
        "Şifreli yedek parolası doğrulanamadı. Mevcut verileriniz korundu.",
      ),
    };
  }
}

export async function runUnlockDrivePassphraseAction(deps: {
  passphrase: string;
  isCancelled: () => boolean;
  setBusy: (busy: boolean) => void;
  setErrorMsg: (msg: string | null) => void;
  setDrivePassphrase: (value: string) => void;
  setSessionUnlocked: (unlocked: boolean) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
}): Promise<void> {
  deps.setBusy(true);
  deps.setErrorMsg(null);
  try {
    const res = await executeDrivePassphraseUnlock({
      passphrase: deps.passphrase,
      isCancelled: deps.isCancelled,
    });
    if (res.ok) {
      deps.setSessionUnlocked(true);
      deps.setDrivePassphrase("");
      deps.setErrorMsg(null);
      deps.showToast("Şifreli yedek kilidi açıldı; Drive yedeği kontrol ediliyor.", "success");
      void deps.triggerSmartPullCheck(true);
      return;
    }
    if (res.cancelled) return;
    deps.setErrorMsg(res.error);
    deps.showToast(res.error, "warning");
  } finally {
    deps.setBusy(false);
  }
}
