// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DRIVE_PENDING_INTENT_STORAGE_KEY,
  savePendingDriveIntent,
} from "@/components/backup/backupUiHelpers";
import {
  clearDriveSyncTracking,
  clearDriveWriteBrake,
  readDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  loadGoogleIdentityScript: vi.fn(async () => undefined),
  trySilentAccessToken: vi.fn(async () => null),
  authorizeGoogleDrive: vi.fn(async () => ({ status: "redirecting" })),
  handleRedirectAuthCallback: vi.fn(async () => "redirect-token"),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  downloadBackupFromDrive: vi.fn(),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) {
      super(msg);
      this.code = code;
    }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const REDIRECT_CANCEL_MSG =
  "Veriler başka bir sekmede güncellendi; geri yükleme iptal edildi. Yedeği yeniden açın.";

function buildRealState(note: string, amount: string, cfId: string): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1,
    isDemoData: false,
    deviceId: "11111111-1111-4111-8111-111111111111",
    usdTryRate: "35.00",
    holdings: [
      {
        id: "h-1",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "3000.00",
        costTry: "2500.00",
        portfolioId: "default",
      },
    ],
    recurringTemplates: [],
    cashflows: [
      {
        id: cfId,
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount,
        currency: "TRY",
        flowDate: "2026-12-05",
        isRecurring: false,
        note,
      },
    ],
  };
}

function buildEmptyRealState(): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1,
    isDemoData: false,
    deviceId: "11111111-1111-4111-8111-111111111111",
    usdTryRate: "35.00",
    holdings: [],
    cashflows: [],
    recurringTemplates: [],
  };
}

const WAIT_OPTS = { timeout: 2000 };

function readNormalizedStorage(): StoredAppState | null {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw ? parseStoredAppState(raw, createDefaultState()) : null;
}

describe("KR-FIN-AY-02-EK2 · Yönlendirme Dönüşü Geri Yükleme Parmak İzi (T-F31-a/b/c/d)", () => {
  const roots: Root[] = [];

  function mountHarness(onRestoreOverride?: (next: Partial<StoredAppState>) => boolean | void) {
    let latestStore!: ReturnType<typeof usePortfolioStore>;
    let latestAutoSync!: ReturnType<typeof useDriveAutoSync>;
    let latestBackup!: ReturnType<typeof useDriveAndFileBackup>;

    function Harness() {
      const store = usePortfolioStore();
      const restoreFn = onRestoreOverride ?? store.restoreState;
      const autoSync = useDriveAutoSync({
        state: store.state,
        hydrated: store.hydrated,
        userMutationSeq: store.userMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked,
        onRestoreState: restoreFn,
        active: true,
      });
      const backup = useDriveAndFileBackup(
        store.state,
        restoreFn,
        autoSync,
        store.storageProtectionLocked,
      );
      latestStore = store;
      latestAutoSync = autoSync;
      latestBackup = backup;
      return null;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness)));
    });
    return {
      root,
      get store() {
        return latestStore;
      },
      get autoSync() {
        return latestAutoSync;
      },
      get backup() {
        return latestBackup;
      },
      unmount() {
        act(() => {
          root.unmount();
        });
      },
    };
  }

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/ayarlar");
    clearDriveSyncTracking();
    clearDriveWriteBrake();
    writeDriveAutoSyncEnabled(false);
    vi.clearAllMocks();
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockResolvedValue(null);
    vi.mocked(googleDriveBackup.authorizeGoogleDrive).mockResolvedValue({
      status: "redirecting",
    });
    vi.mocked(googleDriveBackup.handleRedirectAuthCallback).mockResolvedValue("redirect-token");
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "empty",
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockReset();
  });

  afterEach(async () => {
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) {
      try {
        act(() => root.unmount());
      } catch {
        // Zaten unmount edilmis olabilir.
      }
    }
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/ayarlar");
    document.body.innerHTML = "";
  });

  it("T-F31-a: yönlendirme sürerken B kayıtları siler; dönüşte onRestore çağrılmaz, depo B kalır, niyet temizlenir", async () => {
    const stateA = buildRealState("Sekme A ilk", "1500.00", "cf-a-f31a");
    const stateBEmpty = buildEmptyRealState();
    const envelope = await createBackupEnvelope(buildRealState("Drive eski", "500.00", "cf-drv-f31a"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "standard_plain",
      metadata: { id: "file-f31a", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256,
      hasEncryptedHistory: false,
      previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);

    // 1. Sayfa: A geri yükleme başlatır -> yönlendirmeye düşer (niyet + parmak izi sessionStorage'a yazılır)
    const beforeRedirect = mountHarness();
    await vi.waitFor(() => expect(beforeRedirect.store.hydrated).toBe(true), WAIT_OPTS);
    act(() => {
      beforeRedirect.backup.handleDriveRestore();
    });
    await vi.waitFor(() => {
      expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).not.toBeNull();
      expect(beforeRedirect.backup.busyAction).toBeNull();
    }, WAIT_OPTS);
    beforeRedirect.unmount();

    // Yönlendirme sürerken B tüm kayıtları siler
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateBEmpty));
    const expectedB = parseStoredAppState(JSON.stringify(stateBEmpty), createDefaultState());
    const metaBefore = readDriveSyncMeta();

    // 2. Sayfa (yeniden yükleme + OAuth dönüşü)
    window.history.replaceState({}, "", "/ayarlar?code=oauth-code&state=oauth-state");
    const onRestoreSpy = vi.fn(() => true);
    const afterRedirect = mountHarness(onRestoreSpy);
    await vi.waitFor(() => {
      expect(afterRedirect.backup.errorMsg).toBe(REDIRECT_CANCEL_MSG);
      expect(afterRedirect.backup.busyAction).toBeNull();
    }, WAIT_OPTS);

    expect(onRestoreSpy).not.toHaveBeenCalled();
    expect(readNormalizedStorage()).toEqual(expectedB);
    expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toBeNull();
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe(metaBefore.lastKnownRemoteFileId);
  });

  it("T-F31-b (yanlış iptal yok): dönüşte yalnız açılış normalleştirmesi ve piyasa fiyatı değişmiş; geri yükleme çalışır", async () => {
    const stateA = buildRealState("Sekme A ilk", "1500.00", "cf-a-f31b");
    const envelope = await createBackupEnvelope(buildRealState("Drive yeni", "9900.00", "cf-drv-f31b"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "standard_plain",
      metadata: { id: "file-f31b", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256,
      hasEncryptedHistory: false,
      previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);

    const beforeRedirect = mountHarness();
    await vi.waitFor(() => expect(beforeRedirect.store.hydrated).toBe(true), WAIT_OPTS);
    act(() => {
      beforeRedirect.backup.handleDriveRestore();
    });
    await vi.waitFor(() => {
      expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).not.toBeNull();
      expect(beforeRedirect.backup.busyAction).toBeNull();
    }, WAIT_OPTS);
    beforeRedirect.unmount();

    // Dönüşte depoda yalnız açılış normalleştirmesi (vaultVersion silinmiş, portfolioType eklenmiş) ve piyasa fiyatı/kur değişmiş
    const normalizedAndPriced = {
      ...stateA,
      usdTryRate: "38.45",
      portfolios: (stateA.portfolios ?? []).map((p) => ({ ...p, portfolioType: "genel" as const })),
      holdings: stateA.holdings.map((h) => ({
        ...h,
        marketValueTry: "3950.00",
        unitPrice: "395.00",
        priceAsOf: "2026-12-20T09:00:00.000Z",
      })),
    };
    const withoutLegacy = { ...(normalizedAndPriced as Record<string, unknown>) };
    delete withoutLegacy.vaultVersion;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(withoutLegacy));

    window.history.replaceState({}, "", "/ayarlar?code=oauth-code&state=oauth-state");
    const afterRedirect = mountHarness();
    await vi.waitFor(() => {
      expect(afterRedirect.backup.pendingRestore).not.toBeNull();
      expect(afterRedirect.backup.busyAction).toBeNull();
    }, WAIT_OPTS);

    expect(afterRedirect.backup.errorMsg).toBeNull();
    expect(afterRedirect.backup.pendingRestore?.envelope.payload.cashflows[0]?.id).toBe("cf-drv-f31b");
  });

  it("T-F31-c (eski niyet): parmak izsiz eski niyet + boş depo -> anında yazma yok, önizleme oluşur", async () => {
    const stateBEmpty = buildEmptyRealState();
    const envelope = await createBackupEnvelope(buildRealState("Drive yedek", "700.00", "cf-drv-f31c"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateBEmpty));
    // Eski biçim niyet: stateFingerprint yok
    savePendingDriveIntent("restore");

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "standard_plain",
      metadata: { id: "file-f31c", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256,
      hasEncryptedHistory: false,
      previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);

    window.history.replaceState({}, "", "/ayarlar?code=oauth-code&state=oauth-state");
    const onRestoreSpy = vi.fn(() => true);
    const afterRedirect = mountHarness(onRestoreSpy);
    await vi.waitFor(() => {
      expect(afterRedirect.backup.pendingRestore).not.toBeNull();
      expect(afterRedirect.backup.busyAction).toBeNull();
    }, WAIT_OPTS);

    expect(onRestoreSpy).not.toHaveBeenCalled();
    expect(afterRedirect.backup.pendingRestore?.envelope.payload.cashflows[0]?.id).toBe("cf-drv-f31c");
  });

  it("T-F31-d: useDriveAutoSync 'daha yeni yedek' yönlendirme yolunda B kayıtları siler; dönüşte iptal edilir", async () => {
    const stateA = buildRealState("Sekme A oto", "2200.00", "cf-a-f31d");
    const stateBEmpty = buildEmptyRealState();
    const envelope = await createBackupEnvelope(buildRealState("Drive oto", "400.00", "cf-drv-f31d"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "standard_plain",
      metadata: { id: "file-f31d", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256,
      hasEncryptedHistory: false,
      previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);

    const beforeRedirect = mountHarness();
    await vi.waitFor(() => expect(beforeRedirect.store.hydrated).toBe(true), WAIT_OPTS);
    await act(async () => {
      await beforeRedirect.autoSync.loadNewerRemoteBackup();
    });
    await vi.waitFor(() => {
      expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).not.toBeNull();
    }, WAIT_OPTS);
    beforeRedirect.unmount();

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateBEmpty));
    const expectedB = parseStoredAppState(JSON.stringify(stateBEmpty), createDefaultState());

    window.history.replaceState({}, "", "/ayarlar?code=oauth-code&state=oauth-state");
    const onRestoreSpy = vi.fn(() => true);
    const afterRedirect = mountHarness(onRestoreSpy);
    await vi.waitFor(() => {
      expect(afterRedirect.backup.errorMsg).toBe(REDIRECT_CANCEL_MSG);
      expect(afterRedirect.backup.busyAction).toBeNull();
    }, WAIT_OPTS);

    expect(onRestoreSpy).not.toHaveBeenCalled();
    expect(readNormalizedStorage()).toEqual(expectedB);
    expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toBeNull();
  });
});
