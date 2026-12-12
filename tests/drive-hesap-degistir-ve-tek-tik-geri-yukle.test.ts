// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import {
  DRIVE_LAST_BACKUP_STORAGE_KEY,
  savePendingDriveIntent,
} from "@/components/backup/backupUiHelpers";
import {
  DRIVE_AUTO_SYNC_ENABLED_KEY,
  DRIVE_SYNC_META_STORAGE_KEY,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  DRIVE_APPDATA_SCOPE,
  buildRedirectAuthUrl,
  clearGoogleDriveToken,
} from "@/lib/backup/googleDriveAuth";
import { startRedirectAuth } from "@/lib/backup/googleDriveRedirect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mount(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => {
    root.render(element);
  });
  return host;
}

const waitMs = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

function makeUserState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    isDemoData: false,
    holdings: [
      {
        ...base.holdings[0]!,
        id: "user-h-1",
        symbol: "THYAO.IS",
        marketValueTry: "450000",
        costTry: "300000",
        trades: [
          {
            id: "tr-1",
            side: "buy",
            quantity: "100",
            unitPrice: "300",
            feeAmount: "0",
            currency: "TRY",
            tradeDate: "2026-02-01",
            fxAtTradeDate: "36.00",
            costTry: "30000",
            costUsdHistorical: "833.33",
          },
        ],
      },
    ],
    ...overrides,
  };
}

function makeEmptyState(): StoredAppState {
  return {
    ...createDefaultState(),
    isDemoData: false,
    holdings: [],
    cashflows: [],
    quickEntries: [],
  };
}

function mountBackupCard(state: StoredAppState, onRestoreState = vi.fn()) {
  const host = mount(
    createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, { state, onRestoreState })),
  );
  return { host, onRestoreState };
}

beforeEach(() => {
  clearGoogleDriveToken();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ayarlar");
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
  delete (globalThis as unknown as { google?: unknown }).google;
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  clearGoogleDriveToken();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("Google Drive Hesap Değiştir, Bağlantıyı Kes ve Tek Tıkla Geri Yükleme", () => {
  it("buildRedirectAuthUrl prompt parametresi verildiğinde URL'e ekler, verilmediğinde varsayılan select_account consent kullanır", () => {
    const url = new URL(buildRedirectAuthUrl("https://kendirotan.app", "st-1", "select_account consent"));
    expect(url.searchParams.get("prompt")).toBe("select_account consent");
    const plain = new URL(buildRedirectAuthUrl("https://kendirotan.app", "st-2"));
    expect(plain.searchParams.get("prompt")).toBe("select_account consent");
  });

  it("Bağlantıyı Kes butonu oturumu ve senkron meta verisini kapatırken cihaz verilerini korur", async () => {
    const userState = makeUserState();
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(userState));
    window.localStorage.setItem(DRIVE_LAST_BACKUP_STORAGE_KEY, "2026-04-01T10:00:00.000Z");
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      localUpdatedAt: "2026-04-01T10:00:00.000Z",
      lastAutoSyncAt: "2026-04-01T10:00:00.000Z",
      lastKnownRemoteModifiedAt: "2026-04-01T10:00:00.000Z",
      sessionNeedsRefresh: true,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ code: "NO_COOKIE" }), { status: 401 });
      }
      if (url === "/api/auth/drive/disconnect") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { host } = mountBackupCard(userState);
    await waitMs();

    const disconnectBtn = host.querySelector<HTMLButtonElement>('[data-testid="drive-disconnect-btn"]');
    expect(disconnectBtn).not.toBeNull();
    await act(async () => {
      disconnectBtn!.click();
    });
    await waitMs();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/drive/disconnect",
      expect.objectContaining({ method: "POST" }),
    );
    expect(window.localStorage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY)).toBe("0");
    expect(window.localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY)).toBeNull();
    const meta = readDriveSyncMeta();
    expect(meta.lastKnownRemoteModifiedAt).toBeNull();
    expect(meta.lastAutoSyncAt).toBeNull();
    expect(meta.sessionNeedsRefresh).toBe(false);
    expect(meta.localUpdatedAt).toBe("2026-04-01T10:00:00.000Z");
    expect(window.localStorage.getItem("kendi_rotan_state_v1")).toBe(JSON.stringify(userState));
    expect(host.textContent).toContain("Google Drive bağlantısı kesildi. Cihazdaki verileriniz korundu.");
  });

  it("Hesap Değiştir butonu mevcut oturumu kesip prompt='select_account consent' ile hesap seçiciyi açar", async () => {
    const userState = makeUserState();
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(userState));
    window.localStorage.setItem(DRIVE_LAST_BACKUP_STORAGE_KEY, "2026-04-01T10:00:00.000Z");
    writeDriveAutoSyncEnabled(true);

    let capturedPrompt: string | undefined;
    let capturedSelectAccount: boolean | undefined;
    (globalThis as unknown as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initCodeClient: (cfg: {
            prompt?: string;
            select_account?: boolean;
            callback: (res: { code: string; scope: string }) => void;
          }) => {
            capturedPrompt = cfg.prompt;
            capturedSelectAccount = cfg.select_account;
            return {
              requestCode: () => cfg.callback({ code: "switch-code-1", scope: DRIVE_APPDATA_SCOPE }),
            };
          },
        },
      },
    };

    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url === "/api/auth/drive/disconnect") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === "/api/auth/drive/exchange") {
          return new Response(JSON.stringify({ accessToken: "new-acc-token", expiresIn: 3600 }), {
            status: 200,
          });
        }
        if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
          return new Response(JSON.stringify({ files: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ code: "NO_COOKIE" }), { status: 401 });
      }),
    );

    const { host } = mountBackupCard(userState);
    await waitMs();

    const switchBtn = host.querySelector<HTMLButtonElement>('[data-testid="drive-switch-account-btn"]');
    expect(switchBtn).not.toBeNull();
    await act(async () => {
      switchBtn!.click();
    });
    await waitMs();

    expect(calls).toContain("/api/auth/drive/disconnect");
    expect(calls).toContain("/api/auth/drive/exchange");
    expect(capturedPrompt).toBe("select_account consent");
    expect(capturedSelectAccount).toBe(true);
    expect(window.localStorage.getItem("kendi_rotan_state_v1")).toBe(JSON.stringify(userState));
    expect(host.textContent).toContain("Yeni Google Drive hesabı bağlandı.");
  });

  it("Redirect dönüşünde pendingIntent='switch' ise yeni hesap bağlandı mesajı gösterir", async () => {
    const emptyState = makeEmptyState();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/auth/drive/exchange") {
          return new Response(JSON.stringify({ accessToken: "redir-tok", expiresIn: 3600, hasRefreshCookie: true }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ code: "NO_COOKIE" }), { status: 401 });
      }),
    );
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      value: { ...originalLocation, origin: "https://kendirotan.app", assign: vi.fn(), search: "" },
      configurable: true,
    });
    await startRedirectAuth(Date.now(), "select_account consent");
    const oauthRaw = window.sessionStorage.getItem("kendi_rotan_oauth_state");
    const oauthState = (JSON.parse(String(oauthRaw)) as { state: string }).state;
    savePendingDriveIntent("switch");
    Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
    window.history.replaceState(
      null,
      "",
      `/ayarlar?code=redir-pkce-code&scope=${encodeURIComponent(DRIVE_APPDATA_SCOPE)}&state=${oauthState}`,
    );

    const { host } = mountBackupCard(emptyState);
    await waitMs();
    expect(host.textContent).toContain("Yeni Google Drive hesabı bağlandı.");
    expect(window.localStorage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY)).toBe("1");
    expect(window.localStorage.getItem(DRIVE_SYNC_META_STORAGE_KEY)).not.toBeNull();
  });

  it("Sessiz token döndüğünde popup açmadan boş cihazda tek tıkla geri yükler", async () => {
    const remoteState = makeUserState();
    const envelope = await createBackupEnvelope(remoteState, {
      now: new Date("2026-04-10T12:00:00.000Z"),
    });
    const envelopeJson = serializeBackupEnvelope(envelope);
    const initCodeClientSpy = vi.fn();
    (globalThis as unknown as { google?: unknown }).google = {
      accounts: { oauth2: { initCodeClient: initCodeClientSpy } },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/auth/drive/refresh") {
          return new Response(JSON.stringify({ accessToken: "silent-tok-1", expiresIn: 3600 }), {
            status: 200,
          });
        }
        if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
          return new Response(
            JSON.stringify({ files: [{ id: "file_12345", modifiedTime: "2026-04-10T12:00:00.000Z" }] }),
            { status: 200 },
          );
        }
        if (url.includes("/files/file_12345?alt=media")) {
          return new Response(envelopeJson, { status: 200 });
        }
        return new Response("{}", { status: 404 });
      }),
    );

    const onRestoreState = vi.fn();
    const { host } = mountBackupCard(makeEmptyState(), onRestoreState);
    await waitMs();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!.click();
    });
    await waitMs();

    expect(initCodeClientSpy).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="backup-restore-preview"]')).toBeNull();
    expect(onRestoreState).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY)).toBe("2026-04-10T12:00:00.000Z");
    expect(host.textContent).toContain("Google Drive yedeği başarıyla geri yüklendi.");
  });

  it("Gerçek veri varken onay kartını kaydırır, toast gösterir ve iptalde tarihi değiştirmez", async () => {
    const existingDate = "2026-03-01T08:00:00.000Z";
    window.localStorage.setItem(DRIVE_LAST_BACKUP_STORAGE_KEY, existingDate);

    const remoteState = makeUserState();
    const envelope = await createBackupEnvelope(remoteState, {
      now: new Date("2026-04-10T12:00:00.000Z"),
    });
    const envelopeJson = serializeBackupEnvelope(envelope);
    const scrollSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollSpy;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/auth/drive/refresh") {
          return new Response(JSON.stringify({ accessToken: "silent-tok-2", expiresIn: 3600 }), {
            status: 200,
          });
        }
        if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
          return new Response(
            JSON.stringify({ files: [{ id: "file_99999", modifiedTime: "2026-04-10T12:00:00.000Z" }] }),
            { status: 200 },
          );
        }
        if (url.includes("/files/file_99999?alt=media")) {
          return new Response(envelopeJson, { status: 200 });
        }
        return new Response("{}", { status: 404 });
      }),
    );

    const onRestoreState = vi.fn();
    const { host } = mountBackupCard(makeUserState(), onRestoreState);
    await waitMs();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!.click();
    });
    await waitMs();

    expect(host.querySelector('[data-testid="backup-restore-preview"]')).not.toBeNull();
    expect(onRestoreState).not.toHaveBeenCalled();
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "nearest" });
    expect(host.textContent).toContain("Google Drive yedeği bulundu. Aşağıdaki karttan onaylayın.");
    expect(window.localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY)).toBe(existingDate);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-cancel-btn"]')!.click();
    });
    await waitMs();

    expect(host.querySelector('[data-testid="backup-restore-preview"]')).toBeNull();
    expect(window.localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY)).toBe(existingDate);
  });
});
