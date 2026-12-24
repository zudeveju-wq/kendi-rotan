const DRIVE_SYNC_META_STORAGE_KEY = "kendi_rotan_drive_sync_meta_v1";

export const DRIVE_AUTH_SESSION_CHANGED_MESSAGE =
  "Google Drive hesap oturumu değiştiği için işlem iptal edildi.";

export interface DriveAuthSessionStamp {
  epoch: number;
  switchInProgress: boolean;
}

/**
 * Tek kucuk ortak oturum damgasi okuyucusu (syncSessionEpoch + accountSwitchInProgress).
 * Alt katman (lib/backup) ve ust katman (components/backup) tarafindan ortak kullanilir.
 */
export function readDriveAuthSessionStamp(): DriveAuthSessionStamp {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { epoch: 0, switchInProgress: false };
    }
    const raw = window.localStorage.getItem(DRIVE_SYNC_META_STORAGE_KEY);
    if (!raw) return { epoch: 0, switchInProgress: false };
    const parsed = JSON.parse(raw) as {
      syncSessionEpoch?: unknown;
      accountSwitchInProgress?: unknown;
    };
    const epoch =
      typeof parsed.syncSessionEpoch === "number" &&
      Number.isInteger(parsed.syncSessionEpoch) &&
      parsed.syncSessionEpoch >= 0
        ? parsed.syncSessionEpoch
        : 0;
    return {
      epoch,
      switchInProgress: parsed.accountSwitchInProgress === true,
    };
  } catch {
    return { epoch: 0, switchInProgress: false };
  }
}

export function captureDriveAuthSessionStamp(): DriveAuthSessionStamp {
  return readDriveAuthSessionStamp();
}

export function isDriveAuthSessionStampMatch(expected: DriveAuthSessionStamp): boolean {
  const current = readDriveAuthSessionStamp();
  return (
    current.epoch === expected.epoch &&
    current.switchInProgress === expected.switchInProgress
  );
}

export function isValidDriveAuthSessionStamp(value: unknown): value is DriveAuthSessionStamp {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.epoch === "number" &&
    Number.isInteger(rec.epoch) &&
    rec.epoch >= 0 &&
    typeof rec.switchInProgress === "boolean"
  );
}

/**
 * Ucustaki OAuth takasi sirasinda hesap degisimi olduysa ortak yenileme cerezi
 * guvenilmez sayilir ve kullaniciya oturumu yenileme uyarisi isaretlenir.
 */
export type DriveUploadWriteIntent =
  | "auto"
  | "conflict_device"
  | "manual_standard"
  | "manual_encrypted";

export interface DriveUploadWriteGate {
  startedEpoch: number;
  intent: DriveUploadWriteIntent;
  encryptionRequestSeq?: number;
}

export interface DriveExitGateMeta {
  epoch: number;
  switchInProgress: boolean;
  e2eeEnabled: boolean;
  pendingEncryptionRequest: boolean;
  encryptionRequestSeq: number;
}

/**
 * Tek cikis kapisi (uploadBackupToDrive) icin POST ile ayni eszamanli blokta
 * oturum damgasi ve sifreleme koruma bayraklarini okur.
 */
export function readDriveExitGateMeta(): DriveExitGateMeta {
  const empty: DriveExitGateMeta = {
    epoch: 0,
    switchInProgress: false,
    e2eeEnabled: false,
    pendingEncryptionRequest: false,
    encryptionRequestSeq: 0,
  };
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return empty;
    }
    const raw = window.localStorage.getItem(DRIVE_SYNC_META_STORAGE_KEY);
    if (!raw) {
      return empty;
    }
    const parsed = JSON.parse(raw) as {
      syncSessionEpoch?: unknown;
      accountSwitchInProgress?: unknown;
      e2eeEnabled?: unknown;
      pendingEncryptionRequest?: unknown;
      encryptionRequestSeq?: unknown;
    };
    const epoch =
      typeof parsed.syncSessionEpoch === "number" &&
      Number.isInteger(parsed.syncSessionEpoch) &&
      parsed.syncSessionEpoch >= 0
        ? parsed.syncSessionEpoch
        : 0;
    const encryptionRequestSeq =
      typeof parsed.encryptionRequestSeq === "number" &&
      Number.isInteger(parsed.encryptionRequestSeq) &&
      parsed.encryptionRequestSeq >= 0
        ? parsed.encryptionRequestSeq
        : 0;
    return {
      epoch,
      switchInProgress: parsed.accountSwitchInProgress === true,
      e2eeEnabled: parsed.e2eeEnabled === true,
      pendingEncryptionRequest: parsed.pendingEncryptionRequest === true,
      encryptionRequestSeq,
    };
  } catch {
    return empty;
  }
}

export function isPlainUploadAllowedByExitGate(
  writeGate: DriveUploadWriteGate,
  exitMeta: DriveExitGateMeta,
): boolean {
  return (
    writeGate.intent === "manual_standard" &&
    !exitMeta.e2eeEnabled &&
    typeof writeGate.encryptionRequestSeq === "number" &&
    writeGate.encryptionRequestSeq === exitMeta.encryptionRequestSeq
  );
}

/**
 * EK10 Madde 4: Ucustaki OAuth takasi sirasinda hesap degisimi olduysa
 * /disconnect beklenmeden once tek yazmada syncSessionEpoch bir artar,
 * accountSwitchInProgress ve sessionNeedsRefresh acilir.
 */
export function markDriveAuthSessionUntrusted(): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const raw = window.localStorage.getItem(DRIVE_SYNC_META_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const curEpoch =
      typeof parsed.syncSessionEpoch === "number" &&
      Number.isInteger(parsed.syncSessionEpoch) &&
      parsed.syncSessionEpoch >= 0
        ? parsed.syncSessionEpoch
        : 0;
    window.localStorage.setItem(
      DRIVE_SYNC_META_STORAGE_KEY,
      JSON.stringify({
        ...parsed,
        syncSessionEpoch: curEpoch + 1,
        accountSwitchInProgress: true,
        sessionNeedsRefresh: true,
      }),
    );
    window.dispatchEvent(new Event("kendi-rotan:drive-sync-meta-changed"));
  } catch {
    // Depolama kisitli ortamlarda sessizce devam et.
  }
}

export function markDriveAuthSessionNeedsRefresh(): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const raw = window.localStorage.getItem(DRIVE_SYNC_META_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    window.localStorage.setItem(
      DRIVE_SYNC_META_STORAGE_KEY,
      JSON.stringify({ ...parsed, sessionNeedsRefresh: true }),
    );
    window.dispatchEvent(new Event("kendi-rotan:drive-sync-meta-changed"));
  } catch {
    // Depolama kisitli ortamlarda sessizce devam et.
  }
}
