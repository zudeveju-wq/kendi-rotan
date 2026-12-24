// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeDriveSmartPullCheck } from "@/components/backup/driveContinuePull";
import { runDriveSessionRefreshAction } from "@/components/backup/driveSessionRefreshAction";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { clearLocalDiskWriteFailed } from "@/components/backup/driveStateConsistency";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { captureDriveAuthSessionStamp } from "@/lib/backup/driveAuthSessionStamp";
import {
  clearGoogleDriveToken,
  exchangeAuthorizationCode,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveAuth";
import { createAsyncFakeWorld, makeState } from "./drive-ek8/asyncFakeWorld";

describe("KR-DRIVE-DEVAM-01-EK10 · Madde 4 (Güvenilmez çerez ve K1)", () => {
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

  it("4a: Takas uçuşta + hesap değişimi + disconnect ağ hatası -> yeniden açılışta bayrak açık, 0 /refresh, eski kontrol bayrağı kapatmaz, Oturumu Yenile ile K4 çıkış", async () => {
    const world = createAsyncFakeWorld();
    world.autoFlushNet = false;
    world.cookieAccount = "accA";
    const uninstall = world.install();

    const state = makeState(["THYAO"]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    writeDriveAutoSyncEnabled(true);

    let refreshCount = 0;
    let driveApiCount = 0;
    const wrappedFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") refreshCount += 1;
      if (url.includes("googleapis.com/drive") || url.includes("upload/drive")) driveApiCount += 1;
      return wrappedFetch(input, init);
    }) as typeof fetch;

    try {
      const stampBefore = captureDriveAuthSessionStamp();
      // Takas baslar (accA kodu ucusa cikar)
      const exPromise = exchangeAuthorizationCode("code_accA_1", Date.now(), undefined, stampBefore);
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "exchange")).toBe(true); });

      // Takas ucustayken B sekmesi hesabi accB'ye gecirir (bayrak false, epoch=1)
      resetDriveAccountSessionMeta();
      updateDriveSyncMeta({ accountSwitchInProgress: false });
      const epochAfterSwitch = readDriveSyncMeta().syncSessionEpoch ?? 0;

      // Damga artmadan once baslayan bir smart_pull (epoch=1) ucusa cikar
      world.cookieAccount = "accB";
      const pullPromise = executeDriveSmartPullCheck(state, true);
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "refresh")).toBe(true); });
      // pull'un refresh'i gecsin, list'te beklesin
      const pullRefIdx = world.pendingNet.findIndex((n) => n.kind === "refresh");
      world.pendingNet.splice(pullRefIdx, 1)[0]!.release(false);
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "list")).toBe(true); });

      // Eski accA takasi doner; /disconnect ag hatasi verir!
      const exIdx = world.pendingNet.findIndex((n) => n.kind === "exchange");
      world.pendingNet.splice(exIdx, 1)[0]!.release(false);
      await vi.waitFor(() => { expect(world.pendingNet.some((n) => n.kind === "disconnect")).toBe(true); });
      const discIdx = world.pendingNet.findIndex((n) => n.kind === "disconnect");
      world.pendingNet.splice(discIdx, 1)[0]!.release(true); // AG HATASI

      await expect(exPromise).rejects.toThrow(/oturumu değiştiği/);

      // Bayrak acik, sessionNeedsRefresh acik, epoch bir artmis olmalı
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
      expect(readDriveSyncMeta().sessionNeedsRefresh).toBe(true);
      expect(readDriveSyncMeta().syncSessionEpoch).toBe(epochAfterSwitch + 1);

      // Damga artmadan once baslayan pull gec doner -> bayragi KAPATAMAZ
      const listIdx = world.pendingNet.findIndex((n) => n.kind === "list");
      world.pendingNet.splice(listIdx, 1)[0]!.release(false);
      const pullRes = await pullPromise;
      expect(pullRes.status).toBe("skipped");
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);

      // Sayfa yenilenir (modul bellegi sifirlanir) + yeni kayit eklenir -> 0 /refresh, 0 Drive istegi
      clearGoogleDriveToken();
      const nextState = makeState(["THYAO", "KCHOL"]);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      markLocalDataUpdatedAt();
      refreshCount = 0;
      driveApiCount = 0;
      world.autoFlushNet = true;

      const silentTok = await trySilentAccessToken();
      expect(silentTok).toBeNull();
      expect(refreshCount).toBe(0);
      expect(driveApiCount).toBe(0);
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);

      // K4: "Oturumu Yenile" ile etkilesimli giris -> bayrak kapanir, bekleyen yedek 1 POST atar
      world.nextPopupAccount = "accB";
      world.nextPopupMode = "ok";
      await runDriveSessionRefreshAction({
        stateRef: { current: nextState },
        storageProtectionLockedRef: { current: false },
        setRemoteActionBusy: () => {},
        setRemoteActionError: () => {},
        triggerSmartPullCheck: async () => {},
        showToast: () => {},
        flushPendingPushNow: async (tok) => (await runDriveAutoPush(nextState, tok)).pushed,
      });
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(false);
      expect(readDriveSyncMeta().sessionNeedsRefresh).toBe(false);
      expect(world.posts.length).toBe(1);
      expect(world.posts[0]?.account).toBe("accB");
      expect(world.posts[0]?.body).toContain("KCHOL");
    } finally {
      uninstall();
    }
  });
});
