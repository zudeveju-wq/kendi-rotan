// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { applyAutoLoadOutcome } from "@/components/backup/driveContinueAutoLoad";
import type { DriveSmartPullOutcome } from "@/components/backup/driveContinuePull";
import { runManualDriveRestoreWithToken, type ManualDriveActionDeps } from "@/components/backup/driveManualBackupActions";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { clearLocalDiskWriteFailed } from "@/components/backup/driveStateConsistency";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { createAsyncFakeWorld, makeState } from "./drive-ek8/asyncFakeWorld";

function makeRestoreDeps(
  stateRef: { current: StoredAppState },
  hooks: {
    onRestore: (next: Partial<StoredAppState>) => boolean;
    onError: (msg: string | null) => void;
    onPreview: (p: unknown) => void;
  },
): ManualDriveActionDeps {
  return {
    stateRef,
    onRestoreRef: { current: hooks.onRestore },
    autoSyncRef: {
      current: {
        notifyManualSyncComplete: () => {},
        triggerSmartPullCheck: async () => {},
        flushPendingPushNow: async () => false,
        cancelPendingPush: () => {},
      } as unknown as DriveAutoSyncController,
    },
    resolveEffectivePassphrase: () => "",
    setBusyAction: () => {},
    setErrorMsg: hooks.onError,
    setPendingRestore: hooks.onPreview,
    setLastDriveBackupAt: () => {},
    setPassphraseOpen: () => {},
    setConflictBranches: () => {},
    setPreviousVersions: () => {},
    showToast: () => {},
  };
}

async function buildAutoLoadOutcome(
  localRaw: string,
  remoteState: StoredAppState,
): Promise<Extract<DriveSmartPullOutcome, { status: "auto_load" }>> {
  const env = await createBackupEnvelope(remoteState, {
    now: new Date("2026-12-24T10:00:00.000Z"),
    driveChain: { fileId: "file_j_remote", parentFileId: null, parentChecksumSha256: null },
  });
  const meta = readDriveSyncMeta();
  return {
    status: "auto_load",
    envelope: env,
    remoteFileId: "file_j_remote",
    remoteModifiedTime: "2026-12-24T10:00:00.000Z",
    remoteChecksum: env.checksumSha256,
    remoteContentFingerprint: null,
    remoteAncestors: [],
    remoteMode: "standard_plain",
    hasEncryptedHistory: false,
    previousVersions: [],
    isNewDeviceEmpty: false,
    startedEpoch: meta.syncSessionEpoch ?? 0,
    startedChangeSeq: meta.pendingChangeSeq ?? 0,
    startedAdoptionSeq: getExternalAdoptionSeq(),
    expectedRaw: localRaw,
  };
}

describe("KR-DRIVE-DEVAM-01-EK10 · Madde 5 (c ve j doğrudan denetim testleri)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();
    clearLocalDiskWriteFailed();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();
  });

  it("(c): runManualDriveRestoreWithToken eski startedEpoch ile 0 indirme/geri yükleme ve oturum iletisi verir; güncel epoch ile yükler", async () => {
    const world = createAsyncFakeWorld();
    world.autoFlushNet = true;
    world.tokenOwner.set("tok-c", "accA");
    const uninstall = world.install();

    try {
      await world.seedRemoteFile("accA", makeState(["REMOTE_C"]));
      const localState = makeState(["LOCAL_C"]);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
      updateDriveSyncMeta({ syncSessionEpoch: 3 });

      const onRestore = vi.fn(() => true);
      let lastErr: string | null = null;
      let preview: unknown = null;
      const deps = makeRestoreDeps(
        { current: localState },
        { onRestore, onError: (m) => { lastErr = m; }, onPreview: (p) => { preview = p; } },
      );

      // Eski startedEpoch (2 !== 3) -> 0 indirme, 0 geri yukleme, oturum degisti iletisi
      await runManualDriveRestoreWithToken("tok-c", deps, { startedEpoch: 2 });
      expect(world.downloads.length).toBe(0);
      expect(onRestore).not.toHaveBeenCalled();
      expect(preview).toBeNull();
      expect(lastErr).toMatch(/oturum/i);

      // Ayni kurulumda guncel startedEpoch (3 === 3) -> indirme ve onizleme calisir
      lastErr = null;
      await runManualDriveRestoreWithToken("tok-c", deps, { startedEpoch: 3 });
      expect(world.downloads.length).toBeGreaterThan(0);
      expect(preview).not.toBeNull();
      expect(lastErr).toBeNull();
    } finally {
      uninstall();
    }
  });

  it("(j1): applyAutoLoadOutcome yalnız syncSessionEpoch değişince aborted_stale döner", async () => {
    const localState = makeState(["LOCAL_J"]);
    const raw = JSON.stringify(localState);
    window.localStorage.setItem(STORAGE_KEY, raw);
    writeDriveAutoSyncEnabled(true);
    const outcome = await buildAutoLoadOutcome(raw, makeState(["REMOTE_J"]));

    updateDriveSyncMeta({ syncSessionEpoch: (readDriveSyncMeta().syncSessionEpoch ?? 0) + 1 });
    const onRestore = vi.fn(() => true);
    const res = applyAutoLoadOutcome({
      outcome,
      stateRef: { current: localState },
      onRestoreRef: { current: onRestore },
      lastSignatureRef: { current: null },
      storageProtectionLocked: false,
      hasOpenUi: false,
    });
    expect(res.status).toBe("aborted_stale");
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("(j2): applyAutoLoadOutcome yalnız pendingChangeSeq değişince aborted_stale döner", async () => {
    const localState = makeState(["LOCAL_J"]);
    const raw = JSON.stringify(localState);
    window.localStorage.setItem(STORAGE_KEY, raw);
    writeDriveAutoSyncEnabled(true);
    const outcome = await buildAutoLoadOutcome(raw, makeState(["REMOTE_J"]));

    updateDriveSyncMeta({ pendingChangeSeq: (readDriveSyncMeta().pendingChangeSeq ?? 0) + 1 });
    const onRestore = vi.fn(() => true);
    const res = applyAutoLoadOutcome({
      outcome,
      stateRef: { current: localState },
      onRestoreRef: { current: onRestore },
      lastSignatureRef: { current: null },
      storageProtectionLocked: false,
      hasOpenUi: false,
    });
    expect(res.status).toBe("aborted_stale");
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("(j3): applyAutoLoadOutcome yalnız ham kayıt (expectedRaw) değişince aborted_stale döner", async () => {
    const localState = makeState(["LOCAL_J"]);
    const raw = JSON.stringify(localState);
    window.localStorage.setItem(STORAGE_KEY, raw);
    writeDriveAutoSyncEnabled(true);
    const outcome = await buildAutoLoadOutcome(raw, makeState(["REMOTE_J"]));

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeState(["LOCAL_J", "TAB2_J"])));
    const onRestore = vi.fn(() => true);
    const res = applyAutoLoadOutcome({
      outcome,
      stateRef: { current: localState },
      onRestoreRef: { current: onRestore },
      lastSignatureRef: { current: null },
      storageProtectionLocked: false,
      hasOpenUi: false,
    });
    expect(res.status).toBe("aborted_stale");
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("(j4): applyAutoLoadOutcome hiçbiri değişmeyince applied döner", async () => {
    const localState = makeState(["LOCAL_J"]);
    const raw = JSON.stringify(localState);
    window.localStorage.setItem(STORAGE_KEY, raw);
    writeDriveAutoSyncEnabled(true);
    const outcome = await buildAutoLoadOutcome(raw, makeState(["REMOTE_J"]));

    const onRestore = vi.fn(() => true);
    const res = applyAutoLoadOutcome({
      outcome,
      stateRef: { current: localState },
      onRestoreRef: { current: onRestore },
      lastSignatureRef: { current: null },
      storageProtectionLocked: false,
      hasOpenUi: false,
    });
    expect(res.status).toBe("applied");
    expect(onRestore).toHaveBeenCalledTimes(1);
  });
});
