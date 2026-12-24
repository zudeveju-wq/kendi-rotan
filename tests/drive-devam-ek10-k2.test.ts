// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { runManualDriveBackupWithToken, type ManualDriveActionDeps } from "@/components/backup/driveManualBackupActions";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { clearLocalDiskWriteFailed } from "@/components/backup/driveStateConsistency";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { clearGoogleDriveToken, storeGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { createAsyncFakeWorld, makeState } from "./drive-ek8/asyncFakeWorld";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function triggerTabBEncryptionRequest(): void {
  const cur = readDriveSyncMeta();
  const nextSeq = ((cur as { encryptionRequestSeq?: number }).encryptionRequestSeq ?? 0) + 1;
  updateDriveSyncMeta({
    pendingEncryptionRequest: true,
    e2eeSyncPaused: true,
    ...({ encryptionRequestSeq: nextSeq } as Record<string, unknown>),
  });
}

function makeManualDeps(stateRef: { current: StoredAppState }): ManualDriveActionDeps {
  return {
    stateRef,
    onRestoreRef: { current: () => true },
    autoSyncRef: {
      current: {
        notifyManualSyncComplete: () => {},
        triggerSmartPullCheck: async () => {},
        flushPendingPushNow: async () => false,
        cancelPendingPush: () => {},
      } as unknown as DriveAutoSyncController,
    },
    resolveEffectivePassphrase: () => "",
    setBusyAction: () => {}, setErrorMsg: () => {}, setPendingRestore: () => {},
    setLastDriveBackupAt: () => {}, setPassphraseOpen: () => {},
    setConflictBranches: () => {}, setPreviousVersions: () => {}, showToast: () => {},
  };
}

describe("KR-DRIVE-DEVAM-01-EK10 · Madde 3 (encryptionRequestSeq ve K2)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/ayarlar");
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

  it("3a: Popup beklerken B sekmesi şifreli yedek ister -> 0 POST, işaret durur", async () => {
    const world = createAsyncFakeWorld();
    world.cookieAccount = null;
    world.autoFlushNet = false;
    world.nextPopupMode = "defer";
    world.nextPopupAccount = "accA";
    const uninstall = world.install();
    const state = makeState(["THYAO"]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

    const backupRef: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
    function Harness() {
      backupRef.current = useDriveAndFileBackup(state, () => true);
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    try {
      act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
      act(() => { backupRef.current?.handleDriveBackup(); });
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "refresh")).toBe(true); });
      world.pendingNet.shift()!.release(false);
      await vi.waitFor(() => { expect(world.pendingPopup.length).toBe(1); });

      // Popup beklerken B sekmesi sifreli yedek ister
      triggerTabBEncryptionRequest();

      world.autoFlushNet = true;
      world.pendingPopup.shift()!.finish("ok");
      await vi.waitFor(() => { expect(backupRef.current?.busyAction).toBeNull(); });

      expect(world.posts.length).toBe(0);
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);
    } finally {
      act(() => root.unmount());
      host.remove();
      uninstall();
    }
  });

  it("3b: Redirect sırasında B sekmesi şifreli yedek ister -> dönüşte 0 POST, işaret durur", async () => {
    const world = createAsyncFakeWorld();
    world.cookieAccount = null;
    world.autoFlushNet = true;
    world.nextPopupMode = "blocked";
    world.nextPopupAccount = "accA";
    const uninstall = world.install();
    const state = makeState(["THYAO"]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

    const backupRef: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
    function Harness() {
      backupRef.current = useDriveAndFileBackup(state, () => true);
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    let root: Root = createRoot(host);
    try {
      act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
      act(() => { backupRef.current?.handleDriveBackup(); });
      await vi.waitFor(() => { expect(world.pendingRedirect.length).toBe(1); });

      // Redirect sirasinda B sekmesi sifreli yedek ister
      triggerTabBEncryptionRequest();

      const redir = world.pendingRedirect.shift()!;
      act(() => root.unmount());
      window.history.replaceState({}, "", `/ayarlar${redir.search}`);
      world.autoFlushNet = true;
      root = createRoot(host);
      act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
      await new Promise((r) => setTimeout(r, 40));

      expect(world.posts.length).toBe(0);
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);
    } finally {
      act(() => root.unmount());
      host.remove();
      uninstall();
    }
  });

  it("3c: Popup'sız akışta hazırlık (list) sürerken B sekmesi şifreli yedek ister -> 0 POST, işaret durur", async () => {
    const world = createAsyncFakeWorld();
    world.autoFlushNet = false;
    world.tokenOwner.set("tok-pre", "accA");
    const uninstall = world.install();
    const state = makeState(["THYAO"]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storeGoogleDriveToken("tok-pre", 3600, Date.now());

    try {
      const p = runManualDriveBackupWithToken("tok-pre", makeManualDeps({ current: state }), {
        encryptionRequested: false,
        startedEpoch: 0,
        ...({ startedEncryptionRequestSeq: 0 } as Record<string, unknown>),
      });
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "list")).toBe(true); });

      // Hazirlik surerken B sekmesi sifreli yedek ister
      triggerTabBEncryptionRequest();

      world.autoFlushNet = true;
      await world.flushAll();
      await p;

      expect(world.posts.length).toBe(0);
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);
    } finally {
      uninstall();
    }
  });

  it("3d: POST uçuştayken B sekmesi şifreli yedek ister -> 1 POST ama işaret durur, sonraki otomatik yedek 0 düz metin", async () => {
    const world = createAsyncFakeWorld();
    world.autoFlushNet = false;
    world.cookieAccount = "accA";
    world.tokenOwner.set("tok-fly", "accA");
    const uninstall = world.install();
    const state = makeState(["THYAO"]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    writeDriveAutoSyncEnabled(true);
    storeGoogleDriveToken("tok-fly", 3600, Date.now());

    try {
      const p = runManualDriveBackupWithToken("tok-fly", makeManualDeps({ current: state }), {
        encryptionRequested: false,
        startedEpoch: 0,
        ...({ startedEncryptionRequestSeq: 0 } as Record<string, unknown>),
      });
      // list ve genid'i gec, upload ucusa gecsin
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "list")).toBe(true); });
      world.pendingNet.shift()!.release(false);
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "genid")).toBe(true); });
      world.pendingNet.shift()!.release(false);
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "upload")).toBe(true); });

      // POST ucustayken B sekmesi sifreli yedek ister
      triggerTabBEncryptionRequest();

      world.autoFlushNet = true;
      await world.flushAll();
      await p;

      expect(world.posts.length).toBe(1);
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);

      // Sonraki adim: kullanici yeni kayit ekler, bellek yenilenir, otomatik yedek 0 duz metin POST
      const nextState: StoredAppState = { ...createDefaultState(), ...makeState(["THYAO", "ASELS"]) };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      markLocalDataUpdatedAt();
      clearGoogleDriveToken();
      const autoRes = await runDriveAutoPush(nextState);
      expect(autoRes.pushed).toBe(false);
      expect(world.posts.length).toBe(1);
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);
    } finally {
      uninstall();
    }
  });

  it("3e: İşaret açıkken standart yedek sürerken istek yinelenir -> 0 POST; yeni istek yoksa -> 1 POST ve işaret kalkar", async () => {
    const world = createAsyncFakeWorld();
    world.autoFlushNet = false;
    world.tokenOwner.set("tok-rep", "accA");
    const uninstall = world.install();
    const state = makeState(["THYAO"]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storeGoogleDriveToken("tok-rep", 3600, Date.now());

    try {
      // Ilk sifreleme istegi zaten acik (seq=1)
      triggerTabBEncryptionRequest();

      const p1 = runManualDriveBackupWithToken("tok-rep", makeManualDeps({ current: state }), {
        encryptionRequested: false,
        startedEpoch: 0,
        ...({ startedEncryptionRequestSeq: 1 } as Record<string, unknown>),
      });
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "list")).toBe(true); });

      // Standart yedek surerken sifreleme istegi YINELENIR (seq=2)
      triggerTabBEncryptionRequest();

      world.autoFlushNet = true;
      await world.flushAll();
      await p1;

      expect(world.posts.length).toBe(0);
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(true);

      // Yeni istek olmadan bilerek standart yedek (seq=2) -> 1 POST, isaret kalkar
      await runManualDriveBackupWithToken("tok-rep", makeManualDeps({ current: state }), {
        encryptionRequested: false,
        startedEpoch: 0,
        ...({ startedEncryptionRequestSeq: 2 } as Record<string, unknown>),
      });
      expect(world.posts.length).toBe(1);
      expect(readDriveSyncMeta().pendingEncryptionRequest).toBe(false);
    } finally {
      uninstall();
    }
  });
});
