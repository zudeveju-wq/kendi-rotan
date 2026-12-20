// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LATEST_BUILD_STORAGE_KEY,
  VERSION_STALE_BLOCK_MESSAGE,
  markVersionStale,
  resetVersionSignalForTests,
} from "@/components/pwa/versionStaleSignal";
import { createDefaultState, STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import {
  PRE_RESTORE_BACKUP_STORAGE_KEY,
  savePreRestoreEmergencySnapshot,
  writeStoredAppState,
} from "@/components/dashboard/portfolioStoreStorage";
import {
  CORRUPT_STATE_QUARANTINE_KEY,
  quarantineCorruptStoredRaw,
} from "@/components/dashboard/storageCorruptionGuard";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { sealVaultImportPlan } from "@/components/entry/localImportVault";
import type { VaultImportPlan } from "@/core/finance";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  confirmPendingRestoreAction,
  runManualDriveBackupWithToken,
  type ManualDriveActionDeps,
} from "@/components/backup/driveManualBackupActions";
import {
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { savePendingDriveIntent, consumePendingDriveIntentRecord } from "@/components/backup/backupUiHelpers";
import { useDriveRedirectCallback } from "@/components/backup/useDriveRedirectCallback";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";
import * as driveVersionedWriteHelper from "@/components/backup/driveVersionedWriteHelper";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createRealState(note: string) {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "11111111-1111-4111-8111-111111111111",
    isDemoData: false,
    cashflows: [
      {
        id: "cf-1",
        flowType: "VARIABLE_EXPENSE" as const,
        category: "FOOD" as const,
        amount: "250.00",
        currency: "TRY" as const,
        flowDate: "2026-12-20",
        note,
      },
    ],
  };
}

describe("Eski sekme yazma kilidi (V3-V5, V15-V16, V18-V19, V24, V26)", () => {
  let mounted: { root: Root; host: HTMLDivElement } | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetVersionSignalForTests("build-v1");
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted!.root.unmount());
      mounted.host.remove();
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  it("V3 & V26: B kayda farkli kimlik yazar -> storage olayi gelmeden bile A yazamaz, depo B ile birebir kalir", () => {
    const bState = createRealState("B sekmesi kaydi");
    const bRaw = JSON.stringify(bState);
    window.localStorage.setItem(STORAGE_KEY, bRaw);
    // B kayda farkli kimlik yazar (storage olayi tetiklenmeden - V26 donmus sekme)
    window.localStorage.setItem(
      LATEST_BUILD_STORAGE_KEY,
      JSON.stringify({ buildId: "build-v2", requestedAt: Date.now() + 5000 }),
    );

    const writeRes = writeStoredAppState(createRealState("A eski yazma"));
    expect(writeRes.written).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(bRaw);

    const emergency = savePreRestoreEmergencySnapshot(bState);
    expect(emergency.saved).toBe(false);
    expect(window.localStorage.getItem(PRE_RESTORE_BACKUP_STORAGE_KEY)).toBeNull();

    expect(quarantineCorruptStoredRaw("{bozuk", window.localStorage)).toBe(false);
    expect(window.localStorage.getItem(CORRUPT_STATE_QUARANTINE_KEY)).toBeNull();
  });

  it("V24 & V4: Eski sekmede gider ekleme bellek, liste, depo ve toplamı degistirmez; basari toasti bastirilir", () => {
    const initialState = createRealState("Mevcut gider");
    const initialRaw = JSON.stringify(initialState);
    window.localStorage.setItem(STORAGE_KEY, initialRaw);

    const toasts: Array<{ msg: string; tone?: string }> = [];
    let latestFeedback: ReturnType<typeof useDashboardFeedbackActions> | null = null;
    let latestStore: ReturnType<typeof usePortfolioStore> | null = null;

    function Harness() {
      const store = usePortfolioStore();
      const feedback = useDashboardFeedbackActions(store, (msg, tone) => {
        toasts.push({ msg, tone });
      });
      latestStore = store;
      latestFeedback = feedback;
      return null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted = { root, host };
    act(() => { root.render(React.createElement(Harness)); });

    expect(latestStore!.state.cashflows).toHaveLength(1);
    const rawBeforeStale = window.localStorage.getItem(STORAGE_KEY);
    markVersionStale("build-v2");

    act(() => {
      latestFeedback!.addCashflow({
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "999.00",
        currency: "TRY",
        flowDate: "2026-12-20",
        note: "Eski sekme gideri",
      });
    });

    expect(latestStore!.state.cashflows).toHaveLength(1);
    expect(latestStore!.state.cashflows[0]?.note).toBe("Mevcut gider");
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawBeforeStale);
    expect(toasts.some((t) => t.tone === "success")).toBe(false);
    expect(toasts.some((t) => t.msg === VERSION_STALE_BLOCK_MESSAGE)).toBe(true);
  });

  it("V16: CSV kasa yazimi await sonrasinda eski olunca localStorage'a yazmaz", async () => {
    const plan: VaultImportPlan = {
      fileFingerprint: "fp-1",
      acceptedCount: 1,
      skippedCount: 0,
      blockedInvalidCount: 0,
      transactions: [
        {
          id: "tx-1",
          symbol: "THYAO.IS",
          side: "buy",
          quantity: "10",
          unitPrice: "100",
          currency: "TRY",
          tradeDate: "2026-12-20",
        },
      ] as unknown as VaultImportPlan["transactions"],
    };
    const origEncrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, "encrypt").mockImplementation(async (...args) => {
      const res = await origEncrypt(...args);
      markVersionStale("build-v2");
      return res;
    });
    await expect(sealVaultImportPlan(plan, "11111111-1111-4111-8111-111111111111")).rejects.toThrow(
      VERSION_STALE_BLOCK_MESSAGE,
    );
    expect(window.localStorage.getItem("kendi_rotan_import_vault_v1")).toBeNull();
  });

  it("V5 & V15: Otomatik Drive gonderimi await ortasinda eski olunca yukleme yapmaz ve dirtyAt korunur", async () => {
    const state = createRealState("Bekleyen veri");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T08:00:00.000Z", lastKnownRemoteFileId: "file-base" });

    vi.spyOn(googleDriveBackup, "isGoogleDriveConfigured").mockReturnValue(true);
    vi.spyOn(googleDriveBackup, "isEmbeddedWebView").mockReturnValue(false);
    const tokenDeferred = createDeferred<string | null>();
    vi.spyOn(googleDriveBackup, "trySilentAccessToken").mockImplementation(() => tokenDeferred.promise);
    const uploadSpy = vi.spyOn(googleDriveBackup, "uploadBackupToDrive");

    const pushPromise = runDriveAutoPush(state);
    markVersionStale("build-v2");
    tokenDeferred.resolve("tok-1");
    const result = await pushPromise;

    expect(result.pushed).toBe(false);
    expect(uploadSpy).not.toHaveBeenCalled();
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-20T08:00:00.000Z");
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe("file-base");
  });

  it("V18: Aga cikmis Drive yuklemesi basarili donerse sonuc metaya islenir, yeni gonderim baslamaz", async () => {
    const state = createRealState("Aga cikan veri");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T08:00:00.000Z", lastKnownRemoteFileId: "file-old" });

    vi.spyOn(googleDriveBackup, "isGoogleDriveConfigured").mockReturnValue(true);
    vi.spyOn(googleDriveBackup, "isEmbeddedWebView").mockReturnValue(false);
    vi.spyOn(driveVersionedWriteHelper, "prepareVersionedDriveUpload").mockResolvedValue({
      ok: true,
      mode: "standard_plain",
      pkg: {
        schemaVersion: 2,
        format: "kendi-rotan/backup/v2",
        appVersion: "1.0.0",
        exportedAt: "2026-12-20T08:01:00.000Z",
        checksumSha256: "abc123",
        payload: state,
      },
      expectedRemoteModifiedTime: null,
      pregeneratedFileId: "pre-1",
      parentFileId: "file-old",
      parentChecksumSha256: null,
      fileName: "backup.json",
      remoteState: { kind: "empty" },
    });

    const uploadDeferred = createDeferred<{ id: string; modifiedTime: string; name: string }>();
    vi.spyOn(googleDriveBackup, "uploadBackupToDrive").mockImplementation(() => uploadDeferred.promise);

    const pushPromise = runDriveAutoPush(state, "tok-1");
    // Upload aga cikana kadar microtask ilerlet
    await vi.waitFor(() => {
      expect(googleDriveBackup.uploadBackupToDrive).toHaveBeenCalledTimes(1);
    });
    markVersionStale("build-v2");
    uploadDeferred.resolve({
      id: "file-new-18",
      modifiedTime: "2026-12-20T08:01:05.000Z",
      name: "backup.json",
    });

    const result = await pushPromise;
    expect(result.pushed).toBe(true);
    expect(result.needsFollowUpPush).toBe(false);
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe("file-new-18");
  });

  it("V5 & K3: Eski sekmede bekleyen geri yukleme onayi reddedilir", () => {
    const onRestore = vi.fn(() => true);
    const toasts: string[] = [];
    markVersionStale("build-v2");

    confirmPendingRestoreAction(
      {
        source: "file",
        envelope: {
          schemaVersion: 2,
          format: "kendi-rotan/backup/v2",
          appVersion: "1.0.0",
          exportedAt: "2026-12-20T08:00:00.000Z",
          checksumSha256: "chk",
          payload: createRealState("Dosya verisi"),
        },
        summary: {
          portfolioCount: 1,
          assetCount: 1,
          tradeCount: 0,
          cashflowCount: 1,
          exportedAt: "2026-12-20T08:00:00.000Z",
        },
      },
      {
        onRestoreRef: { current: onRestore },
        autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as unknown as ManualDriveActionDeps["autoSyncRef"]["current"] },
        setPendingRestore: vi.fn(),
        setErrorMsg: vi.fn(),
        setLastDriveBackupAt: vi.fn(),
        showToast: (m) => toasts.push(m),
        updateLocalMeta: vi.fn(),
      },
    );

    expect(onRestore).not.toHaveBeenCalled();
    expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });

  it("V19: OAuth donusunde eski sekme bekleyen isi calistirmaz, niyeti yenileme sonrasi icin korur", async () => {
    window.history.pushState({}, "", "/?code=auth-code&state=s1");
    savePendingDriveIntent("backup");
    vi.spyOn(googleDriveBackup, "handleRedirectAuthCallback").mockResolvedValue("tok-oauth");
    markVersionStale("build-v2");

    const execBackup = vi.fn(async () => undefined);
    const execRestore = vi.fn(async () => undefined);
    const toasts: string[] = [];

    function RedirectHarness() {
      useDriveRedirectCallback({
        stateRef: { current: createRealState("OAuth") },
        autoSyncRef: {
          current: {
            flushPendingPushNow: vi.fn(),
            triggerSmartPullCheck: vi.fn(),
          } as unknown as ManualDriveActionDeps["autoSyncRef"]["current"],
        },
        executeDriveBackupWithToken: execBackup,
        executeDriveRestoreWithToken: execRestore,
        setErrorMsg: vi.fn(),
        showToast: (m) => toasts.push(m),
      });
      return null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted = { root, host };
    act(() => { root.render(React.createElement(RedirectHarness)); });

    await vi.waitFor(() => {
      expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE);
    });
    expect(execBackup).not.toHaveBeenCalled();
    expect(consumePendingDriveIntentRecord()?.intent).toBe("backup");
  });

  it("V5: Elle Drive yedegi stale durumunda uploadBackupToDrive cagirmaz", async () => {
    const uploadSpy = vi.spyOn(googleDriveBackup, "uploadBackupToDrive");
    const toasts: string[] = [];
    markVersionStale("build-v2");

    await runManualDriveBackupWithToken("tok-1", {
      stateRef: { current: createRealState("Elle yedek") },
      onRestoreRef: { current: vi.fn() },
      autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as unknown as ManualDriveActionDeps["autoSyncRef"]["current"] },
      resolveEffectivePassphrase: () => "",
      setBusyAction: vi.fn(),
      setErrorMsg: vi.fn(),
      setPendingRestore: vi.fn(),
      setLastDriveBackupAt: vi.fn(),
      setPassphraseOpen: vi.fn(),
      setConflictBranches: vi.fn(),
      setPreviousVersions: vi.fn(),
      showToast: (m) => toasts.push(m),
    });

    expect(uploadSpy).not.toHaveBeenCalled();
    expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });
});
