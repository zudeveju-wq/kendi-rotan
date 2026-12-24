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
  resetDriveAccountSessionMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { prepareManualDriveBackupUpload } from "@/components/backup/driveBackupFlowHelpers";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { DashboardSyncBadge } from "@/components/dashboard/DashboardSyncBadge";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

interface StoredFile {
  id: string;
  name: string;
  modifiedTime: string;
  body: string;
}

function makeState(usdTryRate: string): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    usdTryRate,
    holdings: [
      {
        id: "h-r3-ek", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY",
        quantity: "15", marketValueTry: "1500.00", costTry: "1200.00", updatedAt: "2026-12-14T09:00:00.000Z",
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
      return Response.json({ accessToken: "ya29.r3ek", expiresIn: 3600 });
    }
    if (url.pathname.startsWith("/api/market-prices")) {
      return Response.json({ prices: {}, fxRate: "41.00", stale: false });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      generateIdsCount += 1;
      idSeq += 1;
      return Response.json({ ids: [`r3ek_file_${String(idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      postCount += 1;
      const meta = parseMeta(String(init.body ?? ""));
      const media = uploadedMedia(init);
      const id = meta.id ?? `r3ek_srv_${postCount}`;
      if (files.has(id)) return Response.json({ error: { code: 409 } }, { status: 409 });
      clockMs += 2000;
      const stored: StoredFile = {
        id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(clockMs).toISOString(), body: media,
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

  return { files, getPostCount: () => postCount, getGenerateIdsCount: () => generateIdsCount };
}

function RealStoreHarness() {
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

async function seedF0F1() {
  writeDriveAutoSyncEnabled(true);
  const s0 = makeState("40.50");
  const s1 = makeState("41.00");
  markLocalDataUpdatedAt("2026-12-14T10:00:00.000Z", { markDriveDirty: true });
  expect((await runDriveAutoPush(s0, "ya29.r3ek")).pushed).toBe(true);
  markLocalDataUpdatedAt("2026-12-14T10:01:00.000Z", { markDriveDirty: true });
  expect((await runDriveAutoPush(s1, "ya29.r3ek")).pushed).toBe(true);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s1));
}

function mountHarness() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => {
    root.render(createElement(ActionToastProvider, null, createElement(RealStoreHarness)));
  });
  return {
    host,
    unmount: () => {
      act(() => { root.unmount(); });
      host.remove();
    },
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

describe("KR-DRIVE-02-R3 — Yerel dosya geri yükleme, izole oturum/kapalı mod ve 43,00 yarışı", () => {
  it("yerel dosya geri yükleme (otomatik açıkken): yerel veri 38,75 olur, sıfır kendiliğinden POST ve sıfır generateIds", async () => {
    const drive = createDriveSim();
    await seedF0F1();
    const postsBefore = drive.getPostCount();
    const genBefore = drive.getGenerateIdsCount();

    const fileEnvelope = await createBackupEnvelope(makeState("38.75"), { now: new Date("2026-12-14T11:00:00.000Z") });
    const fileJson = serializeBackupEnvelope(fileEnvelope);
    const fakeFile = new File([fileJson], "sentetik-yedek.json", { type: "application/json" });
    Object.defineProperty(fakeFile, "text", { value: async () => fileJson });

    const { host, unmount } = mountHarness();
    try {
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="file-backup-input"]')).not.toBeNull();
      }, { timeout: 3000 });

      const input = host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
      Object.defineProperty(input, "files", { value: [fakeFile], configurable: true });
      await act(async () => {
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="backup-restore-confirm-btn"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
      });

      const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}") as StoredAppState;
      expect(persisted.usdTryRate).toBe("38.75");

      await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
      expect(drive.getPostCount()).toBe(postsBefore);
      expect(drive.getGenerateIdsCount()).toBe(genBefore);
    } finally {
      unmount();
    }
  });

  it("izole oturum değişimi (41,00 -> F0 40,50): yerel veri değişmez, uyarı gösterilir, sıfır POST", async () => {
    const drive = createDriveSim();
    await seedF0F1();
    const { host, unmount } = mountHarness();
    try {
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="drive-previous-version-btn-0"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="drive-previous-version-btn-0"]')!.click();
      });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="backup-restore-confirm-btn"]')).not.toBeNull();
      }, { timeout: 3000 });

      resetDriveAccountSessionMeta();
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
      });

      const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}") as StoredAppState;
      expect(persisted.usdTryRate).toBe("41.00");
      expect(host.querySelector('[data-testid="backup-error-banner"]')?.textContent).toContain("oturumu değiştiği");
      await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
      expect(drive.getPostCount()).toBe(2);
    } finally {
      unmount();
    }
  });

  it("izole kapalı otomatik mod (41,00 -> F0 40,50): yerel geri dönüş başarılı, sıfır POST", async () => {
    const drive = createDriveSim();
    await seedF0F1();
    const { host, unmount } = mountHarness();
    try {
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="drive-previous-version-btn-0"]')).not.toBeNull();
      }, { timeout: 3000 });
      writeDriveAutoSyncEnabled(false);

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="drive-previous-version-btn-0"]')!.click();
      });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="backup-restore-confirm-btn"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
      });

      const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}") as StoredAppState;
      expect(persisted.usdTryRate).toBe("40.50");
      await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
      expect(drive.getPostCount()).toBe(2);
    } finally {
      unmount();
    }
  });

  it("43,00 yarışı (önizleme açıkken başka cihaz 43,00 yazar): yeni POST yok, uzak 43,00 korunur ve gerçek rozet yeşil olmaz", async () => {
    const drive = createDriveSim();
    await seedF0F1();
    const { host, unmount } = mountHarness();
    try {
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="drive-previous-version-btn-0"]')).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="drive-previous-version-btn-0"]')!.click();
      });
      await vi.waitFor(() => {
        expect(host.querySelector('[data-testid="backup-restore-confirm-btn"]')).not.toBeNull();
      }, { timeout: 3000 });

      // Baska cihaz F1 uzerine 43,00 yazar
      const otherPrep = await prepareManualDriveBackupUpload({ accessToken: "ya29.other", state: makeState("43.00") });
      await uploadBackupToDrive("ya29.other", otherPrep.pkg, {
        writeGate: { startedEpoch: readDriveSyncMeta().syncSessionEpoch ?? 0, intent: "manual_standard" },
        pregeneratedFileId: otherPrep.pregeneratedFileId,
        parentFileId: otherPrep.parentFileId,
        parentChecksumSha256: otherPrep.parentChecksumSha256,
        fileName: otherPrep.fileName,
      });
      expect(drive.getPostCount()).toBe(3);

      // Ilk cihaz onaylar -> otomatik zamanlayici tetiklenir ama F1 tabani artik eskidir -> blok
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click();
      });
      await vi.waitFor(() => {
        expect(readDriveSyncMeta().lastSyncErrorAt).not.toBeNull();
      }, { timeout: 3000 });
      await act(async () => { await new Promise((r) => setTimeout(r, 300)); });

      expect(drive.getPostCount()).toBe(3);
      expect((await downloadBackupFromDrive("ya29.r3ek")).payload.usdTryRate).toBe("43.00");
      const badge = host.querySelector<HTMLButtonElement>('[data-testid="header-backup-status-button"]')!;
      const dot = badge.querySelector<HTMLSpanElement>(".kr-status-dot")!;
      expect(badge.getAttribute("data-sync-state")).not.toBe("synced");
      expect(dot.getAttribute("data-tone")).not.toBe("positive");
    } finally {
      unmount();
    }
  });
});
