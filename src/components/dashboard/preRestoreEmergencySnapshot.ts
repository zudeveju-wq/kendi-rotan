import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "./portfolioStoreDefaults";
import { hasPersonalVaultData } from "./vaultDataCheck";

export const PRE_RESTORE_BACKUP_STORAGE_KEY = "kendi_rotan_pre_restore_backup_v1";

export interface PreRestoreEmergencySnapshot {
  savedAt: string;
  reason: "pre_restore";
  state: StoredAppState;
}

function stripDemo(state: StoredAppState): StoredAppState {
  if (!Object.prototype.hasOwnProperty.call(state, "isDemoData")) {
    return state;
  }
  const clone = { ...state };
  delete (clone as unknown as Record<string, unknown>).isDemoData;
  return clone;
}

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function savePreRestoreEmergencySnapshotImpl(
  currentState: StoredAppState,
  parseState: (raw: string, prev: StoredAppState) => StoredAppState | null,
  storageOverride?: Storage | null,
): { saved: boolean; savedAt: string | null } {
  const storage = storageOverride !== undefined ? storageOverride : safeStorage();
  if (!storage || isVersionWriteBlocked(storage)) {
    return { saved: false, savedAt: null };
  }

  let candidate: StoredAppState | null = null;
  if (hasPersonalVaultData(currentState)) {
    candidate = stripDemo(currentState);
  } else {
    const existingRaw = storage.getItem(STORAGE_KEY);
    if (existingRaw) {
      const parsed = parseState(existingRaw, currentState);
      if (parsed && hasPersonalVaultData(parsed)) {
        candidate = stripDemo(parsed);
      }
    }
  }

  if (!candidate) {
    return { saved: false, savedAt: null };
  }

  const savedAt = new Date().toISOString();
  const snapshot: PreRestoreEmergencySnapshot = {
    savedAt,
    reason: "pre_restore",
    state: candidate,
  };
  try {
    storage.setItem(PRE_RESTORE_BACKUP_STORAGE_KEY, JSON.stringify(snapshot));
    return { saved: true, savedAt };
  } catch {
    return { saved: false, savedAt: null };
  }
}

export function readPreRestoreEmergencySnapshotImpl(
  parseState: (raw: string, prev: StoredAppState) => StoredAppState | null,
  storageOverride?: Storage | null,
): PreRestoreEmergencySnapshot | null {
  const storage = storageOverride !== undefined ? storageOverride : safeStorage();
  if (!storage) {
    return null;
  }
  const raw = storage.getItem(PRE_RESTORE_BACKUP_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PreRestoreEmergencySnapshot>;
    if (
      !parsed ||
      typeof parsed.savedAt !== "string" ||
      parsed.reason !== "pre_restore" ||
      !parsed.state
    ) {
      return null;
    }
    const normalized = parseState(JSON.stringify(parsed.state), createDefaultState());
    if (!normalized) {
      return null;
    }
    return { savedAt: parsed.savedAt, reason: "pre_restore", state: normalized };
  } catch {
    return null;
  }
}
