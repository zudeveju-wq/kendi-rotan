import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { expect, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearAllPendingLogicalSubmissions } from "@/lib/backup/driveUploadRecovery";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";

export type StoredFile = { id: string; name: string; modifiedTime: string; body: string };

export async function waitUntil(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 3500,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  expect(await check()).toBe(true);
}

export const makeCf = (id: string, amount: string, note: string) => ({
  id,
  flowType: "VARIABLE_EXPENSE" as const,
  category: "OTHER_EXPENSE" as const,
  amount,
  currency: "TRY" as const,
  flowDate: "2026-12-20",
  isRecurring: false,
  note,
  updatedAt: "2026-12-20T09:00:00.000Z",
});

export const makeOnlyCf1 = (amount: string, note = "Duzenlenmis cf-1"): StoredAppState => ({
  ...createDefaultState(),
  deviceId: "dev-ek2-local",
  usdTryRate: "40.00",
  holdings: [],
  cashflows: [makeCf("cf-1", amount, note)],
});

export const makeBranchState = (tag: string, amount: string): StoredAppState => ({
  ...createDefaultState(),
  deviceId: `dev-ek2-${tag}`,
  usdTryRate: "40.00",
  holdings: [],
  cashflows: [makeCf(`cf-${tag}`, amount, `Branch-${tag}`)],
});

export function setupFakeDrive(
  initial: StoredFile[],
  options?: { onPost?: (init: RequestInit | undefined) => Promise<void> | void },
) {
  const files = new Map<string, StoredFile>(initial.map((f) => [f.id, f]));
  const state = { idSeq: 0, postCount: 0, clockMs: Date.parse("2026-12-20T12:00:00.000Z") };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.ek2", expiresIn: 3600 });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      state.idSeq += 1;
      return Response.json({ ids: [`gen_ek2_${String(state.idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      if (options?.onPost) await options.onPost(init);
      state.postCount += 1;
      const raw = String(init.body ?? "");
      const meta = JSON.parse((raw.split("\r\n\r\n")[1] ?? "").split("\r\n--")[0] ?? "{}") as {
        id?: string;
        name?: string;
      };
      const id = meta.id ?? `srv_ek2_${state.postCount}`;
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
      return Response.json({
        incompleteSearch: false,
        files: Array.from(files.values()).map((f) => ({
          id: f.id,
          name: f.name,
          modifiedTime: f.modifiedTime,
        })),
      });
    }
    const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    const f = m ? files.get(decodeURIComponent(m[1])) : undefined;
    if (!f) return Response.json({ error: { code: 404 } }, { status: 404 });
    return url.searchParams.get("alt") === "media"
      ? new Response(f.body, { status: 200 })
      : Response.json({ id: f.id, name: f.name, modifiedTime: f.modifiedTime });
  });
  return { files, getPostCount: () => state.postCount };
}

export async function buildForkFixture() {
  const f0 = await createBackupEnvelope(makeBranchState("root", "10.00"), {
    driveChain: { fileId: "ek2_root_0", parentFileId: null, parentChecksumSha256: null },
  });
  const mk = (id: string, tag: string, amt: string) =>
    createBackupEnvelope(makeBranchState(tag, amt), {
      driveChain: { fileId: id, parentFileId: "ek2_root_0", parentChecksumSha256: f0.checksumSha256 },
    });
  const [aEnv, bEnv, cEnv, dEnv] = await Promise.all([
    mk("ek2_branch_A", "A", "101.00"),
    mk("ek2_branch_B", "B", "202.00"),
    mk("ek2_branch_C", "C", "303.00"),
    mk("ek2_branch_D", "D", "404.00"),
  ]);
  const toFile = (id: string, modifiedTime: string, env: typeof aEnv): StoredFile => ({
    id,
    name: `kendi-rotan-yedek-v-${id}.json`,
    modifiedTime,
    body: serializeBackupEnvelope(env),
  });
  return {
    f0, aEnv, bEnv, cEnv, dEnv, toFile,
    initial: [
      toFile("ek2_root_0", "2026-12-20T09:00:00.000Z", f0),
      toFile("ek2_branch_A", "2026-12-20T09:05:00.000Z", aEnv),
      toFile("ek2_branch_B", "2026-12-20T09:06:00.000Z", bEnv),
    ],
    fileC: toFile("ek2_branch_C", "2026-12-20T09:07:00.000Z", cEnv),
    fileD: toFile("ek2_branch_D", "2026-12-20T09:08:00.000Z", dEnv),
  };
}

export function mountFullHarness(
  mountedCleanups: Array<() => void>,
  initialState?: StoredAppState,
  options?: { debounceMs?: number; renderCard?: boolean },
) {
  if (initialState) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initialState));
  const debounceMs = options?.debounceMs ?? 60_000;
  const renderCard = options?.renderCard ?? false;
  let storeRef!: ReturnType<typeof usePortfolioStore>;
  let syncRef!: ReturnType<typeof useDriveAutoSync>;
  let backupRef!: ReturnType<typeof useDriveAndFileBackup>;
  function Inner() {
    const store = usePortfolioStore();
    const sync = useDriveAutoSync({
      state: store.state,
      hydrated: store.hydrated,
      userMutationSeq: store.userMutationSeq,
      onRestoreState: store.restoreState,
      debounceMs,
      pullThrottleMs: 0,
    });
    const backup = useDriveAndFileBackup(store.state, store.restoreState, sync);
    storeRef = store;
    syncRef = sync;
    backupRef = backup;
    return renderCard
      ? React.createElement(DriveAndFileBackupCard, {
          state: store.state,
          onRestoreState: store.restoreState,
          driveAutoSync: sync,
        })
      : null;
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
  mountedCleanups.push(unmount);
  return { host, getStore: () => storeRef, getSync: () => syncRef, getBackup: () => backupRef, unmount };
}

export async function selectBranch(
  h: ReturnType<typeof mountFullHarness>,
  fileId: string,
) {
  await waitUntil(() => !h.getBackup().isBusy);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 470));
  });
  act(() => h.getBackup().handlePreviewDriveVersion(fileId, { fromConflict: true }));
  await waitUntil(() => h.getBackup().pendingRestore?.remoteFileId === fileId);
  act(() => h.getBackup().handleConfirmRestore());
}

export async function restoreCopyById(
  h: ReturnType<typeof mountFullHarness>,
  copyId: string,
) {
  act(() => h.getBackup().handlePreviewConflictCopy(copyId));
  await waitUntil(() => h.getBackup().pendingRestore?.source === "file");
  act(() => h.getBackup().handleConfirmRestore());
}

export async function refreshBranches(
  h: ReturnType<typeof mountFullHarness>,
  expectedCount: number,
) {
  await act(async () => {
    await h.getSync().triggerSmartPullCheck(true);
  });
  await waitUntil(() => h.getBackup().conflictBranches.length === expectedCount);
}

export async function addRemoteBranchAndRefresh(
  h: ReturnType<typeof mountFullHarness>,
  drive: ReturnType<typeof setupFakeDrive>,
  file: StoredFile,
  expectedCount: number,
  runPush = true,
) {
  drive.files.set(file.id, file);
  if (runPush) {
    await act(async () => {
      await runDriveAutoPush(h.getStore().state, "ya29.ek2");
    });
    expect(drive.getPostCount()).toBe(0);
  }
  await refreshBranches(h, expectedCount);
}

export function addExpense(
  h: ReturnType<typeof mountFullHarness>,
  amount: string,
  note: string,
) {
  act(() => {
    h.getStore().addCashflow({
      flowType: "VARIABLE_EXPENSE",
      category: "OTHER_EXPENSE",
      amount,
      currency: "TRY",
      flowDate: "2026-12-20",
      isRecurring: false,
      note,
    });
  });
}

export function resetSyncOnly() {
  clearDriveSyncTracking();
  resetDriveStartupGateForTests();
  resetDriveSyncLockForTests();
}

export function resetDriveTestEnv() {
  clearGoogleDriveToken();
  clearAllPendingLogicalSubmissions();
  lockDriveSessionPassphrase();
  resetSyncOnly();
  window.localStorage.clear();
  window.sessionStorage.clear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
}

export async function startConflictScenario(
  mountedCleanups: Array<() => void>,
  initialState = makeOnlyCf1("77.00"),
  options?: { debounceMs?: number; renderCard?: boolean },
) {
  const fx = await buildForkFixture();
  const drive = setupFakeDrive(fx.initial);
  writeDriveAutoSyncEnabled(true);
  const h = mountFullHarness(mountedCleanups, initialState, options);
  await waitUntil(() => h.getBackup().conflictBranches.length === 2);
  return { fx, drive, h };
}
