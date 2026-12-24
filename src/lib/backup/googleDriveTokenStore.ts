import {
  isDriveAuthSessionStampMatch,
  readDriveAuthSessionStamp,
  type DriveAuthSessionStamp,
} from "./driveAuthSessionStamp";

const TOKEN_SAFETY_MARGIN_MS = 60 * 1000;

let memoryToken: { value: string; expiresAt: number; epoch: number } | null = null;

/**
 * Token'i yalnizca bellekte ve alindigi oturum epoch'una bagli olarak saklar.
 * Beklenen oturum damgasi artik tutmuyorsa token saklanmaz.
 */
export function storeGoogleDriveToken(
  token: string,
  expiresInSec: number,
  now: number,
  expectedStamp?: DriveAuthSessionStamp,
): void {
  if (expectedStamp && !isDriveAuthSessionStampMatch(expectedStamp)) {
    return;
  }
  const stamp = readDriveAuthSessionStamp();
  const ttl = Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 300;
  memoryToken = { value: token, expiresAt: now + ttl * 1000, epoch: stamp.epoch };
}

export function clearGoogleDriveToken(): void {
  memoryToken = null;
}

/**
 * Suresi dolmamis ve guncel oturum epoch'una ait bellek ici token'i dondurur; yoksa null.
 * Hesap degisimi bayragi acikken onbellek asla kullanilmaz.
 */
export function getCachedAccessToken(now: number = Date.now()): string | null {
  const stamp = readDriveAuthSessionStamp();
  if (stamp.switchInProgress) {
    return null;
  }
  if (
    memoryToken &&
    memoryToken.epoch === stamp.epoch &&
    memoryToken.expiresAt - TOKEN_SAFETY_MARGIN_MS > now
  ) {
    return memoryToken.value;
  }
  memoryToken = null;
  return null;
}
