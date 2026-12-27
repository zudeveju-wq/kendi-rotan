// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmPendingRestoreAction } from "@/components/backup/driveConfirmRestoreAction";
import { readDriveConflictCopy } from "@/components/backup/driveConflictCopy";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { DriveSyncAttentionBar } from "@/components/dashboard/DriveSyncAttentionBar";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  createBackupEnvelope,
  serializeBackupEnvelope,
  summarizeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import { buildConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  clearGoogleDriveToken,
  inspectRemoteDriveBackupState,
} from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
type StoredFile = { id: string; name: string; modifiedTime: string; body: string };

async function waitUntil(check: () => boolean | Promise<boolean>, timeoutMs = 2500): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  expect(await check()).toBe(true);
}

function makeState(tag: string, amount = "50.00", cfId?: string): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: `dev-hook-${tag}`,
    usdTryRate: "40.00",
    holdings: [
      {
        id: "h-hk-1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
        quantity: "5", marketValueTry: "500.00", costTry: "450.00", updatedAt: "2026-12-20T09:00:00.000Z",
      },
    ],
    cashflows: [
      {
        id: cfId ?? `cf-${tag}`, flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE",
        amount, currency: "TRY", flowDate: "2026-12-20", isRecurring: false,
        note: `Hook-${tag}`, updatedAt: "2026-12-20T09:00:00.000Z",
      },
    ],
  };
}

function setupDrive(initial: StoredFile[]) {
  const files = new Map<string, StoredFile>(initial.map((f) => [f.id, f]));
  let idSeq = 0;
  let postCount = 0;
  let clockMs = Date.parse("2026-12-20T12:00:00.000Z");

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.hk", expiresIn: 3600 });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      idSeq += 1;
      return Response.json({ ids: [`gen_hk_${String(idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      postCount += 1;
      const raw = String(init.body ?? "");
      const meta = JSON.parse((raw.split("\r\n\r\n")[1] ?? "").split("\r\n--")[0] ?? "{}") as { id?: string; name?: string };
      const id = meta.id ?? `srv_hk_${postCount}`;
      clockMs += 1000;
      const stored: StoredFile = {
        id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(clockMs).toISOString(), body: uploadedMedia(init),
      };
      files.set(id, stored);
      return Response.json({ id: stored.id, modifiedTime: stored.modifiedTime });
    }
    if (url.pathname === "/drive/v3/files" && url.searchParams.get("spaces") === "appDataFolder") {
      return Response.json({
        incompleteSearch: false,
        files: Array.from(files.values()).map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      });
    }
    const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (m) {
      const f = files.get(decodeURIComponent(m[1]));
      if (!f) return Response.json({ error: { code: 404 } }, { status: 404 });
      if (url.searchParams.get("alt") === "media") return new Response(f.body, { status: 200 });
      return Response.json({ id: f.id, name: f.name, modifiedTime: f.modifiedTime });
    }
    return Response.json({ error: { code: 404 } }, { status: 404 });
  });
  return { files, getPostCount: () => postCount };
}

async function buildFork() {
  const f0 = await createBackupEnvelope(makeState("root"), {
    driveChain: { fileId: "hk_root_0", parentFileId: null, parentChecksumSha256: null },
  });
  const aEnv = await createBackupEnvelope(makeState("branchA", "101.00"), {
    driveChain: { fileId: "hk_branch_A", parentFileId: "hk_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const bEnv = await createBackupEnvelope(makeState("branchB", "202.00"), {
    driveChain: { fileId: "hk_branch_B", parentFileId: "hk_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const initial: StoredFile[] = [
    { id: "hk_root_0", name: "kendi-rotan-yedek-v-hk_root_0.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(f0) },
    { id: "hk_branch_A", name: "kendi-rotan-yedek-v-hk_branch_A.json", modifiedTime: "2026-12-20T09:05:00.000Z", body: serializeBackupEnvelope(aEnv) },
    { id: "hk_branch_B", name: "kendi-rotan-yedek-v-hk_branch_B.json", modifiedTime: "2026-12-20T09:06:00.000Z", body: serializeBackupEnvelope(bEnv) },
  ];
  const heads: DriveVersionSummary[] = [
    { id: "hk_branch_A", modifiedTime: "2026-12-20T09:05:00.000Z", exportedAt: aEnv.exportedAt, mode: "standard_plain", checksum: aEnv.checksumSha256, parentFileId: "hk_root_0" },
    { id: "hk_branch_B", modifiedTime: "2026-12-20T09:06:00.000Z", exportedAt: bEnv.exportedAt, mode: "standard_plain", checksum: bEnv.checksumSha256, parentFileId: "hk_root_0" },
  ];
  return { f0, aEnv, bEnv, initial, heads };
}

function mountHookHarness(initialState: StoredAppState, debounceMs = 25) {
  let latestCtrl!: DriveAutoSyncController;
  let setStateExternal!: (s: StoredAppState) => void;
  let bumpMutationExternal!: () => void;

  function Inner() {
    const [st, setSt] = useState<StoredAppState>(initialState);
    const [seq, setSeq] = useState(0);
    setStateExternal = (next) => {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSt(next);
    };
    bumpMutationExternal = () => setSeq((x) => x + 1);
    const ctrl = useDriveAutoSync({
      state: st, hydrated: true, userMutationSeq: seq, debounceMs, pullThrottleMs: 0,
      onRestoreState: (incoming) => {
        const merged = { ...st, ...incoming } as StoredAppState;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        setSt(merged);
        return true;
      },
    });
    latestCtrl = ctrl;
    return React.createElement(DriveSyncAttentionBar, {
      autoSyncEnabled: ctrl.autoSyncEnabled, isAutoSyncing: ctrl.isAutoSyncing,
      syncMeta: ctrl.syncMeta, onOpenBackupSettings: () => {},
    });
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initialState));
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root!: Root;
  act(() => {
    root = createRoot(container);
    root.render(React.createElement(ActionToastProvider, null, React.createElement(Inner)));
  });
  return {
    container,
    getCtrl: () => latestCtrl,
    setState: (next: StoredAppState) => act(() => setStateExternal(next)),
    bumpMutation: () => act(() => bumpMutationExternal()),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

beforeEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  resetDriveStartupGateForTests();
  resetDriveSyncLockForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
});

afterEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("KR-DRIVE-DAL-01 — Gerçek Kanca Testleri (T1, T4, T9, T10, T14, T15, T16, T18, T21)", () => {
  it("T1 + T16 (kanca): A seçilince otomatik gönderim M yazar; gönderimden önce eklenen gider korunur", async () => {
    const fx = await buildFork();
    const drive = setupDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    const h = mountHookHarness(fx.f0.payload, 35);
    await waitUntil(() => (h.getCtrl().conflictBranches?.length ?? 0) === 2);

    const choiceA = buildConflictResolutionChoice({ keepFileId: "hk_branch_A", heads: fx.heads, sessionEpoch: 0 })!;
    act(() => {
      h.getCtrl().notifyManualSyncComplete(fx.aEnv.exportedAt, {
        clearDirty: false, isRestore: true, pendingConflictResolution: choiceA,
        remoteFileId: "hk_branch_A", remoteModifiedTime: "2026-12-20T09:05:00.000Z",
        checksumSha256: fx.aEnv.checksumSha256,
      });
    });
    const withExpense: StoredAppState = {
      ...fx.aEnv.payload,
      cashflows: [
        ...fx.aEnv.payload.cashflows,
        {
          id: "cf-t16", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE",
          amount: "12.00", currency: "TRY", flowDate: "2026-12-20", isRecurring: false,
          note: "T16-Expense", updatedAt: "2026-12-20T10:05:00.000Z",
        },
      ],
    };
    h.setState(withExpense);
    h.bumpMutation();

    await waitUntil(async () => {
      if (drive.getPostCount() < 1) return false;
      const remote = await inspectRemoteDriveBackupState("ya29.hk");
      return remote.kind === "standard_plain" && Boolean(remote.rawJson?.includes("T16-Expense"));
    });
    h.unmount();
  });

  it("T4 + T10 + T18 (kanca): C eklenince 0 POST; oturum/temizlik (T10) ve dosya geri yükleme (T18) sonrası 0 POST", async () => {
    const fx = await buildFork();
    const cEnv = await createBackupEnvelope(makeState("branchC", "303.00"), {
      driveChain: { fileId: "hk_branch_C", parentFileId: "hk_root_0", parentChecksumSha256: fx.f0.checksumSha256 },
    });
    const drive = setupDrive([
      ...fx.initial,
      { id: "hk_branch_C", name: "kendi-rotan-yedek-v-hk_branch_C.json", modifiedTime: "2026-12-20T09:07:00.000Z", body: serializeBackupEnvelope(cEnv) },
    ]);
    const choiceA = buildConflictResolutionChoice({ keepFileId: "hk_branch_A", heads: fx.heads, sessionEpoch: 0 })!;
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });

    const h = mountHookHarness(fx.aEnv.payload, 25);
    await waitUntil(() => (h.getCtrl().conflictBranches?.length ?? 0) === 3);
    expect(drive.getPostCount()).toBe(0);
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    h.unmount();

    vi.restoreAllMocks();
    const drive10 = setupDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:01:00.000Z", pendingConflictResolution: choiceA });
    const h10 = mountHookHarness(fx.aEnv.payload, 25);
    await waitUntil(() => (h10.getCtrl().conflictBranches?.length ?? 0) === 2);
    expect(drive10.getPostCount()).toBe(0);
    h10.unmount();

    vi.restoreAllMocks();
    const drive18 = setupDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    confirmPendingRestoreAction(
      { source: "file", fileName: "yedek.json", envelope: fx.f0, summary: summarizeBackupEnvelope(fx.f0) },
      {
        stateRef: { current: fx.aEnv.payload }, onRestoreRef: { current: () => true },
        autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as never },
        setPendingRestore: vi.fn(), setErrorMsg: vi.fn(),
        setLastDriveBackupAt: vi.fn(), showToast: vi.fn(),
        updateLocalMeta: (iso) =>
          updateDriveSyncMeta({ dirtyAt: null, localUpdatedAt: iso, clearedLocalDataAt: null, pendingConflictResolution: null }),
      },
    );
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    markLocalDataUpdatedAt("2026-12-20T10:05:00.000Z", { markDriveDirty: true });
    const h18 = mountHookHarness(fx.f0.payload, 25);
    await waitUntil(() => (h18.getCtrl().conflictBranches?.length ?? 0) === 2);
    expect(drive18.getPostCount()).toBe(0);
    h18.unmount();
  });

  it("T9a + T9b (kanca): çevrimdışı yenileme+online ve çevrimiçi gecikme dolmadan yenilemede yeniden sormadan 1 POST", async () => {
    const fx = await buildFork();
    const choiceA = buildConflictResolutionChoice({ keepFileId: "hk_branch_A", heads: fx.heads, sessionEpoch: 0 })!;

    const drive9b = setupDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA, hasRemoteConflict: true });
    const h9b = mountHookHarness(fx.aEnv.payload, 5000);
    expect(h9b.container.querySelector('[data-testid="drive-sync-attention-bar"]')).toBeNull();
    await waitUntil(() => drive9b.getPostCount() === 1 && readDriveSyncMeta().pendingConflictResolution === null);
    expect((await inspectRemoteDriveBackupState("ya29.hk")).kind).toBe("standard_plain");
    h9b.unmount();

    vi.restoreAllMocks();
    clearGoogleDriveToken();
    clearDriveSyncTracking();
    resetDriveSyncLockForTests();
    const drive9a = setupDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    const h9a = mountHookHarness(fx.aEnv.payload, 25);
    await act(async () => {
      await Promise.resolve();
    });
    expect(drive9a.getPostCount()).toBe(0);
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    act(() => {
      window.dispatchEvent(new window.Event("online"));
    });
    await waitUntil(() => drive9a.getPostCount() === 1 && readDriveSyncMeta().pendingConflictResolution === null);
    expect((await inspectRemoteDriveBackupState("ya29.hk")).kind).toBe("standard_plain");
    h9a.unmount();
  });

  it("T14 + T15 + T21 (kanca): cihaz kayıtlarını kullan (T14); kopya yazılamazsa iptal (T15); yalnız cf-1 varken kopya alınır (T21)", async () => {
    const fx = await buildFork();
    const drive14 = setupDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    const localWith12 = makeState("dev12", "12.00", "cf-dev-12");
    const h14 = mountHookHarness(localWith12, 25);
    await waitUntil(() => (h14.getCtrl().conflictBranches?.length ?? 0) === 2);

    act(() => {
      expect(h14.getCtrl().selectDeviceConflictBranches?.(fx.heads)).toBe(true);
    });
    await waitUntil(() => drive14.getPostCount() === 1);
    const after14 = await inspectRemoteDriveBackupState("ya29.hk");
    expect(after14.kind).toBe("standard_plain");
    if (after14.kind === "standard_plain" && after14.rawJson) {
      expect(after14.rawJson).toContain("cf-dev-12");
    }
    h14.unmount();

    const onRestoreMock = vi.fn(() => true);
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === "kendi_rotan_conflict_copy_v1") throw new Error("QuotaExceededError");
      return origSetItem(k, v);
    });
    confirmPendingRestoreAction(
      {
        source: "drive", envelope: fx.aEnv, summary: summarizeBackupEnvelope(fx.aEnv),
        remoteFileId: "hk_branch_A", remoteModifiedTime: "2026-12-20T09:05:00.000Z",
        remoteChecksum: fx.aEnv.checksumSha256, keepConflictFlag: true,
        conflictHeadsSnapshot: fx.heads, startedEpoch: 0,
      },
      {
        stateRef: { current: localWith12 }, onRestoreRef: { current: onRestoreMock },
        autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as never },
        setPendingRestore: vi.fn(), setErrorMsg: vi.fn(),
        setLastDriveBackupAt: vi.fn(), setConflictBranches: vi.fn(), showToast: vi.fn(),
        updateLocalMeta: vi.fn(),
      },
    );
    expect(onRestoreMock).not.toHaveBeenCalled();
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    vi.restoreAllMocks();

    const onlyCf1: StoredAppState = {
      ...createDefaultState(), holdings: [],
      cashflows: [{ id: "cf-1", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "77.00", currency: "TRY", flowDate: "2026-12-20", isRecurring: false, note: "Duzenlenmis cf-1", updatedAt: "2026-12-20T09:00:00.000Z" }],
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(onlyCf1));
    confirmPendingRestoreAction(
      { source: "drive", envelope: fx.aEnv, summary: summarizeBackupEnvelope(fx.aEnv), remoteFileId: "hk_branch_A", remoteModifiedTime: "2026-12-20T09:05:00.000Z", remoteChecksum: fx.aEnv.checksumSha256, keepConflictFlag: true, conflictHeadsSnapshot: fx.heads, startedEpoch: 0 },
      { stateRef: { current: onlyCf1 }, onRestoreRef: { current: () => true }, autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as never }, setPendingRestore: vi.fn(), setErrorMsg: vi.fn(), setLastDriveBackupAt: vi.fn(), setConflictBranches: vi.fn(), showToast: vi.fn(), updateLocalMeta: vi.fn() },
    );
    const savedCopy = readDriveConflictCopy();
    expect(savedCopy?.state.cashflows[0]?.id).toBe("cf-1");
    expect(savedCopy?.state.cashflows[0]?.amount).toBe("77.00");
  });
});
