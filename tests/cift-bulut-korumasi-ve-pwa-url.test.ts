// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import { writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { buildDashboardInsights } from "@/components/dashboard/dashboardInsights";
import {
  cleanSettingsUrlForTab,
  clearNavigationUrlParams,
} from "@/components/dashboard/dashboardTab";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  VaultSyncStatusBadge,
  resolveVaultSyncBadgeState,
} from "@/components/privacy/VaultSyncStatusBadge";
import { useVaultAutoSync, type UseVaultAutoSyncResult } from "@/components/privacy/useVaultAutoSync";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, "..");
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountEl(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => {
    root.render(element);
  });
  return { host, root };
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("Çift Bulut Koruması — Drive aktifken eski kasa freni ve tek kaynak rozet", () => {
  it("Google Drive oto-senkron aktifken useVaultAutoSync otomatik push/pull yapmaz ve veriyi silmez", async () => {
    writeDriveAutoSyncEnabled(true);
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ vaultVersion: 2 }), { status: 200 }));

    let hookResult!: UseVaultAutoSyncResult;
    function Probe({ seq }: { seq: number }) {
      hookResult = useVaultAutoSync({
        state: { ...createDefaultState(), isDemoData: false, vaultVersion: 558 },
        hydrated: true,
        userMutationSeq: seq,
        isLocked: false,
        pausedByDriveSync: true,
        debounceMs: 10,
        fetchImpl: fetchSpy as unknown as typeof fetch,
        onSyncedVersion: vi.fn(),
        onRemotePulled: vi.fn(),
      });
      return null;
    }

    const { root } = mountEl(createElement(Probe, { seq: 0 }));
    act(() => {
      root.render(createElement(Probe, { seq: 1 }));
    });
    await act(async () => {
      await hookResult.triggerPullCheck(true);
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(hookResult.pausedByDriveSync).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    // ToolsTab icindeki eski kasa bolumu sakin Turkce duraklatma notu gosterir
    const state: StoredAppState = {
      ...createDefaultState(),
      isDemoData: false,
      vaultVersion: 558,
      syncedVaultDeviceId: "11111111-1111-4111-8111-111111111111",
    };
    const { host } = mountEl(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(
          ActionToastProvider,
          null,
          createElement(ToolsTab, {
            state,
            insights: buildDashboardInsights("420000"),
            besSettings: state.besSettings!,
            isAndroidApp: false,
            onUpdateBesSettings: vi.fn(),
            onResetToDemo: vi.fn(),
            onClearAll: vi.fn(),
            onRestoreState: vi.fn(),
            onVaultVersionChange: vi.fn(),
            driveAutoSync: {
              autoSyncEnabled: true,
              syncMeta: {
                dirtyAt: null,
                localUpdatedAt: null,
                lastAutoSyncAt: null,
                lastKnownRemoteModifiedAt: null,
                sessionNeedsRefresh: false,
              },
              isAutoSyncing: false,
              newerRemoteBackup: null,
              pendingRemotePreview: null,
              remoteActionBusy: false,
              remoteActionError: null,
              toggleAutoSync: vi.fn(),
              refreshDriveSession: vi.fn(async () => {}),
              dismissNewerRemoteBackup: vi.fn(),
              loadNewerRemoteBackup: vi.fn(async () => {}),
              confirmRemotePreview: vi.fn(),
              cancelRemotePreview: vi.fn(),
              notifyManualSyncComplete: vi.fn(),
              triggerSmartPullCheck: vi.fn(async () => {}),
              flushPendingPushNow: vi.fn(async () => false),
            },
          }),
        ),
      ),
    );
    const notice = host.querySelector('[data-testid="legacy-vault-paused-by-drive-notice"]');
    expect(notice?.textContent).toContain("Google Drive otomatik yedekleme aktif");
    expect(notice?.textContent).toContain("duraklatıldı");
    expect(notice?.textContent).toContain("silinmedi");
  });

  it("üst rozet Google Drive aktifken v558 yerine tek kaynak olarak Google Drive durumlarını gösterir", () => {
    const baseInput = {
      vaultVersion: 558,
      isDirty: true,
      queuedCount: 2,
      hasConflict: false,
      isSyncing: false,
      isOnline: true,
    };

    expect(
      resolveVaultSyncBadgeState({
        ...baseInput,
        driveSync: { active: true, isSyncing: false, hasDirtyChanges: false, sessionNeedsRefresh: false },
      }),
    ).toMatchObject({ status: "drive_synced", label: "Drive · Güncel" });

    expect(
      resolveVaultSyncBadgeState({
        ...baseInput,
        driveSync: { active: true, isSyncing: true, hasDirtyChanges: true, sessionNeedsRefresh: false },
      }),
    ).toMatchObject({ status: "drive_syncing", label: "Drive · Kaydediliyor" });

    expect(
      resolveVaultSyncBadgeState({
        ...baseInput,
        driveSync: { active: true, isSyncing: false, hasDirtyChanges: true, sessionNeedsRefresh: false },
      }),
    ).toMatchObject({ status: "drive_pending", label: "Drive · Bekliyor" });

    expect(
      resolveVaultSyncBadgeState({
        ...baseInput,
        driveSync: { active: true, isSyncing: false, hasDirtyChanges: false, sessionNeedsRefresh: true },
      }),
    ).toMatchObject({ status: "drive_reauth", label: "Drive · Yeniden Bağlan" });

    const { host } = mountEl(
      createElement(VaultSyncStatusBadge, {
        ...baseInput,
        driveSync: { active: true, isSyncing: false, hasDirtyChanges: false, sessionNeedsRefresh: false },
        onClick: vi.fn(),
      }),
    );
    const badges = host.querySelectorAll('[data-testid="header-vault-sync-badge"]');
    expect(badges).toHaveLength(1);
    expect(badges[0]?.textContent).toBe("Drive · Güncel");
    expect(badges[0]?.textContent).not.toContain("v558");
  });
});

describe("/ayarlar URL temizliği, PWA Manifest ve Service Worker NetworkOnly kuralları", () => {
  it("/ayarlar yolundan Özet, Varlıklarım veya Bütçe & Hedef sekmesine geçince URL '/' olarak temizlenir", () => {
    window.history.replaceState(null, "", "/ayarlar");
    expect(cleanSettingsUrlForTab("araclar")).toBe(false);
    expect(window.location.pathname).toBe("/ayarlar");

    for (const tab of ["ozet", "portfoy", "fire"] as const) {
      window.history.replaceState(null, "", "/ayarlar?tab=araclar");
      expect(cleanSettingsUrlForTab(tab)).toBe(true);
      expect(window.location.pathname).toBe("/");
      expect(window.location.search).toBe("");
    }

    window.history.replaceState(null, "", "/ayarlar?tab=portfoy");
    expect(clearNavigationUrlParams("portfoy")).toBe(true);
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("");
  });

  it("manifest.ts id, start_url, scope ve ?v=2 any/maskable ikonlarını doğru üretir", () => {
    const m = manifest();
    expect(m.id).toBe("/");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icons/icon-192.png?v=2", sizes: "192x192", purpose: "any" }),
        expect.objectContaining({ src: "/icons/icon-512.png?v=2", sizes: "512x512", purpose: "any" }),
        expect.objectContaining({
          src: "/icons/icon-maskable-512.png?v=2",
          sizes: "512x512",
          purpose: "maskable",
        }),
      ]),
    );
  });

  it("public/sw.js kendi-rotan-v2026-12-11 kullanır; manifest, /api/auth/drive/* ve opaque/redirect yanıtları asla cache'lemez", async () => {
    const swCode = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(swCode).toContain('const CACHE_NAME = "kendi-rotan-v2026-12-11"');
    expect(swCode).not.toContain('"/manifest.webmanifest",\n');

    const listeners = new Map<string, (e: unknown) => void>();
    const putCalls: string[] = [];
    const cachesMock = {
      open: vi.fn(async () => ({
        addAll: vi.fn(async () => {}),
        put: vi.fn(async (req: Request | string) => {
          putCalls.push(typeof req === "string" ? req : req.url);
        }),
      })),
      keys: vi.fn(async () => []),
      delete: vi.fn(async () => true),
      match: vi.fn(async () => undefined),
    };
    const fetchMock = vi.fn(async (req: { url: string }) => {
      if (req.url.includes("redirect-test")) {
        return {
          ok: true,
          status: 200,
          redirected: true,
          type: "basic",
          headers: new Headers(),
          clone: () => ({}),
        };
      }
      return {
        ok: true,
        status: 200,
        redirected: false,
        type: "opaque",
        headers: new Headers(),
        clone: () => ({}),
      };
    });

    vm.runInNewContext(swCode, {
      self: {
        location: { origin: "https://kendirotan.app" },
        skipWaiting: vi.fn(async () => {}),
        clients: { claim: vi.fn(async () => {}) },
        addEventListener: (t: string, cb: (e: unknown) => void) => listeners.set(t, cb),
      },
      caches: cachesMock,
      fetch: fetchMock,
      Response,
      Request,
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
    });

    const fetchListener = listeners.get("fetch")!;
    const dispatch = (url: string, method = "GET") => {
      let responded: Promise<unknown> | null = null;
      fetchListener({
        request: { url, method, mode: "cors", headers: new Headers() },
        respondWith: (p: Promise<unknown>) => {
          responded = Promise.resolve(p);
        },
      });
      return responded;
    };

    // NetworkOnly yollar SW tarafindan yakalanmamali
    expect(dispatch("https://kendirotan.app/manifest.webmanifest")).toBeNull();
    expect(dispatch("https://kendirotan.app/sw.js")).toBeNull();
    expect(dispatch("https://kendirotan.app/api/auth/drive/refresh", "GET")).toBeNull();
    expect(dispatch("https://kendirotan.app/api/auth/drive/exchange", "POST")).toBeNull();
    expect(dispatch("https://kendirotan.app/api/auth/drive/disconnect", "POST")).toBeNull();

    // Opaque ve redirected yanitlar cache.put cagirmamali
    await dispatch("https://kendirotan.app/icons/icon-192.png?v=2");
    await dispatch("https://kendirotan.app/redirect-test");
    expect(putCalls).toHaveLength(0);
  });
});
