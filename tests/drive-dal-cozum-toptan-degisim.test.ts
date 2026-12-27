// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { performDriveDisconnect } from "@/components/backup/driveBackupFlowHelpers";
import { saveDriveConflictCopy } from "@/components/backup/driveConflictCopy";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { buildConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";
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

function makeState(tag: string, amount = "50.00"): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: `dev-ek1-${tag}`,
    usdTryRate: "40.00",
    holdings: [
      {
        id: "h-ek1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
        quantity: "5", marketValueTry: "500.00", costTry: "450.00", updatedAt: "2026-12-20T09:00:00.000Z",
      },
    ],
    cashflows: [
      {
        id: `cf-${tag}`, flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE",
        amount, currency: "TRY", flowDate: "2026-12-20", isRecurring: false,
        note: `EK1-${tag}`, updatedAt: "2026-12-20T09:00:00.000Z",
      },
    ],
  };
}

function setupFakeDrive(initial: StoredFile[]) {
  const files = new Map<string, StoredFile>(initial.map((f) => [f.id, f]));
  let idSeq = 0;
  let postCount = 0;
  let clockMs = Date.parse("2026-12-20T12:00:00.000Z");

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.ek1", expiresIn: 3600 });
    }
    if (url.pathname === "/api/auth/drive/disconnect") {
      return Response.json({ ok: true });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      idSeq += 1;
      return Response.json({ ids: [`gen_ek1_${String(idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      postCount += 1;
      const raw = String(init.body ?? "");
      const meta = JSON.parse((raw.split("\r\n\r\n")[1] ?? "").split("\r\n--")[0] ?? "{}") as { id?: string; name?: string };
      const id = meta.id ?? `srv_ek1_${postCount}`;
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
    driveChain: { fileId: "ek1_root_0", parentFileId: null, parentChecksumSha256: null },
  });
  const aEnv = await createBackupEnvelope(makeState("branchA", "101.00"), {
    driveChain: { fileId: "ek1_branch_A", parentFileId: "ek1_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const bEnv = await createBackupEnvelope(makeState("branchB", "202.00"), {
    driveChain: { fileId: "ek1_branch_B", parentFileId: "ek1_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const initial: StoredFile[] = [
    { id: "ek1_root_0", name: "kendi-rotan-yedek-v-ek1_root_0.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(f0) },
    { id: "ek1_branch_A", name: "kendi-rotan-yedek-v-ek1_branch_A.json", modifiedTime: "2026-12-20T09:05:00.000Z", body: serializeBackupEnvelope(aEnv) },
    { id: "ek1_branch_B", name: "kendi-rotan-yedek-v-ek1_branch_B.json", modifiedTime: "2026-12-20T09:06:00.000Z", body: serializeBackupEnvelope(bEnv) },
  ];
  const heads: DriveVersionSummary[] = [
    { id: "ek1_branch_A", modifiedTime: "2026-12-20T09:05:00.000Z", exportedAt: aEnv.exportedAt, mode: "standard_plain", checksum: aEnv.checksumSha256, parentFileId: "ek1_root_0" },
    { id: "ek1_branch_B", modifiedTime: "2026-12-20T09:06:00.000Z", exportedAt: bEnv.exportedAt, mode: "standard_plain", checksum: bEnv.checksumSha256, parentFileId: "ek1_root_0" },
  ];
  return { f0, aEnv, bEnv, initial, heads };
}

function mountBackupHook(initialState: StoredAppState, debounceMs = 40) {
  let latestBackup!: ReturnType<typeof useDriveAndFileBackup>;
  let latestAutoSync!: DriveAutoSyncController;
  let addExpenseExternal!: () => void;

  function Inner() {
    const [st, setSt] = useState<StoredAppState>(initialState);
    const [seq, setSeq] = useState(0);
    const onRestore = (incoming: Partial<StoredAppState>) => {
      const merged = { ...st, ...incoming } as StoredAppState;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      setSt(merged);
      return true;
    };
    addExpenseExternal = () => {
      const next: StoredAppState = {
        ...st,
        cashflows: [
          ...st.cashflows,
          {
            id: `cf-after-${seq}`, flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE",
            amount: "12.00", currency: "TRY", flowDate: "2026-12-20", isRecurring: false,
            note: "Sonraki gider", updatedAt: "2026-12-20T11:00:00.000Z",
          },
        ],
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSt(next);
      setSeq((x) => x + 1);
    };
    const autoSync = useDriveAutoSync({
      state: st, hydrated: true, userMutationSeq: seq, debounceMs, pullThrottleMs: 0, onRestoreState: onRestore,
    });
    const backup = useDriveAndFileBackup(st, onRestore, autoSync);
    latestAutoSync = autoSync;
    latestBackup = backup;
    return null;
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
    getBackup: () => latestBackup,
    getAutoSync: () => latestAutoSync,
    addExpense: () => act(() => addExpenseExternal()),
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

describe("KR-DRIVE-DAL-01-EK1 — Gerçek Yollarla Toptan Veri Değişimi & T4/E6 (E1–E6)", () => {
  it("E1 + E2: useDriveAndFileBackup ile dosya (E1) ve cihaz kopyası (E2) geri yükleme seçimi siler, yeni gider 0 POST + 2 uç sorar", async () => {
    const fx = await buildFork();
    const choiceA = buildConflictResolutionChoice({ keepFileId: "ek1_branch_A", heads: fx.heads, sessionEpoch: 0 })!;

    // E1: dosya sec -> onayla
    const drive1 = setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: null, pendingConflictResolution: choiceA });
    const h1 = mountBackupHook(fx.aEnv.payload, 30);
    const jsonFile = new File([serializeBackupEnvelope(fx.f0)], "yedek.json", { type: "application/json" });
    act(() => h1.getBackup().handleFileSelected(jsonFile));
    await waitUntil(() => h1.getBackup().pendingRestore?.source === "file");
    act(() => h1.getBackup().handleConfirmRestore());
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    h1.addExpense();
    await waitUntil(() => (h1.getAutoSync().conflictBranches?.length ?? 0) === 2);
    expect(drive1.getPostCount()).toBe(0);
    h1.unmount();

    // E2: cihaz kopyasi onizle -> onayla
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    resetDriveSyncLockForTests();
    const drive2 = setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    saveDriveConflictCopy(fx.f0.payload);
    updateDriveSyncMeta({ dirtyAt: null, pendingConflictResolution: choiceA });
    const h2 = mountBackupHook(fx.aEnv.payload, 30);
    act(() => h2.getBackup().handlePreviewConflictCopy());
    await waitUntil(() => h2.getBackup().pendingRestore?.source === "file");
    act(() => h2.getBackup().handleConfirmRestore());
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    h2.addExpense();
    await waitUntil(() => (h2.getAutoSync().conflictBranches?.length ?? 0) === 2);
    expect(drive2.getPostCount()).toBe(0);
    h2.unmount();
  });

  it("E3: otomatik yükleme → iki uç → cihaz kayıtlarını kullan → gönderimden önce Geri al seçimi siler, yeni gider 0 POST + 2 uç", async () => {
    const fx = await buildFork();
    const f1Env = await createBackupEnvelope(makeState("f1", "88.00"), {
      driveChain: { fileId: "ek1_head_1", parentFileId: "ek1_root_0", parentChecksumSha256: fx.f0.checksumSha256 },
    });
    const drive = setupFakeDrive([
      fx.initial[0],
      { id: "ek1_head_1", name: "kendi-rotan-yedek-v-ek1_head_1.json", modifiedTime: "2026-12-20T09:10:00.000Z", body: serializeBackupEnvelope(f1Env) },
    ]);
    const f0Fp = await computeDriveSyncContentFingerprint(fx.f0.payload);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: null, lastKnownRemoteFileId: "ek1_root_0",
      lastKnownRemoteModifiedAt: "2026-12-20T09:00:00.000Z",
      lastSyncedRemoteChecksum: fx.f0.checksumSha256, lastSyncedContentFingerprint: f0Fp,
    });
    const h = mountBackupHook(fx.f0.payload, 4000);
    await waitUntil(() => Boolean(h.getAutoSync().autoLoadedUndo));

    // Drive iki uca ayrilir
    const brA = await createBackupEnvelope(makeState("e3A", "150.00"), {
      driveChain: { fileId: "ek1_e3_AA", parentFileId: "ek1_head_1", parentChecksumSha256: f1Env.checksumSha256 },
    });
    const brB = await createBackupEnvelope(makeState("e3B", "250.00"), {
      driveChain: { fileId: "ek1_e3_BB", parentFileId: "ek1_head_1", parentChecksumSha256: f1Env.checksumSha256 },
    });
    drive.files.set("ek1_e3_AA", { id: "ek1_e3_AA", name: "kendi-rotan-yedek-v-ek1_e3_AA.json", modifiedTime: "2026-12-20T09:15:00.000Z", body: serializeBackupEnvelope(brA) });
    drive.files.set("ek1_e3_BB", { id: "ek1_e3_BB", name: "kendi-rotan-yedek-v-ek1_e3_BB.json", modifiedTime: "2026-12-20T09:16:00.000Z", body: serializeBackupEnvelope(brB) });
    const e3Heads: DriveVersionSummary[] = [
      { id: "ek1_e3_AA", modifiedTime: "2026-12-20T09:15:00.000Z", exportedAt: brA.exportedAt, mode: "standard_plain", checksum: brA.checksumSha256, parentFileId: "ek1_head_1" },
      { id: "ek1_e3_BB", modifiedTime: "2026-12-20T09:16:00.000Z", exportedAt: brB.exportedAt, mode: "standard_plain", checksum: brB.checksumSha256, parentFileId: "ek1_head_1" },
    ];
    act(() => {
      expect(h.getAutoSync().selectDeviceConflictBranches?.(e3Heads)).toBe(true);
    });
    expect(readDriveSyncMeta().pendingConflictResolution?.keepFileId).toBe("ek1_e3_AA");

    // Gonderimden once Geri al -> secim silinir
    act(() => h.getAutoSync().undoAutoLoadedBackup?.());
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    h.addExpense();
    await act(async () => {
      await h.getAutoSync().flushPendingPushNow();
    });
    expect(drive.getPostCount()).toBe(0);
    await waitUntil(() => (h.getAutoSync().conflictBranches?.length ?? 0) === 2);
    h.unmount();
  });

  it("E4 + E5: usePortfolioStore.clearAllData (E4) ve performDriveDisconnect (E5) seçimi siler, 0 POST", async () => {
    const fx = await buildFork();
    const choiceA = buildConflictResolutionChoice({ keepFileId: "ek1_branch_A", heads: fx.heads, sessionEpoch: 0 })!;
    const drive = setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });

    // E4: gercek usePortfolioStore.clearAllData
    let clearAllFn!: () => void;
    function StoreHarness() {
      const store = usePortfolioStore();
      clearAllFn = store.clearAllData;
      return null;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fx.aEnv.payload));
    const div = document.createElement("div");
    document.body.appendChild(div);
    let root!: Root;
    act(() => {
      root = createRoot(div);
      root.render(React.createElement(StoreHarness));
    });
    act(() => clearAllFn());
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    markLocalDataUpdatedAt("2026-12-20T10:05:00.000Z", { markDriveDirty: true });
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.ek1")).pushed).toBe(false);
    expect(drive.getPostCount()).toBe(0);
    act(() => root.unmount());
    div.remove();

    // E5: gercek performDriveDisconnect
    const epochNow = readDriveSyncMeta().syncSessionEpoch ?? 0;
    const choiceEpoch = buildConflictResolutionChoice({ keepFileId: "ek1_branch_A", heads: fx.heads, sessionEpoch: epochNow })!;
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceEpoch });
    await performDriveDisconnect();
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.ek1")).pushed).toBe(false);
    expect(drive.getPostCount()).toBe(0);
  });

  it("E6 (T4 uçtan uca): panel A ve B gösterirken C eklenir → A önizlenir → onaylanır → 0 POST, C kapatılmaz, 3 uç sorulur", async () => {
    const fx = await buildFork();
    const cEnv = await createBackupEnvelope(makeState("branchC", "303.00"), {
      driveChain: { fileId: "ek1_branch_C", parentFileId: "ek1_root_0", parentChecksumSha256: fx.f0.checksumSha256 },
    });
    const drive = setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    const h = mountBackupHook(fx.f0.payload, 25);
    await waitUntil(() => h.getBackup().conflictBranches.length === 2);

    // Panel acikken, onizlemeden once C eklenir
    drive.files.set("ek1_branch_C", {
      id: "ek1_branch_C", name: "kendi-rotan-yedek-v-ek1_branch_C.json",
      modifiedTime: "2026-12-20T09:08:00.000Z", body: serializeBackupEnvelope(cEnv),
    });
    act(() => h.getBackup().handlePreviewDriveVersion("ek1_branch_A", { fromConflict: true }));
    await waitUntil(() => h.getBackup().pendingRestore?.remoteFileId === "ek1_branch_A");
    act(() => h.getBackup().handleConfirmRestore());

    await waitUntil(() => h.getAutoSync().conflictBranches?.length === 3);
    expect(drive.getPostCount()).toBe(0);
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    expect(h.getAutoSync().conflictBranches?.map((b) => b.id)).toContain("ek1_branch_C");
    h.unmount();
  });
});
