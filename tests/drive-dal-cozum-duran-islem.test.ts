// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { savePendingDriveIntent } from "@/components/backup/backupUiHelpers";
import * as driveAutoSyncEngine from "@/components/backup/driveAutoSyncEngine";
import {
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE } from "@/components/backup/driveClearHold";
import {
  DRIVE_CONFLICT_COPY_LIMIT_MESSAGE,
  DRIVE_CONFLICT_COPY_STORAGE_ERROR_MESSAGE,
  readDriveConflictCopies,
  saveDriveConflictCopy,
} from "@/components/backup/driveConflictCopy";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { getActiveDriveSyncLockOwner } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ToolsDataImportGroup } from "@/components/dashboard/ToolsTabSections";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { captureDriveAuthSessionStamp } from "@/lib/backup/driveAuthSessionStamp";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";
import {
  addExpense,
  makeBranchState,
  resetDriveTestEnv,
  waitUntil,
  type StoredFile,
} from "./helpers/driveDalTestHarness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VALID_DEVICE_ID = "11111111-1111-4111-8111-111111111111";
const cleanups: Array<() => void> = [];

function setupTrackedDrive(initial: StoredFile[]) {
  const files = new Map<string, StoredFile>(initial.map((f) => [f.id, f]));
  const state = { idSeq: 0, postCount: 0, listCount: 0, clockMs: Date.parse("2026-12-20T12:00:00.000Z") };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.ek4", expiresIn: 3600 });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      state.idSeq += 1;
      return Response.json({ ids: [`gen_ek4_${String(state.idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      state.postCount += 1;
      const raw = String(init.body ?? "");
      const meta = JSON.parse((raw.split("\r\n\r\n")[1] ?? "").split("\r\n--")[0] ?? "{}") as { id?: string; name?: string };
      const id = meta.id ?? `srv_ek4_${state.postCount}`;
      state.clockMs += 1000;
      const stored: StoredFile = {
        id,
        name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(state.clockMs).toISOString(),
        body: uploadedMedia(init),
      };
      files.set(id, stored);
      return Response.json({ id: stored.id, modifiedTime: stored.modifiedTime });
    }
    if (url.pathname === "/drive/v3/files" && url.searchParams.get("spaces") === "appDataFolder") {
      state.listCount += 1;
      return Response.json({
        incompleteSearch: false,
        files: Array.from(files.values()).map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      });
    }
    const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    const f = m ? files.get(decodeURIComponent(m[1])) : undefined;
    if (!f) return Response.json({ error: { code: 404 } }, { status: 404 });
    return url.searchParams.get("alt") === "media"
      ? new Response(f.body, { status: 200 })
      : Response.json({ id: f.id, name: f.name, modifiedTime: f.modifiedTime });
  });
  return { files, getPostCount: () => state.postCount, getListCount: () => state.listCount };
}

function mountEk4Harness(
  initialState: StoredAppState,
  options?: { debounceMs?: number; pullThrottleMs?: number; skipOuterBackupHook?: boolean },
) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initialState));
  const debounceMs = options?.debounceMs ?? 60_000;
  const pullThrottleMs = options?.pullThrottleMs ?? 0;
  let storeRef!: ReturnType<typeof usePortfolioStore>;
  let syncRef!: ReturnType<typeof useDriveAutoSync>;
  let backupRef!: ReturnType<typeof useDriveAndFileBackup>;

  function BackupBridge({
    state,
    onRestore,
    sync,
  }: {
    state: StoredAppState;
    onRestore: ReturnType<typeof usePortfolioStore>["restoreState"];
    sync: ReturnType<typeof useDriveAutoSync>;
  }) {
    backupRef = useDriveAndFileBackup(state, onRestore, sync);
    return null;
  }

  function Inner() {
    const store = usePortfolioStore();
    const sync = useDriveAutoSync({
      state: store.state,
      hydrated: store.hydrated,
      userMutationSeq: store.userMutationSeq,
      onRestoreState: store.restoreState,
      debounceMs,
      pullThrottleMs,
    });
    storeRef = store;
    syncRef = sync;
    return React.createElement(
      "div",
      null,
      options?.skipOuterBackupHook
        ? null
        : React.createElement(BackupBridge, { state: store.state, onRestore: store.restoreState, sync }),
      React.createElement(DriveAndFileBackupCard, { state: store.state, onRestoreState: store.restoreState, driveAutoSync: sync }),
      React.createElement(ToolsDataImportGroup, { state: store.state, onClearAll: store.clearAllData }),
    );
  }

  const host = document.createElement("div");
  document.body.appendChild(host);
  let root!: Root;
  act(() => {
    root = createRoot(host);
    root.render(React.createElement(ActionToastProvider, null, React.createElement(Inner)));
  });
  let unmounted = false;
  const unmount = () => {
    if (unmounted) return;
    unmounted = true;
    act(() => root.unmount());
    host.remove();
  };
  cleanups.push(unmount);
  return { host, getStore: () => storeRef, getSync: () => syncRef, getBackup: () => backupRef, unmount };
}

function clickRealClearButton(host: HTMLElement) {
  const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-btn"]');
  expect(clearBtn).not.toBeNull();
  act(() => { clearBtn!.click(); });
  const confirmBtn = host.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-confirm"]');
  expect(confirmBtn).not.toBeNull();
  act(() => { confirmBtn!.click(); });
}

async function setupSyncedBaselineForClear(options?: { debounceMs?: number; pullThrottleMs?: number }) {
  const baseState: StoredAppState = { ...makeBranchState("ek4-base", "321.00"), deviceId: VALID_DEVICE_ID };
  const baseEnv = await createBackupEnvelope(baseState, {
    driveChain: { fileId: "ek4_base_1", parentFileId: null, parentChecksumSha256: null },
  });
  const baseTime = "2026-12-20T09:00:00.000Z";
  const drive = setupTrackedDrive([
    { id: "ek4_base_1", name: "kendi-rotan-yedek-v-ek4_base_1.json", modifiedTime: baseTime, body: serializeBackupEnvelope(baseEnv) },
  ]);
  writeDriveAutoSyncEnabled(true);
  updateDriveSyncMeta({
    lastKnownRemoteFileId: "ek4_base_1",
    lastKnownRemoteModifiedAt: baseTime,
    lastSyncedRemoteChecksum: baseEnv.checksumSha256,
    lastSyncedContentFingerprint: await computeDriveSyncContentFingerprint(baseState),
    lastAutoSyncAt: baseTime,
    dirtyAt: null,
  });
  const h = mountEk4Harness(baseState, options);
  await waitUntil(() => h.getStore().hydrated && drive.getListCount() >= 1 && getActiveDriveSyncLockOwner() === null);
  return { baseEnv, drive, h };
}

async function setupAutoLoadCopyScenario(copyCount: 1 | 3) {
  const stateM1: StoredAppState = { ...makeBranchState("m1-local", "150.00"), deviceId: VALID_DEVICE_ID };
  const stateM2: StoredAppState = { ...makeBranchState("m2-remote", "250.00"), deviceId: VALID_DEVICE_ID };
  const m1Env = await createBackupEnvelope(stateM1, {
    driveChain: { fileId: "ek4_m1", parentFileId: null, parentChecksumSha256: null },
  });
  const m2Env = await createBackupEnvelope(stateM2, {
    driveChain: { fileId: "ek4_m2", parentFileId: "ek4_m1", parentChecksumSha256: m1Env.checksumSha256 },
  });
  const drive = setupTrackedDrive([
    { id: "ek4_m1", name: "kendi-rotan-yedek-v-ek4_m1.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(m1Env) },
  ]);
  writeDriveAutoSyncEnabled(true);
  updateDriveSyncMeta({
    lastKnownRemoteFileId: "ek4_m1",
    lastKnownRemoteModifiedAt: "2026-12-20T09:00:00.000Z",
    lastSyncedRemoteChecksum: m1Env.checksumSha256,
    lastSyncedContentFingerprint: await computeDriveSyncContentFingerprint(stateM1),
    lastAutoSyncAt: "2026-12-20T09:00:00.000Z",
    dirtyAt: null,
  });
  for (let i = 1; i <= copyCount; i += 1) {
    expect(saveDriveConflictCopy(makeBranchState(`old-copy-${i}`, `${i}1.00`)).saved).toBe(true);
  }
  const h = mountEk4Harness(stateM1);
  await waitUntil(() => h.getStore().hydrated && drive.getListCount() >= 1 && getActiveDriveSyncLockOwner() === null);
  drive.files.set("ek4_m2", {
    id: "ek4_m2",
    name: "kendi-rotan-yedek-v-ek4_m2.json",
    modifiedTime: "2026-12-20T09:10:00.000Z",
    body: serializeBackupEnvelope(m2Env),
  });
  return { drive, h, stateM1 };
}

describe("KR-DRIVE-DAL-01-EK4 — Duran işlem bildirimi ve temizleme kontrolü (J1–J5, J7)", () => {
  beforeEach(() => {
    resetDriveTestEnv();
    window.history.replaceState({}, "", "/");
  });
  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/");
  });

  it("J1: sormadan yükleme (auto_load) sırasında kopya depolama hatası verirse veri/kopyalar korunur ve neden görünür", async () => {
    const { h, stateM1 } = await setupAutoLoadCopyScenario(1);
    const copiesBefore = window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    const pullSpy = vi.spyOn(driveAutoSyncEngine, "runDriveSmartPullCheck");
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    let copyQuotaHits = 0;
    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((key, value) => {
      if (key === DRIVE_CONFLICT_COPY_STORAGE_KEY) {
        copyQuotaHits += 1;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      return origSetItem(key, value);
    });

    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    setItemSpy.mockRestore();

    const pullOutcome = await pullSpy.mock.results[pullSpy.mock.results.length - 1]?.value;
    expect(pullOutcome?.status).toBe("auto_load");
    expect(copyQuotaHits).toBeGreaterThan(0);
    expect(h.getStore().state.cashflows[0]?.id).toBe(stateM1.cashflows[0]?.id);
    expect(window.localStorage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY)).toBe(copiesBefore);
    expect(h.getSync().remoteActionError).toBe(DRIVE_CONFLICT_COPY_STORAGE_ERROR_MESSAGE);
    expect(h.host.textContent).toContain(DRIVE_CONFLICT_COPY_STORAGE_ERROR_MESSAGE);
  });

  it("J2: 3 kopya doluyken sormadan yükleme durur, sınır mesajı görünür ve ikinci kontrolde yeni bildirim çıkmaz", async () => {
    const { h, stateM1 } = await setupAutoLoadCopyScenario(3);
    expect(readDriveConflictCopies()).toHaveLength(3);

    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    expect(h.getStore().state.cashflows[0]?.id).toBe(stateM1.cashflows[0]?.id);
    expect(readDriveConflictCopies()).toHaveLength(3);
    expect(h.getSync().remoteActionError).toBe(DRIVE_CONFLICT_COPY_LIMIT_MESSAGE);
    const dismissBtn = h.host.querySelector<HTMLButtonElement>('[data-testid="action-toast-dismiss"]');
    expect(dismissBtn).not.toBeNull();
    expect(h.host.textContent).toContain(DRIVE_CONFLICT_COPY_LIMIT_MESSAGE);
    act(() => { dismissBtn!.click(); });
    expect(h.host.querySelector('[data-testid="action-toast-dismiss"]')).toBeNull();

    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    expect(h.host.querySelector('[data-testid="action-toast-dismiss"]')).toBeNull();
    expect(h.getStore().state.cashflows[0]?.id).toBe(stateM1.cashflows[0]?.id);
    expect(readDriveConflictCopies()).toHaveLength(3);
  });

  it("J3a + J7: gerçek temizleme → gider → Oturumu Yenile (popup) → ikinci gider → 0 gönderim; Google Drive'a Yedekle sonrası otomatik gönderir", async () => {
    const { drive, h } = await setupSyncedBaselineForClear({ debounceMs: 50 });
    clickRealClearButton(h.host);
    await waitUntil(() => h.getStore().state.cashflows.length === 0);
    addExpense(h, "15.00", "J3a gider 1");
    updateDriveSyncMeta({ sessionNeedsRefresh: true });
    await waitUntil(() => Boolean(h.host.querySelector('[data-testid="drive-session-refresh-btn"]')));

    vi.spyOn(googleDriveBackup, "authorizeGoogleDrive").mockResolvedValue({ status: "authorized", accessToken: "ya29.ek4-popup" });
    const listBeforeRefresh = drive.getListCount();
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-refresh-btn"]')!.click(); });
    await waitUntil(() => drive.getListCount() > listBeforeRefresh && !h.getBackup().isBusy);
    expect(drive.getPostCount()).toBe(0);
    expect(h.host.textContent).toContain(DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE);

    addExpense(h, "25.00", "J3a gider 2");
    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    expect(drive.getPostCount()).toBe(0);
    expect(h.getStore().state.cashflows).toHaveLength(2);

    // J7: 450ms cift tiklama korumasi sonrasi Google Drive'a Yedekle → 1 elle + zamanlayiciyla 1 otomatik POST
    await act(async () => { await new Promise((r) => setTimeout(r, 470)); });
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-backup-btn"]')!.click(); });
    await waitUntil(() => drive.getPostCount() === 1 && !h.getBackup().isBusy);
    expect(drive.files.has("ek4_base_1")).toBe(true);

    addExpense(h, "35.00", "J7 otomatik gider");
    await waitUntil(() => drive.getPostCount() === 2, 4000);
    expect(drive.files.has("ek4_base_1")).toBe(true);
  });

  it("J3b: yönlendirme dönüşünde (redirect) Oturumu Yenile bekleme nedenini gösterir ve Drive kontrolü yapar", async () => {
    const { drive, h } = await setupSyncedBaselineForClear();
    clickRealClearButton(h.host);
    await waitUntil(() => h.getStore().state.cashflows.length === 0);
    addExpense(h, "18.00", "J3b gider 1");
    const stamp = captureDriveAuthSessionStamp();
    savePendingDriveIntent("refresh", Date.now(), { sessionStamp: stamp });
    const currentState = h.getStore().state;
    h.unmount();

    vi.spyOn(googleDriveBackup, "handleRedirectAuthCallback").mockImplementation(async (_s, _now, opts) => {
      opts?.beforeExchange?.();
      return "ya29.ek4-redirect";
    });
    window.history.replaceState({}, "", "/?code=ek4-redir&state=ek4-state");
    const listBefore = drive.getListCount();
    const h2 = mountEk4Harness(currentState, { skipOuterBackupHook: true });
    await vi.waitFor(() => {
      expect(h2.host.textContent).toContain(DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE);
      expect(drive.getListCount()).toBeGreaterThan(listBefore);
    }, { timeout: 2500 });

    addExpense(h2, "28.00", "J3b gider 2");
    await act(async () => { await h2.getSync().triggerSmartPullCheck(true); });
    expect(drive.getPostCount()).toBe(0);
    expect(h2.getStore().state.cashflows).toHaveLength(2);
  });

  it("J4: temizleme + gider sonrası başka cihaz yeni sürüm eklerse Oturumu Yenile yeni sürümü gösterir, gider sorulmadan değişmez", async () => {
    const { baseEnv, drive, h } = await setupSyncedBaselineForClear();
    clickRealClearButton(h.host);
    await waitUntil(() => h.getStore().state.cashflows.length === 0);
    addExpense(h, "42.00", "J4 yerel gider");

    const remoteV2Env = await createBackupEnvelope(makeBranchState("ek4-other-device", "999.00"), {
      driveChain: { fileId: "ek4_remote_v2", parentFileId: "ek4_base_1", parentChecksumSha256: baseEnv.checksumSha256 },
    });
    drive.files.set("ek4_remote_v2", {
      id: "ek4_remote_v2",
      name: "kendi-rotan-yedek-v-ek4_remote_v2.json",
      modifiedTime: "2026-12-20T09:15:00.000Z",
      body: serializeBackupEnvelope(remoteV2Env),
    });

    updateDriveSyncMeta({ sessionNeedsRefresh: true });
    await waitUntil(() => Boolean(h.host.querySelector('[data-testid="drive-session-refresh-btn"]')));
    vi.spyOn(googleDriveBackup, "authorizeGoogleDrive").mockResolvedValue({ status: "authorized", accessToken: "ya29.ek4-j4" });
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-refresh-btn"]')!.click(); });

    await waitUntil(() => h.getSync().pendingContinuePrompt?.remoteFileId === "ek4_remote_v2");
    expect(drive.getPostCount()).toBe(0);
    expect(h.getStore().state.cashflows).toHaveLength(1);
    expect(h.getStore().state.cashflows[0]?.note).toBe("J4 yerel gider");
  });

  it("J5: temizlenmiş bekleyen kayıtlı cihazda az önce kontrol yapılmışken (a) online ve (b) oto-yedek açma yeni Drive kontrolü yapar, 0 gönderim", async () => {
    const { drive, h } = await setupSyncedBaselineForClear({ pullThrottleMs: 60_000 });
    clickRealClearButton(h.host);
    await waitUntil(() => h.getStore().state.cashflows.length === 0);
    addExpense(h, "11.00", "J5 gider");

    await act(async () => { await h.getSync().triggerSmartPullCheck(true); });
    const listAfterInitial = drive.getListCount();

    act(() => { window.dispatchEvent(new Event("online")); });
    await waitUntil(() => drive.getListCount() > listAfterInitial);
    const listAfterOnline = drive.getListCount();
    expect(drive.getPostCount()).toBe(0);

    act(() => { h.getSync().toggleAutoSync(false); });
    act(() => { h.getSync().toggleAutoSync(true); });
    await waitUntil(() => drive.getListCount() > listAfterOnline);
    expect(drive.getPostCount()).toBe(0);
  });
});
