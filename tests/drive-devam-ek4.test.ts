// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { performDriveSwitchAccount } from "@/components/backup/driveBackupFlowHelpers";
import { runManualDriveBackupWithToken } from "@/components/backup/driveManualBackupActions";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeState(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "12121212-1212-4121-8121-121212121212",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
  };
}

async function makePlainFile(fileId: string, state: StoredAppState, modifiedTime: string): Promise<FakeFile> {
  const env = await createBackupEnvelope(state, {
    now: new Date(modifiedTime),
    driveChain: { fileId, parentFileId: null, parentChecksumSha256: null },
  });
  return {
    id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`,
    modifiedTime, body: serializeBackupEnvelope(env),
  };
}

function installDriveServer(initialFiles: FakeFile[]) {
  const files = [...initialFiles];
  let listCount = 0;
  let postCount = 0;
  let genIdx = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === "/api/auth/drive/refresh") {
      return new Response(JSON.stringify({ accessToken: "tok-ek4-new", expiresIn: 3600 }), { status: 200 });
    }
    if (url === "/api/auth/drive/disconnect") {
      return new Response("{}", { status: 200 });
    }
    if (url.includes("generateIds")) {
      genIdx += 1;
      return new Response(JSON.stringify({ ids: [`file_ek4_gen_${genIdx}`] }), { status: 200 });
    }
    if (url.includes("spaces=appDataFolder")) {
      listCount += 1;
      return new Response(JSON.stringify({
        files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      }), { status: 200 });
    }
    if (url.includes("alt=media")) {
      const m = files.find((f) => url.includes(encodeURIComponent(f.id)));
      return new Response(m?.body ?? "", { status: m ? 200 : 404 });
    }
    if (init?.method === "POST" && url.includes("uploadType=multipart")) {
      postCount += 1;
      const bodyStr = String(init.body ?? "");
      const parts = bodyStr.split("\r\n\r\n");
      const meta = JSON.parse(parts[1].split("\r\n--")[0]) as { id?: string; name?: string };
      const jsonBody = parts[2].split("\r\n--")[0];
      const id = meta.id ?? `file_ek4_up_${postCount}`;
      const modifiedTime = "2026-12-23T13:00:00.000Z";
      files.push({ id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`, modifiedTime, body: jsonBody });
      return new Response(JSON.stringify({ id, modifiedTime }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });
  return {
    getListCount: () => listCount,
    getPostCount: () => postCount,
    files,
  };
}

function mountBackupHook(state: StoredAppState, onRestore: (next: Partial<StoredAppState>) => boolean | void) {
  const ref: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
  function Harness() {
    ref.current = useDriveAndFileBackup(state, onRestore);
    return null;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
  return { ref, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

describe("KR-DRIVE-DEVAM-01-EK4 · accountSwitchInProgress kapanış ve yazma koruması", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/");
    document.body.innerHTML = "";
  });

  it("(a) popup ile hesap değiştir -> kontrol çalışır, bayrak false olur, ardından yedekleme POST atar", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    const server = installDriveServer([]);
    vi.spyOn(googleDriveBackup, "authorizeGoogleDrive").mockResolvedValue({
      status: "authorized",
      accessToken: "tok-ek4-popup",
    });

    const h = mountBackupHook(localState, vi.fn(() => true));
    act(() => { h.ref.current?.handleDriveSwitchAccount(); });

    await vi.waitFor(() => {
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(false);
      expect(server.getListCount()).toBeGreaterThanOrEqual(1);
    });

    const pushRes = await runDriveAutoPush(localState, "tok-ek4-popup");
    expect(pushRes.pushed).toBe(true);
    expect(server.getPostCount()).toBe(1);
    h.unmount();
  });

  it("(b) redirect dönüşüyle hesap değiştir -> kontrol çalışır, bayrak false olur, ardından yedekleme POST atar", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    const server = installDriveServer([]);
    vi.spyOn(googleDriveBackup, "authorizeGoogleDrive").mockResolvedValue({ status: "redirecting" });
    await performDriveSwitchAccount(true);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);

    vi.spyOn(googleDriveBackup, "handleRedirectAuthCallback").mockResolvedValue("tok-ek4-redirect");
    window.history.replaceState({}, "", "/?code=ek4code&state=ek4state");

    const h = mountBackupHook(localState, vi.fn(() => true));
    await vi.waitFor(() => {
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(false);
      expect(server.getListCount()).toBeGreaterThanOrEqual(1);
    });

    const pushRes = await runDriveAutoPush(localState, "tok-ek4-redirect");
    expect(pushRes.pushed).toBe(true);
    expect(server.getPostCount()).toBe(1);
    h.unmount();
  });

  it("(c) hesap seçimi iptal -> sonraki etkileşimli yetkilendirme ile elle yedek ve geri yükleme çalışır", async () => {
    const localState = makeState("THYAO", "3000");
    const remoteState = makeState("ASELS", "5000");
    const remoteFile = await makePlainFile("file_ek4_c1", remoteState, "2026-12-22T12:00:00.000Z");

    // 1. İptal -> ardından elle yedek (boş Drive)
    const server1 = installDriveServer([]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    const authSpy = vi.spyOn(googleDriveBackup, "authorizeGoogleDrive")
      .mockRejectedValueOnce(new Error("Kullanıcı pencereyi kapattı."))
      .mockResolvedValueOnce({ status: "authorized", accessToken: "tok-ek4-c-backup" });

    const h1 = mountBackupHook(localState, vi.fn(() => true));
    act(() => { h1.ref.current?.handleDriveSwitchAccount(); });
    await vi.waitFor(() => {
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
      expect(h1.ref.current?.errorMsg).not.toBeNull();
    });
    // useSubmitGuard(450) bekleme penceresi sonrası kullanıcı yeniden Yedekle'ye basar
    await new Promise((r) => setTimeout(r, 480));
    act(() => { h1.ref.current?.handleDriveBackup(); });
    await vi.waitFor(() => {
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(false);
      expect(server1.getPostCount()).toBe(1);
    });
    expect(authSpy).toHaveBeenCalledTimes(2);
    h1.unmount();

    // 2. İptal -> ardından elle geri yükleme (boş cihaz)
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    window.localStorage.clear();
    installDriveServer([remoteFile]);
    vi.spyOn(googleDriveBackup, "authorizeGoogleDrive")
      .mockRejectedValueOnce(new Error("İptal edildi."))
      .mockResolvedValueOnce({ status: "authorized", accessToken: "tok-ek4-c-restore" });

    const onRestore = vi.fn(() => true);
    const h2 = mountBackupHook(createDefaultState(), onRestore);
    act(() => { h2.ref.current?.handleDriveSwitchAccount(); });
    await vi.waitFor(() => {
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
      expect(h2.ref.current?.errorMsg).not.toBeNull();
    });
    await new Promise((r) => setTimeout(r, 480));
    act(() => { h2.ref.current?.handleDriveRestore(); });
    await vi.waitFor(() => {
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(false);
      expect(onRestore).toHaveBeenCalledTimes(1);
    });
    h2.unmount();
  });

  it("(d) yetkilendirme sürerken otomatik ve elle yedek 0 POST atar", async () => {
    const localState = makeState("THYAO", "3000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(true);
    const server = installDriveServer([]);

    let resolveAuth!: (v: googleDriveBackup.DriveAuthResult) => void;
    vi.spyOn(googleDriveBackup, "authorizeGoogleDrive").mockImplementation(
      () => new Promise((r) => { resolveAuth = r; }),
    );
    const pendingSwitch = performDriveSwitchAccount(false);
    expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);

    const autoRes = await runDriveAutoPush(localState, "tok-old");
    expect(autoRes.pushed).toBe(false);
    expect(server.getPostCount()).toBe(0);

    await runManualDriveBackupWithToken("tok-old", {
      stateRef: { current: localState },
      onRestoreRef: { current: vi.fn(() => true) },
      autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as unknown as DriveAutoSyncController },
      resolveEffectivePassphrase: () => "",
      setBusyAction: () => {}, setErrorMsg: () => {}, setPendingRestore: () => {},
      setLastDriveBackupAt: () => {}, setPassphraseOpen: () => {},
      setConflictBranches: () => {}, setPreviousVersions: () => {}, showToast: () => {},
    });
    expect(server.getPostCount()).toBe(0);

    resolveAuth({ status: "redirecting" });
    await pendingSwitch;
  });
});
