// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  prepareManualDriveBackupUpload,
  syncDriveE2eeMetaAfterUpload,
} from "@/components/backup/driveBackupFlowHelpers";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import {
  useDriveAutoSync,
  type DriveAutoSyncController,
  type UseDriveAutoSyncOptions,
} from "@/components/backup/useDriveAutoSync";
import { applyManualDriveSyncComplete } from "@/components/backup/useDriveAutoSyncLifecycle";
import { resolveSyncBadgePresentation } from "@/components/dashboard/DashboardSyncBadge";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  inspectRemoteDriveBackupState,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const PASS = "SentetikKasaParola14!";

interface StoredDriveFile {
  id: string;
  name: string;
  modifiedTime: string;
  body: string;
}

/**
 * Gercek yukleme govdesini ve dosya listesini bellekte tutan Drive v3 simülatörü.
 * generateIds, multipart POST (409 cakisma dahil), sayfali files.list ve alt=media destekler.
 */
function createInMemoryDriveMock() {
  const files = new Map<string, StoredDriveFile>();
  let idCounter = 0;
  let postCounter = 0;
  let clockMs = Date.parse("2026-12-14T10:00:00.000Z");
  let holdFirstPost = false;
  let resolveHeldPost: (() => void) | null = null;
  let onFirstPostStarted: (() => void) | null = null;

  const parseMultipartMeta = (body: string): { id?: string; name?: string } => {
    const firstPart = body.split("\r\n\r\n")[1] ?? "";
    const jsonLine = firstPart.split("\r\n--")[0] ?? "{}";
    try {
      return JSON.parse(jsonLine) as { id?: string; name?: string };
    } catch {
      return {};
    }
  };

  const fetchImpl = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const parsed = new URL(String(input), "https://localhost");
    if (parsed.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.tok", expiresIn: 3600 });
    }
    if (parsed.pathname.endsWith("/drive/v3/files/generateIds")) {
      idCounter += 1;
      return Response.json({ ids: [`drive_gen_id_${String(idCounter).padStart(4, "0")}`] });
    }

    if (parsed.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      postCounter += 1;
      const meta = parseMultipartMeta(String(init.body ?? ""));
      const media = uploadedMedia(init);
      if (holdFirstPost && postCounter === 1) {
        onFirstPostStarted?.();
        await new Promise<void>((resolve) => {
          resolveHeldPost = resolve;
        });
      }
      const id = meta.id ?? `drive_srv_id_${String(postCounter).padStart(4, "0")}`;
      if (files.has(id)) {
        return Response.json({ error: { code: 409, message: "File ID already exists" } }, { status: 409 });
      }
      clockMs += 1000;
      const modifiedTime = new Date(clockMs).toISOString();
      const stored: StoredDriveFile = {
        id,
        name: meta.name ?? "kendi-rotan-yedek.json",
        modifiedTime,
        body: media,
      };
      files.set(id, stored);
      return Response.json({ id: stored.id, modifiedTime: stored.modifiedTime });
    }

    if (parsed.pathname === "/drive/v3/files" && parsed.searchParams.get("spaces") === "appDataFolder") {
      const list = Array.from(files.values()).map((f) => ({
        id: f.id,
        name: f.name,
        modifiedTime: f.modifiedTime,
      }));
      return Response.json({ incompleteSearch: false, files: list });
    }

    const fileMatch = parsed.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (fileMatch) {
      const fileId = decodeURIComponent(fileMatch[1]);
      const found = files.get(fileId);
      if (!found) return Response.json({ error: { code: 404 } }, { status: 404 });
      if (parsed.searchParams.get("alt") === "media") {
        return new Response(found.body, { status: 200, headers: { "content-type": "application/json" } });
      }
      return Response.json({ id: found.id, name: found.name, modifiedTime: found.modifiedTime });
    }

    return Response.json({ error: { code: 404 } }, { status: 404 });
  });

  return {
    files,
    fetchImpl,
    getPostCount: () => postCounter,
    enableHoldFirstPost: (onStart: () => void) => {
      holdFirstPost = true;
      onFirstPostStarted = onStart;
    },
    releaseHeldPost: () => {
      resolveHeldPost?.();
      resolveHeldPost = null;
    },
  };
}

function makeState(usdTryRate: string, deviceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId,
    usdTryRate,
    holdings: [
      {
        id: "h-kr-drive-02", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
        quantity: "10", marketValueTry: "1000.00", costTry: "900.00", updatedAt: "2026-12-14T09:00:00.000Z",
      },
    ],
    cashflows: [],
  };
}

beforeEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
});

afterEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("KR-DRIVE-02 — Ardışık Drive yedekleri (40,50 -> 41,00)", () => {
  it.each([
    { mode: "standart" as const, flow: "otomatik" as const },
    { mode: "şifreli" as const, flow: "otomatik" as const },
    { mode: "standart" as const, flow: "elle" as const },
    { mode: "şifreli" as const, flow: "elle" as const },
  ])("$mode × $flow: ilk POST beklerken 40,50 -> 41,00 degisikligi ikinci yedekle temiz istemciye 41,00 olarak ulasir", async ({ mode, flow }) => {
    const drive = createInMemoryDriveMock();
    const passphrase = mode === "şifreli" ? PASS : undefined;
    writeDriveAutoSyncEnabled(true);

    let firstPostStarted!: () => void;
    const firstPostReady = new Promise<void>((resolve) => {
      firstPostStarted = resolve;
    });
    drive.enableHoldFirstPost(firstPostStarted);

    markLocalDataUpdatedAt("2026-12-14T10:00:00.000Z", { markDriveDirty: true });
    const state1 = makeState("40.50");
    const state2 = makeState("41.00");

    if (flow === "otomatik") {
      const push1Promise = runDriveAutoPush(state1, "ya29.tok", { passphrase });
      await firstPostReady;

      // Ilk POST havadayken kullanici 41,00 degisikligini yapar
      markLocalDataUpdatedAt("2026-12-14T10:00:05.000Z", { markDriveDirty: true });
      drive.releaseHeldPost();
      const push1 = await push1Promise;

      expect(push1.pushed).toBe(true);
      expect(push1.needsFollowUpPush).toBe(true);
      const metaAfterFirst = readDriveSyncMeta();
      expect(metaAfterFirst.dirtyAt).not.toBeNull();
      expect(
        resolveSyncBadgePresentation({
          ...metaAfterFirst,
          autoSyncEnabled: true,
          isAutoSyncing: false,
          lastSuccessAt: metaAfterFirst.lastAutoSyncAt,
        }).tone,
      ).not.toBe("positive");

      // Ikinci otomatik gonderim 41,00'i ayri dosya olarak yazar
      const push2 = await runDriveAutoPush(state2, "ya29.tok", { passphrase });
      expect(push2.pushed).toBe(true);
      expect(push2.needsFollowUpPush).toBe(false);
    } else {
      const startMeta1 = readDriveSyncMeta();
      const prepared1 = await prepareManualDriveBackupUpload({
        accessToken: "ya29.tok",
        state: state1,
        passphrase,
      });
      const upload1Promise = uploadBackupToDrive("ya29.tok", prepared1.pkg, {
        writeGate: { startedEpoch: startMeta1.syncSessionEpoch ?? 0, intent: passphrase ? "manual_encrypted" : "manual_standard" },
        expectedRemoteModifiedTime: prepared1.expectedRemoteModifiedTime,
        pregeneratedFileId: prepared1.pregeneratedFileId,
        parentFileId: prepared1.parentFileId,
        parentChecksumSha256: prepared1.parentChecksumSha256,
        fileName: prepared1.fileName,
      });
      await firstPostReady;

      // Ilk POST havadayken kullanici 41,00 degisikligini yapar
      markLocalDataUpdatedAt("2026-12-14T10:00:05.000Z", { markDriveDirty: true });
      drive.releaseHeldPost();
      const meta1 = await upload1Promise;
      syncDriveE2eeMetaAfterUpload(prepared1.pkg);
      const checksum1 =
        "checksumSha256" in prepared1.pkg ? prepared1.pkg.checksumSha256 : prepared1.pkg.integritySha256;
      applyManualDriveSyncComplete(
        meta1.modifiedTime,
        {
          clearDirty: true,
          remoteFileId: meta1.id,
          checksumSha256: checksum1,
          startedEpoch: startMeta1.syncSessionEpoch,
          startedChangeSeq: startMeta1.pendingChangeSeq,
        },
        vi.fn(),
      );

      const metaAfterFirst = readDriveSyncMeta();
      expect(metaAfterFirst.dirtyAt).not.toBeNull();
      expect(
        resolveSyncBadgePresentation({
          ...metaAfterFirst,
          autoSyncEnabled: true,
          isAutoSyncing: false,
          lastSuccessAt: metaAfterFirst.lastAutoSyncAt,
        }).tone,
      ).not.toBe("positive");

      // Ikinci elle kayit 41,00'i ayri dosya olarak yazar
      const startMeta2 = readDriveSyncMeta();
      const prepared2 = await prepareManualDriveBackupUpload({
        accessToken: "ya29.tok",
        state: state2,
        passphrase,
      });
      const meta2 = await uploadBackupToDrive("ya29.tok", prepared2.pkg, {
        writeGate: { startedEpoch: startMeta2.syncSessionEpoch ?? 0, intent: passphrase ? "manual_encrypted" : "manual_standard" },
        expectedRemoteModifiedTime: prepared2.expectedRemoteModifiedTime,
        pregeneratedFileId: prepared2.pregeneratedFileId,
        parentFileId: prepared2.parentFileId,
        parentChecksumSha256: prepared2.parentChecksumSha256,
        fileName: prepared2.fileName,
      });
      syncDriveE2eeMetaAfterUpload(prepared2.pkg);
      const checksum2 =
        "checksumSha256" in prepared2.pkg ? prepared2.pkg.checksumSha256 : prepared2.pkg.integritySha256;
      applyManualDriveSyncComplete(
        meta2.modifiedTime,
        {
          clearDirty: true,
          remoteFileId: meta2.id,
          checksumSha256: checksum2,
          startedEpoch: startMeta2.syncSessionEpoch,
          startedChangeSeq: startMeta2.pendingChangeSeq,
        },
        vi.fn(),
      );
    }

    expect(drive.getPostCount()).toBe(2);
    expect(drive.files.size).toBe(2);

    // Temiz istemci (yerel depolama bos) Drive'dan son dogrulanmis surumu 41,00 okur
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearDriveSyncTracking();
    const downloaded = await downloadBackupFromDrive("ya29.tok", { passphrase });
    expect(downloaded.payload.usdTryRate).toBe("41.00");

    // Onceki 40,50 surumu de gecmiste erisilebilir kalir
    const inspected = await inspectRemoteDriveBackupState("ya29.tok");
    expect(inspected.kind === "standard_plain" || inspected.kind === "encrypted_v1").toBe(true);
    if (inspected.kind === "standard_plain" || inspected.kind === "encrypted_v1") {
      expect(inspected.previousVersions).toHaveLength(1);
      const prev = await downloadBackupFromDrive("ya29.tok", {
        passphrase,
        fileId: inspected.previousVersions![0].id,
      });
      expect(prev.payload.usdTryRate).toBe("40.50");
    }
  });

  it("gercek zamanlayici (sentetik saat) ile 40,50 -> 41,00 otomatik ikinci yedege ulasir", async () => {
    const realSetTimeout = globalThis.setTimeout.bind(globalThis);
    const waitUntil = async (pred: () => boolean, maxMs = 2500) => {
      const deadline = performance.now() + maxMs;
      while (performance.now() < deadline) {
        if (pred()) return;
        await act(async () => {
          await new Promise<void>((r) => realSetTimeout(r, 5));
        });
      }
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const drive = createInMemoryDriveMock();
    writeDriveAutoSyncEnabled(true);

    let firstStarted!: () => void;
    const firstReady = new Promise<void>((r) => { firstStarted = r; });
    drive.enableHoldFirstPost(firstStarted);

    let ctrl!: DriveAutoSyncController;
    function Harness(props: UseDriveAutoSyncOptions) {
      ctrl = useDriveAutoSync(props);
      return null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(ActionToastProvider, null, createElement(Harness, {
          state: makeState("40.00"), hydrated: true, userMutationSeq: 0, onRestoreState: vi.fn(),
        })));
      });
      await waitUntil(() => Boolean(ctrl));

      act(() => {
        root.render(createElement(ActionToastProvider, null, createElement(Harness, {
          state: makeState("40.50"), hydrated: true, userMutationSeq: 1, onRestoreState: vi.fn(),
        })));
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
      await firstReady;

      act(() => {
        root.render(createElement(ActionToastProvider, null, createElement(Harness, {
          state: makeState("41.00"), hydrated: true, userMutationSeq: 2, onRestoreState: vi.fn(),
        })));
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(3100); });

      drive.releaseHeldPost();
      await waitUntil(() => drive.files.size === 1);
      expect(readDriveSyncMeta().dirtyAt).not.toBeNull();

      await act(async () => { await vi.advanceTimersByTimeAsync(3200); });
      await waitUntil(() => drive.files.size === 2 && readDriveSyncMeta().dirtyAt === null);

      window.localStorage.clear();
      clearDriveSyncTracking();
      const cleanRead = await downloadBackupFromDrive("ya29.tok");
      expect(cleanRead.payload.usdTryRate).toBe("41.00");
    } finally {
      act(() => { root.unmount(); });
      host.remove();
      vi.useRealTimers();
    }
  });
});
