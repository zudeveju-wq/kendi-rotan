// @vitest-environment happy-dom
import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("hash-wasm", () => ({
  argon2id: async (opts: { password: string; salt: Uint8Array; hashLength: number }) => {
    const h = crypto.createHash("sha256");
    h.update(opts.password);
    h.update(opts.salt);
    return h.digest("hex").slice(0, opts.hashLength * 2);
  },
}));

import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeConflictUseDevice, type DriveContinuePrompt } from "@/components/backup/driveContinueExecution";
import { resolveDriveRestoreOutcome } from "@/components/backup/driveBackupFlowHelpers";
import { runManualDriveRestoreWithToken, type ManualDriveActionDeps } from "@/components/backup/driveManualBackupActions";
import { getUnlockedDriveSessionPassphrase, lockDriveSessionPassphrase, unlockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { createAsyncFakeWorld, extractSymbolsFromBody, makeState } from "./drive-ek8/asyncFakeWorld";

const PASS = "Ek9BugParola42!";

describe("KR-DRIVE-DEVAM-01-EK9 · Tohum 1445 gerçek hata regresyonu", () => {
  it("pendingEncryptionRequest açık + parola oturumda + uzakta standart yedek varken 'Bu cihazdakini kullan' şifreli yükleyip kilidi çözer", async () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();

    const world = createAsyncFakeWorld();
    world.autoFlushNet = true;
    world.cookieAccount = "accA";
    const uninstall = world.install();

    try {
      const remoteFile = await world.seedRemoteFile("accA", makeState(["REMOTE_OLD"], null));
      const localState = makeState(["LOCAL_NEW"], null);
      const raw = JSON.stringify(localState);
      window.localStorage.setItem(STORAGE_KEY, raw);
      writeDriveAutoSyncEnabled(true);
      updateDriveSyncMeta({
        pendingEncryptionRequest: true,
        e2eeSyncPaused: true,
        e2eeEnabled: false,
      });
      unlockDriveSessionPassphrase(PASS);

      const meta = readDriveSyncMeta();
      const prompt: DriveContinuePrompt = {
        remoteFileId: remoteFile.id,
        remoteModifiedTime: remoteFile.modifiedTime,
        remoteChecksum: remoteFile.checksum,
        remoteExportedAt: remoteFile.modifiedTime,
        remoteMode: "standard_plain",
        remoteHasEncryptedHistory: false,
        remoteAncestors: [],
        localUpdatedAt: meta.localUpdatedAt,
        capturedEpoch: meta.syncSessionEpoch ?? 0,
        capturedChangeSeq: meta.pendingChangeSeq ?? 0,
        capturedAdoptionSeq: getExternalAdoptionSeq(),
        capturedExpectedRaw: raw,
        capturedContentFingerprint: null,
      };

      const res = await executeConflictUseDevice({
        prompt,
        stateRef: { current: localState },
      });

      expect(res.status, res.message).toBe("done");
      expect(world.posts.length).toBe(1);
      expect(world.posts[0]?.encrypted).toBe(true);
      const syms = await extractSymbolsFromBody(world.posts[0]!.body, true, PASS);
      expect(syms).toContain("LOCAL_NEW");
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(false);
      expect(readDriveSyncMeta().e2eeEnabled).toBe(true);
    } finally {
      uninstall();
      lockDriveSessionPassphrase();
      clearGoogleDriveToken();
    }
  });

  it("Tohum 1630: parola kutusu doluyken standart Drive yedeği geri yüklenince e2eeEnabled yanlışlıkla açılmaz", async () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();

    const world = createAsyncFakeWorld();
    world.autoFlushNet = true;
    world.cookieAccount = "accA";
    const uninstall = world.install();

    try {
      await world.seedRemoteFile("accA", makeState(["PLAIN_REMOTE"], null));
      const localState = makeState(["LOCAL_ONLY"], null);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
      writeDriveAutoSyncEnabled(true);
      const tok = "tok_accA_manual";
      world.tokenOwner.set(tok, "accA");

      const outcome = await resolveDriveRestoreOutcome(tok, localState, PASS);
      expect(outcome.kind).toBe("preview");
      expect(readDriveSyncMeta().e2eeEnabled).not.toBe(true);

      const deps: ManualDriveActionDeps = {
        stateRef: { current: localState },
        onRestoreRef: { current: () => true },
        autoSyncRef: {
          current: {
            notifyManualSyncComplete: () => {},
            triggerSmartPullCheck: async () => {},
            flushPendingPushNow: async () => false,
            cancelPendingPush: () => {},
          } as unknown as DriveAutoSyncController,
        },
        resolveEffectivePassphrase: () => PASS,
        setBusyAction: () => {}, setErrorMsg: () => {}, setPendingRestore: () => {},
        setLastDriveBackupAt: () => {}, setPassphraseOpen: () => {},
        setConflictBranches: () => {}, setPreviousVersions: () => {}, showToast: () => {},
      };
      await runManualDriveRestoreWithToken(tok, deps, { startedEpoch: readDriveSyncMeta().syncSessionEpoch ?? 0 });
      expect(getUnlockedDriveSessionPassphrase()).toBeNull();
    } finally {
      uninstall();
      lockDriveSessionPassphrase();
      clearGoogleDriveToken();
    }
  });
});
