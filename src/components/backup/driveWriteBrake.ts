export const DRIVE_WRITE_BRAKE_UNTIL_KEY = "kendi_rotan_drive_write_brake_until_ms";
export const PORTFOLIO_DELETE_UNDO_WINDOW_MS = 15_000;

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readDriveWriteBrakeUntil(): number | null {
  const storage = safeLocalStorage();
  if (!storage) return null;
  const raw = storage.getItem(DRIVE_WRITE_BRAKE_UNTIL_KEY);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function getDriveWriteBrakeRemainingMs(nowMs = Date.now()): number {
  const until = readDriveWriteBrakeUntil();
  if (until === null) return 0;
  return Math.max(0, until - nowMs);
}

export function isDriveWriteBrakeActive(nowMs = Date.now()): boolean {
  return getDriveWriteBrakeRemainingMs(nowMs) > 0;
}

export function engageDriveWriteBrake(
  durationMs = PORTFOLIO_DELETE_UNDO_WINDOW_MS,
  nowMs = Date.now(),
  onChanged?: () => void,
): number {
  const until = nowMs + Math.max(0, durationMs);
  const storage = safeLocalStorage();
  if (storage) {
    try {
      storage.setItem(DRIVE_WRITE_BRAKE_UNTIL_KEY, String(until));
      onChanged?.();
    } catch {
      // Depolama kisitliysa sessizce devam et.
    }
  }
  return until;
}

export function clearDriveWriteBrake(onChanged?: () => void): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(DRIVE_WRITE_BRAKE_UNTIL_KEY);
    onChanged?.();
  } catch {
    // Sessizce yoksay.
  }
}
