// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BACKUP_REMINDER_SNOOZE_MS,
  LOCAL_FILE_EXPORT_AT_KEY,
  countActiveVaultRecords,
  hasAnyBackup,
  writeOnboardingDismissed,
} from "@/components/backup/localBackupState";
import {
  DEFAULT_DRIVE_SYNC_META,
  readDriveSyncMeta,
  updateDriveSyncMeta,
} from "@/components/backup/driveAutoSyncState";
import { resolveFileExportFeedback } from "@/components/backup/backupUiHelpers";
import { createFileBackupActions } from "@/components/backup/useFileBackupActions";
import { isBackupReminderBlockedByAlerts } from "@/components/backup/useLocalBackupStatus";
import { LocalBackupReminderBar } from "@/components/dashboard/LocalBackupReminderBar";
import {
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { exportBackupToFile } from "@/lib/backup/fileBackup";

vi.mock("@/lib/backup/fileBackup", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/fileBackup")>(
    "@/lib/backup/fileBackup",
  );
  return { ...actual, exportBackupToFile: vi.fn() };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function render(node: ReactNode): Promise<Root> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return root;
}

function buildState(opts: {
  holdings?: number;
  cashflows?: number;
  activeDebts?: number;
  deletedDebts?: number;
}): StoredAppState {
  const base = createDefaultState();
  base.holdings = Array.from({ length: opts.holdings ?? 0 }, (_, i) => ({
    id: `h-${i}`,
    symbol: `S${i}`,
    name: `V${i}`,
    assetClass: "BIST",
    currency: "TRY",
    quantity: "1",
    marketValueTry: "100",
    costTry: "100",
  }));
  base.cashflows = Array.from({ length: opts.cashflows ?? 0 }, (_, i) => ({
    id: `c-${i}`,
    flowType: "income",
    category: "salary",
    amount: "1000",
    currency: "TRY",
    flowDate: "2026-12-01",
    isRecurring: false,
    note: "",
  })) as StoredAppState["cashflows"];
  const mkDebt = (id: string, deletedAt?: string) => ({
    id,
    title: id,
    kind: "loan" as const,
    currency: "TRY" as const,
    remainingAmount: "500",
    includeInNetWorth: true,
    autoPayEnabled: false,
    autoPostToCashflow: false,
    processedMonths: [],
    status: "active" as const,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...(deletedAt ? { deletedAt } : {}),
  });
  base.debts = [
    ...Array.from({ length: opts.activeDebts ?? 0 }, (_, i) => mkDebt(`da-${i}`)),
    ...Array.from({ length: opts.deletedDebts ?? 0 }, (_, i) =>
      mkDebt(`dd-${i}`, "2026-12-02T00:00:00.000Z"),
    ),
  ];
  return base;
}

describe("KR-DEMO-KALDIR-02 · Yedek hatırlatma bandı (K3, K5, K6, K7, K8)", () => {
  const roots: Root[] = [];

  afterEach(async () => {
    vi.useRealTimers();
    vi.mocked(exportBackupToFile).mockReset();
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("K3: Drive yedeği ve dosya dışa aktarma durumları doğru değerlendirilir", async () => {
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(false);
    // T5 hazırlık: yalnız lastAutoSyncAt tek başına yeterli değildir
    updateDriveSyncMeta({ lastAutoSyncAt: "2026-12-28T10:00:00.000Z", lastKnownRemoteFileId: null });
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(false);
    // T6: temizleme yok, dosya kimliği dolu -> var
    updateDriveSyncMeta({ lastKnownRemoteFileId: "file-123", clearedLocalDataAt: null });
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(true);
    updateDriveSyncMeta({ lastKnownRemoteFileId: null, lastAutoSyncAt: null });
    window.localStorage.setItem(LOCAL_FILE_EXPORT_AT_KEY, "not-a-date");
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(false);

    const setBusyAction = vi.fn();
    const actions = createFileBackupActions({
      stateRef: { current: createDefaultState() },
      runFileGuarded: (fn) => fn(),
      setBusyAction,
      setErrorMsg: vi.fn(),
      setLastFailedIntent: vi.fn(),
      setPendingRestore: vi.fn(),
      showToast: vi.fn(),
    });
    vi.mocked(exportBackupToFile).mockResolvedValueOnce({ status: "cancelled" });
    actions.handleFileExport();
    await vi.waitFor(() => {
      expect(exportBackupToFile).toHaveBeenCalledTimes(1);
      expect(setBusyAction).toHaveBeenLastCalledWith(null);
    });
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(false);

    vi.mocked(exportBackupToFile).mockResolvedValueOnce({
      status: "downloaded",
      fileName: "test.json",
    });
    actions.handleFileExport();
    await vi.waitFor(() => {
      expect(exportBackupToFile).toHaveBeenCalledTimes(2);
      expect(setBusyAction).toHaveBeenLastCalledWith(null);
    });
    const feedback = resolveFileExportFeedback({ status: "downloaded", fileName: "test.json" });
    expect(feedback.toast).toBeTruthy();
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(true);
  });

  it("K5: bant 2 kayıtta yok, 3 etkin kayıtta var, silinenler sayılmaz, yedek varsa yok", async () => {
    writeOnboardingDismissed();
    const s2 = buildState({ holdings: 1, cashflows: 1 });
    const s3 = buildState({ holdings: 2, cashflows: 1 });
    const s2Del = buildState({ holdings: 1, activeDebts: 1, deletedDebts: 1 });
    expect(countActiveVaultRecords(s2)).toBe(2);
    expect(countActiveVaultRecords(s3)).toBe(3);
    expect(countActiveVaultRecords(s2Del)).toBe(2);

    roots.push(
      await render(
        createElement(LocalBackupReminderBar, {
          recordCount: countActiveVaultRecords(s2),
          hasBackup: false,
          hasCompetingAlert: false,
          onOpenBackupSettings: vi.fn(),
        }),
      ),
    );
    expect(document.querySelector('[data-testid="local-backup-reminder-bar"]')).toBeNull();
    roots.push(
      await render(
        createElement(LocalBackupReminderBar, {
          recordCount: countActiveVaultRecords(s3),
          hasBackup: false,
          hasCompetingAlert: false,
          onOpenBackupSettings: vi.fn(),
        }),
      ),
    );
    expect(document.querySelector('[data-testid="local-backup-reminder-bar"]')).not.toBeNull();
    roots.push(
      await render(
        createElement(LocalBackupReminderBar, {
          recordCount: countActiveVaultRecords(s3),
          hasBackup: true,
          hasCompetingAlert: false,
          onOpenBackupSettings: vi.fn(),
        }),
      ),
    );
    expect(document.querySelectorAll('[data-testid="local-backup-reminder-bar"]').length).toBe(1);
  });

  it("K6: Daha sonra düğmesi bandı 7 gün susturur", async () => {
    vi.useFakeTimers();
    const t0 = new Date("2026-12-01T12:00:00.000Z").getTime();
    vi.setSystemTime(t0);
    writeOnboardingDismissed();

    const r1 = await render(
      createElement(LocalBackupReminderBar, {
        recordCount: 3,
        hasBackup: false,
        hasCompetingAlert: false,
        onOpenBackupSettings: vi.fn(),
      }),
    );
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-testid="local-backup-reminder-snooze-btn"]')
        ?.click();
    });
    expect(document.querySelector('[data-testid="local-backup-reminder-bar"]')).toBeNull();
    await act(async () => {
      r1.unmount();
    });

    vi.setSystemTime(t0 + BACKUP_REMINDER_SNOOZE_MS - 60 * 60 * 1000);
    const r2 = await render(
      createElement(LocalBackupReminderBar, {
        recordCount: 3,
        hasBackup: false,
        hasCompetingAlert: false,
        onOpenBackupSettings: vi.fn(),
      }),
    );
    expect(document.querySelector('[data-testid="local-backup-reminder-bar"]')).toBeNull();
    await act(async () => {
      r2.unmount();
    });

    vi.setSystemTime(t0 + BACKUP_REMINDER_SNOOZE_MS + 60 * 1000);
    roots.push(
      await render(
        createElement(LocalBackupReminderBar, {
          recordCount: 3,
          hasBackup: false,
          hasCompetingAlert: false,
          onOpenBackupSettings: vi.fn(),
        }),
      ),
    );
    expect(document.querySelector('[data-testid="local-backup-reminder-bar"]')).not.toBeNull();
  });

  it("K7 + E2 + E3: isBackupReminderBlockedByAlerts her koşulda tek tek true, hepsi kapalıyken false", () => {
    const baseDrive = {
      autoSyncEnabled: true,
      isAutoSyncing: false,
      syncMeta: { ...DEFAULT_DRIVE_SYNC_META },
      pendingContinuePrompt: null,
      newerRemoteBackup: null,
      autoLoadedUndo: null,
      pendingRemotePreview: null,
      remoteActionError: null,
    };
    const base = {
      driveAutoSync: baseDrive,
      versionStatus: "current",
      storageProtectionLocked: false,
    };
    expect(isBackupReminderBlockedByAlerts(base)).toBe(false);

    const cases: Array<[string, Parameters<typeof isBackupReminderBlockedByAlerts>[0]]> = [
      ["versionStale", { ...base, versionStatus: "stale" }],
      ["storageProtectionLocked", { ...base, storageProtectionLocked: true }],
      ["isAutoSyncing (E3)", { ...base, driveAutoSync: { ...baseDrive, isAutoSyncing: true } }],
      [
        "attention:locked",
        {
          ...base,
          driveAutoSync: {
            ...baseDrive,
            syncMeta: { ...DEFAULT_DRIVE_SYNC_META, e2eeSyncPaused: true },
          },
        },
      ],
      [
        "attention:conflict",
        {
          ...base,
          driveAutoSync: {
            ...baseDrive,
            syncMeta: { ...DEFAULT_DRIVE_SYNC_META, hasRemoteConflict: true },
          },
        },
      ],
      [
        "attention:refresh",
        {
          ...base,
          driveAutoSync: {
            ...baseDrive,
            syncMeta: { ...DEFAULT_DRIVE_SYNC_META, sessionNeedsRefresh: true },
          },
        },
      ],
      [
        "attention:prompt",
        {
          ...base,
          driveAutoSync: {
            ...baseDrive,
            pendingContinuePrompt: {} as never,
            syncMeta: {
              ...DEFAULT_DRIVE_SYNC_META,
              lastSyncErrorAt: "2026-12-28T10:00:00.000Z",
            },
          },
        },
      ],
      [
        "attention:failed",
        {
          ...base,
          driveAutoSync: {
            ...baseDrive,
            syncMeta: {
              ...DEFAULT_DRIVE_SYNC_META,
              lastSyncErrorAt: "2026-12-28T10:00:00.000Z",
            },
          },
        },
      ],
      [
        "attention:cleared",
        {
          ...base,
          driveAutoSync: {
            ...baseDrive,
            syncMeta: {
              ...DEFAULT_DRIVE_SYNC_META,
              dirtyAt: "2026-12-28T10:00:00.000Z",
              clearedLocalDataAt: "2026-12-28T09:00:00.000Z",
              lastKnownRemoteFileId: "file-1",
            },
          },
        },
      ],
      ["newerRemoteBackup", { ...base, driveAutoSync: { ...baseDrive, newerRemoteBackup: {} as never } }],
      [
        "pendingContinuePrompt",
        { ...base, driveAutoSync: { ...baseDrive, pendingContinuePrompt: {} as never } },
      ],
      ["autoLoadedUndo", { ...base, driveAutoSync: { ...baseDrive, autoLoadedUndo: {} as never } }],
      [
        "pendingRemotePreview",
        { ...base, driveAutoSync: { ...baseDrive, pendingRemotePreview: {} as never } },
      ],
      [
        "remoteActionError",
        { ...base, driveAutoSync: { ...baseDrive, remoteActionError: "hata" } },
      ],
    ];
    for (const [label, input] of cases) {
      expect(isBackupReminderBlockedByAlerts(input), label).toBe(true);
    }
  });

  it("K7: hasCompetingAlert açıkken bant görünmez", async () => {
    writeOnboardingDismissed();
    roots.push(
      await render(
        createElement(LocalBackupReminderBar, {
          recordCount: 5,
          hasBackup: false,
          hasCompetingAlert: true,
          onOpenBackupSettings: vi.fn(),
        }),
      ),
    );
    expect(document.querySelector('[data-testid="local-backup-reminder-bar"]')).toBeNull();
  });
});
