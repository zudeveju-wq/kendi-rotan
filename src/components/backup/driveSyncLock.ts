let activeLockOwner: string | null = null;

/**
 * Ayni sekme icinde elle yedekleme, otomatik yedekleme, akilli kontrol ve
 * geri yukleme islemlerinin tek kilitte siralanmasini saglar.
 */
export function isDriveSyncLockHeld(): boolean {
  return activeLockOwner !== null;
}

export function getActiveDriveSyncLockOwner(): string | null {
  return activeLockOwner;
}

export function tryAcquireDriveSyncLock(owner: string): (() => void) | null {
  if (activeLockOwner !== null) {
    return null;
  }
  activeLockOwner = owner;
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    if (activeLockOwner === owner) {
      activeLockOwner = null;
    }
  };
}

export async function runWithDriveSyncLock<T>(
  owner: string,
  task: () => Promise<T>,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  const release = tryAcquireDriveSyncLock(owner);
  if (!release) {
    return { acquired: false };
  }
  try {
    const value = await task();
    return { acquired: true, value };
  } finally {
    release();
  }
}

export function resetDriveSyncLockForTests(): void {
  activeLockOwner = null;
}
