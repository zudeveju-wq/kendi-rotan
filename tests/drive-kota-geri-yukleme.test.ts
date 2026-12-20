// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_QUOTA_RESTORE_WARNING } from "@/components/backup/backupUiHelpers";
import {
  clearDriveSyncTracking,
  clearDriveWriteBrake,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  loadGoogleIdentityScript: vi.fn(async () => undefined),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  authorizeGoogleDrive: vi.fn(async () => ({ status: "token", accessToken: "mock-token" })),
  downloadBackupFromDrive: vi.fn(),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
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

function buildRealState(): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1,
    isDemoData: false,
    deviceId: "11111111-1111-4111-8111-111111111111",
    usdTryRate: "35.00",
    holdings: [],
    recurringTemplates: [],
    cashflows: [
      {
        id: "cf-local-1",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "1500.00",
        currency: "TRY",
        flowDate: "2026-12-05",
        isRecurring: false,
        note: "Yerel",
      },
    ],
  };
}

function buildDemoState(): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1,
    isDemoData: true,
    deviceId: "11111111-1111-4111-8111-111111111111",
    usdTryRate: "35.00",
  };
}

const WAIT_OPTS = { timeout: 2000 };

describe("KR-FIN-AY-02 · F27 Depolama Kotası Doluyken Otomatik Drive Geri Yükleme (T-F27a/b)", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearDriveSyncTracking();
    clearDriveWriteBrake();
    writeDriveAutoSyncEnabled(true);
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) {
      act(() => root.unmount());
    }
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("T-F27a: demo durumunda loadNewerRemoteBackup onRestore false dönerse meta güncellenmez, kota uyarısı gösterilir", async () => {
    const remoteEnvelope = await createBackupEnvelope(buildRealState());
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async (_tok, opts) => {
      opts?.onMetadata?.({
        id: "remote-f27a",
        modifiedTime: "2026-12-19T18:30:00.000Z",
        remoteChecksum: remoteEnvelope.checksumSha256,
        mode: "standard_plain",
      });
      return remoteEnvelope;
    });

    let latestCtrl!: ReturnType<typeof useDriveAutoSync>;
    const onRestore = vi.fn(() => false);
    function Harness() {
      latestCtrl = useDriveAutoSync({
        state: buildDemoState(),
        hydrated: true,
        onRestoreState: onRestore,
        active: true,
      });
      return null;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness)));
    });
    await act(async () => {
      await latestCtrl.loadNewerRemoteBackup();
    });
    await vi.waitFor(() => {
      expect(latestCtrl.remoteActionError).toBe(STORAGE_QUOTA_RESTORE_WARNING);
    }, WAIT_OPTS);

    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBeNull();
    const toastMsg = document.querySelector('[data-testid="action-toast-message"]')?.textContent ?? "";
    expect(toastMsg).toBe(STORAGE_QUOTA_RESTORE_WARNING);
  });

  it("T-F27b: dirtyAt doluyken confirmRemotePreview onRestore false dönerse dirtyAt ve newerRemoteBackup korunur", async () => {
    const localState = buildRealState();
    const remoteEnvelope = await createBackupEnvelope({
      ...localState,
      cashflows: [
        {
          id: "cf-remote-f27b",
          flowType: "INCOME",
          category: "SALARY",
          amount: "40000.00",
          currency: "TRY",
          flowDate: "2026-12-01",
          isRecurring: false,
          note: "Uzak",
        },
      ],
    });
    updateDriveSyncMeta({
      dirtyAt: "2026-12-19T17:45:00.000Z",
      lastKnownRemoteFileId: "base-f27b",
      lastKnownRemoteModifiedAt: "2026-12-19T17:00:00.000Z",
    });
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "standard_plain",
      metadata: { id: "remote-f27b", modifiedTime: "2026-12-19T19:00:00.000Z" },
      checksumSha256: remoteEnvelope.checksumSha256,
      hasEncryptedHistory: false,
      previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async (_tok, opts) => {
      opts?.onMetadata?.({
        id: "remote-f27b",
        modifiedTime: "2026-12-19T19:00:00.000Z",
        remoteChecksum: remoteEnvelope.checksumSha256,
        mode: "standard_plain",
      });
      return remoteEnvelope;
    });

    let latestCtrl!: ReturnType<typeof useDriveAutoSync>;
    const onRestore = vi.fn(() => false);
    function Harness() {
      latestCtrl = useDriveAutoSync({
        state: localState,
        hydrated: true,
        onRestoreState: onRestore,
        active: true,
      });
      return null;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness)));
    });
    await act(async () => {
      await latestCtrl.triggerSmartPullCheck(true);
    });
    await vi.waitFor(() => expect(latestCtrl.newerRemoteBackup).not.toBeNull(), WAIT_OPTS);

    await act(async () => {
      await latestCtrl.loadNewerRemoteBackup();
    });
    await vi.waitFor(() => expect(latestCtrl.pendingRemotePreview).not.toBeNull(), WAIT_OPTS);

    act(() => {
      latestCtrl.confirmRemotePreview();
    });
    await vi.waitFor(() => {
      expect(latestCtrl.remoteActionError).toBe(STORAGE_QUOTA_RESTORE_WARNING);
    }, WAIT_OPTS);

    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-19T17:45:00.000Z");
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe("base-f27b");
    expect(latestCtrl.newerRemoteBackup).not.toBeNull();
  });
});
