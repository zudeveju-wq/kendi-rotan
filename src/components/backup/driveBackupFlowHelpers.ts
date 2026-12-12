import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import {
  BackupError,
  createBackupEnvelope,
  summarizeBackupEnvelope,
  type BackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import {
  createEncryptedDriveBackup,
  isEncryptedDriveBackup,
  type EncryptedDriveBackupPackage,
} from "@/lib/backup/encryptedDriveBackup";
import {
  authorizeGoogleDrive,
  clearGoogleDriveToken,
  disconnectGoogleDrive,
  downloadBackupFromDrive,
  trySilentAccessToken,
  type DriveAuthResult,
} from "@/lib/backup/googleDriveBackup";
import {
  savePendingDriveIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import {
  enableDriveAutoSyncOnFirstConnect,
  isLocalDataNewerThanBackup,
  markDriveDisconnected,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";

export type DriveRestoreOutcome =
  | { kind: "immediate"; envelope: BackupEnvelope; remoteModifiedTime?: string | null }
  | { kind: "preview"; preview: PendingRestorePreview };

/** Cihazdaki portfoy/islem verilerine dokunmadan Drive baglantisini keser. */
export async function performDriveDisconnect(): Promise<void> {
  await disconnectGoogleDrive();
  markDriveDisconnected();
  resetDriveAccountSessionMeta();
}

/** Mevcut Drive oturumunu kesip hesap secici ile yeni oturum baslatir (user-gesture korunur). */
export function performDriveSwitchAccount(
  preferRedirect = false,
): Promise<DriveAuthResult> {
  clearGoogleDriveToken();
  resetDriveAccountSessionMeta();
  savePendingDriveIntent("switch");
  const disconnectTask = disconnectGoogleDrive().catch(() => undefined);
  return authorizeGoogleDrive({
    prompt: "select_account consent",
    beforeExchange: () => disconnectTask,
    ...(preferRedirect ? { preferRedirect: true } : {}),
  });
}

/** Sessiz token varsa onu, yoksa popup/redirect ile yeni access token dondurur (redirecting ise null). */
export async function resolveDriveAccessToken(preferRedirect: boolean): Promise<string | null> {
  const silentToken = preferRedirect ? null : await trySilentAccessToken();
  if (silentToken) return silentToken;
  const auth = await authorizeGoogleDrive(preferRedirect ? { preferRedirect: true } : undefined);
  return auth.status === "redirecting" ? null : auth.accessToken;
}

/** Oturum yenileme sonrasi bekleyen yerel degisiklikleri gonderir ve bildirim gosterir. */
export async function completeDriveRefresh(
  flushPendingPushNow: (token?: string) => Promise<boolean>,
  accessToken: string,
  showToast: (message: string, variant: "success" | "info" | "warning") => void,
): Promise<void> {
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({ sessionNeedsRefresh: false });
  const pushed = await flushPendingPushNow(accessToken);
  showToast(
    pushed ? "Bekleyen değişiklikler Google Drive'a yedeklendi." : "Google Drive oturumu yenilendi.",
    "success",
  );
}

/** Yeni hesap baglandiginda oto-senkronu acip uzak yedek kontrolunu baslatir. */
export function completeDriveSwitch(
  triggerSmartPullCheck: (force?: boolean) => Promise<void>,
  showToast: (message: string, variant: "success" | "info" | "warning") => void,
): void {
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({ sessionNeedsRefresh: false });
  showToast("Yeni Google Drive hesabı bağlandı.", "success");
  void triggerSmartPullCheck(true);
}

/** Parola verilirse AES-256-GCM + Argon2id E2EE yedek, bos ise standart SHA-256 yedek zarfi uretir. */
export async function buildDriveBackupPayload(
  state: StoredAppState,
  passphrase?: string,
): Promise<BackupEnvelope | EncryptedDriveBackupPackage> {
  const trimmed = passphrase?.trim() ?? "";
  if (trimmed.length > 0) {
    return createEncryptedDriveBackup(state, trimmed);
  }
  return createBackupEnvelope(state);
}

/** Manuel yedekleme sonrasinda E2EE meta bayragini gunceller. */
export function syncDriveE2eeMetaAfterUpload(pkg: BackupEnvelope | EncryptedDriveBackupPackage): void {
  if (isEncryptedDriveBackup(pkg)) {
    updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: false });
  }
}

/** Drive yedegini indirir; cihaz bos/demo ise dogrudan, dolu ise onay onizlemesi dondurur. */
export async function resolveDriveRestoreOutcome(
  accessToken: string,
  currentState: StoredAppState,
  passphrase?: string,
): Promise<DriveRestoreOutcome> {
  let envelope: BackupEnvelope;
  let capturedModifiedTime: string | null = null;
  try {
    envelope = await downloadBackupFromDrive(accessToken, {
      passphrase,
      onMetadata: (meta) => {
        capturedModifiedTime = meta.modifiedTime;
      },
    });
  } catch (error) {
    if (error instanceof BackupError && (error.code === "PASSPHRASE_REQUIRED" || error.code === "DECRYPTION_FAILED")) {
      updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: true });
    }
    throw error;
  }
  const remoteModifiedTime = capturedModifiedTime ?? envelope.exportedAt;
  const summary = summarizeBackupEnvelope(envelope);
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({
    sessionNeedsRefresh: false,
    ...(passphrase?.trim() ? { e2eeEnabled: true, e2eeSyncPaused: false } : {}),
  });

  if (isDemoDataActive(currentState) || !hasPersonalVaultData(currentState)) {
    return { kind: "immediate", envelope, remoteModifiedTime };
  }

  const freshnessCheck = isLocalDataNewerThanBackup({
    backupExportedAt: envelope.exportedAt,
    state: currentState,
    meta: readDriveSyncMeta(),
  });
  return {
    kind: "preview",
    preview: {
      source: "drive",
      envelope,
      summary,
      remoteModifiedTime,
      localNewerWarning: freshnessCheck.isLocalNewer,
      localUpdatedAt: freshnessCheck.localTimestamp,
    },
  };
}
