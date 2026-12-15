// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { lockDriveSessionPassphrase, unlockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { DashboardSyncBadge } from "@/components/dashboard/DashboardSyncBadge";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { clearGoogleDriveToken, downloadBackupFromDrive } from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const PASS = "SentetikOtoRollback14!";

interface StoredFile {
  id: string;
  name: string;
  modifiedTime: string;
  body: string;
}

function makeState(usdTryRate: string): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    isDemoData: false,
    usdTryRate,
    holdings: [
      {
        id: "h-r3-1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
        quantity: "10", marketValueTry: "1000.00", costTry: "900.00", updatedAt: "2026-12-14T09:00:00.000Z",
      },
    ],
    cashflows: [],
  };
}

function createDriveSim() {
  const files = new Map<string, StoredFile>();
  let idSeq = 0;
  let generateIdsCount = 0;
  let postCount = 0;
  let clockMs = Date.parse("2026-12-14T10:00:00.000Z");
  let holdReadbackForId: string | null = null;
  let onReadbackHeld: (() => void) | null = null;
  let releaseReadbackFn: ((overrideBody?: string) => void) | null = null;
  let holdNextCreatedReadback = false;

  const parseMeta = (raw: string): { id?: string; name?: string } => {
    const part = raw.split("\r\n\r\n")[1] ?? "";
    try {
      return JSON.parse(part.split("\r\n--")[0] ?? "{}") as { id?: string; name?: string };
    } catch {
      return {};
    }
  };

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.r3", expiresIn: 3600 });
    }
    if (url.pathname.startsWith("/api/market-prices")) {
      return Response.json({ prices: {}, fxRate: "41.00", stale: false });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      generateIdsCount += 1;
      idSeq += 1;
      return Response.json({ ids: [`r3_file_${String(idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      postCount += 1;
      const meta = parseMeta(String(init.body ?? ""));
      const media = uploadedMedia(init);
      const id = meta.id ?? `r3_srv_${postCount}`;
      if (files.has(id)) return Response.json({ error: { code: 409 } }, { status: 409 });
      clockMs += 2000;
      const stored: StoredFile = {
        id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(clockMs).toISOString(), body: media,
      };
      files.set(id, stored);
      if (holdNextCreatedReadback) {
        holdNextCreatedReadback = false;
        holdReadbackForId = id;
      }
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
      const fid = decodeURIComponent(m[1]);
      const f = files.get(fid);
      if (!f) return Response.json({ error: { code: 404 } }, { status: 404 });
      if (url.searchParams.get("alt") === "media") {
        if (holdReadbackForId === fid) {
          holdReadbackForId = null;
          onReadbackHeld?.();
          const override = await new Promise<string | undefined>((resolve) => {
            releaseReadbackFn = resolve;
          });
          return new Response(override ?? f.body, { status: 200 });
        }
        return new Response(f.body, { status: 200 });
      }
      return Response.json({ id: f.id, name: f.name, modifiedTime: f.modifiedTime });
    }
    return Response.json({ error: { code: 404 } }, { status: 404 });
  });

  return {
    files,
    getPostCount: () => postCount,
    getGenerateIdsCount: () => generateIdsCount,
    armReadbackHold: (onHeld: () => void) => {
      holdNextCreatedReadback = true;
      onReadbackHeld = onHeld;
    },
    releaseReadback: (overrideBody?: string) => {
      releaseReadbackFn?.(overrideBody);
      releaseReadbackFn = null;
    },
  };
}

/** Gercek usePortfolioStore + restoreState + useDriveAutoSync + gercek DashboardSyncBadge + DriveAndFileBackupCard. */
function RealStoreBackupHarness() {
  const store = usePortfolioStore();
  const driveAutoSync = useDriveAutoSync({
    state: store.state,
    hydrated: store.hydrated,
    userMutationSeq: store.userMutationSeq,
    debounceMs: 120,
    onRestoreState: store.restoreState,
  });
  return createElement(
    "div",
    null,
    createElement(DashboardSyncBadge, {
      autoSyncEnabled: driveAutoSync.autoSyncEnabled,
      isAutoSyncing: driveAutoSync.isAutoSyncing,
      e2eeSyncPaused: driveAutoSync.syncMeta.e2eeSyncPaused,
      hasConflict: Boolean(
        driveAutoSync.syncMeta.hasRemoteConflict ||
          (driveAutoSync.conflictBranches?.length ?? 0) > 0 ||
          driveAutoSync.newerRemoteBackup ||
          driveAutoSync.pendingRemotePreview,
      ),
      sessionNeedsRefresh: driveAutoSync.syncMeta.sessionNeedsRefresh,
      lastSyncErrorAt: driveAutoSync.syncMeta.lastSyncErrorAt,
      lastSuccessAt: driveAutoSync.syncMeta.lastAutoSyncAt,
      dirtyAt: driveAutoSync.syncMeta.dirtyAt,
      onClick: () => undefined,
    }),
    createElement(DriveAndFileBackupCard, {
      state: store.state,
      onRestoreState: store.restoreState,
      driveAutoSync,
    }),
  );
}

async function seedF0F1(passphrase?: string) {
  writeDriveAutoSyncEnabled(true);
  if (passphrase) unlockDriveSessionPassphrase(passphrase);
  const s0 = makeState("40.50");
  const s1 = makeState("41.00");
  markLocalDataUpdatedAt("2026-12-14T10:00:00.000Z", { markDriveDirty: true });
  expect((await runDriveAutoPush(s0, "ya29.r3", { passphrase })).pushed).toBe(true);
  const f0Id = readDriveSyncMeta().lastKnownRemoteFileId!;
  markLocalDataUpdatedAt("2026-12-14T10:01:00.000Z", { markDriveDirty: true });
  expect((await runDriveAutoPush(s1, "ya29.r3", { passphrase })).pushed).toBe(true);
  const f1Id = readDriveSyncMeta().lastKnownRemoteFileId!;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s1));
  return { f0Id, f1Id };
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

describe("KR-DRIVE-02-R3 — Gerçek usePortfolioStore, POST sonrası alt=media doğrulama beklemesi ve gerçek rozet", () => {
  async function runAutoPushRollbackScenario(mode: "standart" | "şifreli") {
      const drive = createDriveSim();
      const passphrase = mode === "şifreli" ? PASS : undefined;
      const { f0Id, f1Id } = await seedF0F1(passphrase);
      expect(drive.getPostCount()).toBe(2);

      let readbackHeld!: () => void;
      const readbackReady = new Promise<void>((r) => { readbackHeld = r; });
      drive.armReadbackHold(readbackHeld);

      const host = document.createElement("div");
      document.body.appendChild(host);
      const root: Root = createRoot(host);
      try {
        act(() => {
          root.render(createElement(ActionToastProvider, null, createElement(RealStoreBackupHarness)));
        });

        await vi.waitFor(() => {
          expect(host.querySelector('[data-testid="drive-previous-version-btn-0"]')).not.toBeNull();
        }, { timeout: 3000 });

        await act(async () => {
          host.querySelector<HTMLButtonElement>('[data-testid="drive-previous-version-btn-0"]')!.click();
        });
        await vi.waitFor(() => {
          expect(host.querySelector('[data-testid="backup-restore-confirm-btn"]')).not.toBeNull();
        }, { timeout: 3000 });

        await act(async () => {
          host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
        });

        // Gercek localStorage kaliciligi (usePortfolioStore.restoreState)
        const storedAfterRollback = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}") as StoredAppState;
        expect(storedAfterRollback.usdTryRate).toBe("40.50");

        // POST 200 sonrasi yeni kimligin alt=media dogrulama okumasi tutulur
        await Promise.race([
          readbackReady,
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error("POST sonrası alt=media okuması başlamadı")), 3000)),
        ]);
        expect(drive.getPostCount()).toBe(3);

        // Gercek DashboardSyncBadge: POST 200 olsa bile alt=media bitmeden yesil olamaz
        const badge = host.querySelector<HTMLButtonElement>('[data-testid="header-backup-status-button"]')!;
        const dot = badge.querySelector<HTMLSpanElement>(".kr-status-dot")!;
        expect(badge.getAttribute("data-sync-state")).not.toBe("synced");
        expect(dot.getAttribute("data-tone")).not.toBe("positive");
        expect(readDriveSyncMeta().dirtyAt).not.toBeNull();

        // Dogru govde serbest kalinca gercek rozet yesile doner
        drive.releaseReadback();
        await vi.waitFor(() => {
          expect(badge.getAttribute("data-sync-state")).toBe("synced");
          expect(dot.getAttribute("data-tone")).toBe("positive");
          expect(readDriveSyncMeta().dirtyAt).toBeNull();
        }, { timeout: 3000 });

        // Ek tam bekleme suresinde ikinci POST cikmaz
        await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
        expect(drive.getPostCount()).toBe(3);

        // Temiz istemci F2=40,50 okur, ust surum F1, F0 ve F1 korunur
        window.localStorage.clear();
        clearDriveSyncTracking();
        const cleanF2 = await downloadBackupFromDrive("ya29.r3", { passphrase });
        expect(cleanF2.payload.usdTryRate).toBe("40.50");
        expect(cleanF2.driveChain?.parentFileId).toBe(f1Id);
        expect((await downloadBackupFromDrive("ya29.r3", { passphrase, fileId: f0Id })).payload.usdTryRate).toBe("40.50");
        expect((await downloadBackupFromDrive("ya29.r3", { passphrase, fileId: f1Id })).payload.usdTryRate).toBe("41.00");
      } finally {
        act(() => { root.unmount(); });
        host.remove();
      }
  }

  it("standart: gerçek store + restoreState ile F0 onayı tek POST (F2=40,50, parent=F1) başlatır; alt=media beklerken gerçek rozet yeşil olmaz, serbest kalınca yeşil olur ve ikinci POST çıkmaz", async () => {
    await runAutoPushRollbackScenario("standart");
  });

  // 7 gerçek Argon2id (3 encrypt + 4 decrypt) + 420ms bekleme: yerel paralel ~3.36s, CI'da 5000ms sınırını aşıyor.
  it("şifreli: gerçek store + restoreState ile F0 onayı tek POST (F2=40,50, parent=F1) başlatır; alt=media beklerken gerçek rozet yeşil olmaz, serbest kalınca yeşil olur ve ikinci POST çıkmaz", async () => {
    await runAutoPushRollbackScenario("şifreli");
  }, 15_000);

  it("POST 200 sonrası alt=media bozuk dönerse gerçek rozet yeşil olmaz, hata ve bekleyen kayıt korunur", async () => {
    const drive = createDriveSim();
    await seedF0F1();
    let readbackHeld!: () => void;
    const readbackReady = new Promise<void>((r) => { readbackHeld = r; });
    drive.armReadbackHold(readbackHeld);

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(ActionToastProvider, null, createElement(RealStoreBackupHarness)));
      });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="drive-previous-version-btn-0"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="drive-previous-version-btn-0"]')!.click();
      });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="backup-restore-confirm-btn"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
      });

      await Promise.race([
        readbackReady,
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("alt=media beklenemedi")), 3000)),
      ]);
      drive.releaseReadback("corrupted-partial-body");

      const badge = host.querySelector<HTMLButtonElement>('[data-testid="header-backup-status-button"]')!;
      const dot = badge.querySelector<HTMLSpanElement>(".kr-status-dot")!;
      await vi.waitFor(() => {
        expect(readDriveSyncMeta().lastSyncErrorAt).not.toBeNull();
      }, { timeout: 3000 });
      expect(badge.getAttribute("data-sync-state")).toBe("failed");
      expect(dot.getAttribute("data-tone")).toBe("negative");
      expect(readDriveSyncMeta().dirtyAt).not.toBeNull();
    } finally {
      act(() => { root.unmount(); });
      host.remove();
    }
  });
});
