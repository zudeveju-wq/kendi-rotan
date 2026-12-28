// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_FILE_EXPORT_AT_KEY,
  hasAnyBackup,
  writeLastFileExportAt,
  writeOnboardingDismissed,
} from "@/components/backup/localBackupState";
import {
  readDriveSyncMeta,
  updateDriveSyncMeta,
} from "@/components/backup/driveAutoSyncState";
import {
  executeAtomicLocalClear,
  isDriveAutoPushHeldAfterClear,
  releaseClearedFlagWithoutBaseline,
} from "@/components/backup/driveClearHold";
import { getDriveSyncAttentionKind } from "@/components/dashboard/DriveSyncAttentionBar";
import { LocalBackupReminderBar } from "@/components/dashboard/LocalBackupReminderBar";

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

describe("KR-DEMO-KALDIR-02 · EK3 temizleme sonrası yedek durumu (T1–T7)", () => {
  const roots: Root[] = [];

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("T1–T7: temizlemeden sonra Drive dosya kimliği kalsa da yedek yok sayılır", async () => {
    // T1: Drive alanları dolu -> gerçek executeAtomicLocalClear -> yedek yok
    updateDriveSyncMeta({
      lastKnownRemoteFileId: "drive-file-1",
      lastAutoSyncAt: "2026-12-28T09:00:00.000Z",
      clearedLocalDataAt: null,
    });
    writeLastFileExportAt("2026-12-28T09:05:00.000Z");
    expect(executeAtomicLocalClear({ persistCleared: () => ({ written: true }) })).toBe(true);
    expect(window.localStorage.getItem(LOCAL_FILE_EXPORT_AT_KEY)).toBeNull();

    const afterClear = readDriveSyncMeta();
    expect(afterClear.lastKnownRemoteFileId).toBe("drive-file-1");
    expect(afterClear.clearedLocalDataAt).toBeTruthy();
    expect(hasAnyBackup(afterClear)).toBe(false);

    // T7: otomatik yedek koruması hâlâ true
    expect(isDriveAutoPushHeldAfterClear(afterClear)).toBe(true);

    // T2: otomatik yedek kapalı, kart gizli, 3 kayıt -> bant görünür
    writeOnboardingDismissed();
    roots.push(
      await render(
        createElement(LocalBackupReminderBar, {
          recordCount: 3,
          hasBackup: hasAnyBackup(readDriveSyncMeta()),
          hasCompetingAlert: false,
          onOpenBackupSettings: vi.fn(),
        }),
      ),
    );
    expect(document.querySelector('[data-testid="local-backup-reminder-bar"]')).not.toBeNull();

    // T3: otomatik yedek açık, bekleyen değişiklik var -> "cleared" uyarısı, bant yok
    const dirtyAfterClear = updateDriveSyncMeta({ dirtyAt: "2026-12-28T10:00:00.000Z" });
    expect(
      getDriveSyncAttentionKind({
        autoSyncEnabled: true,
        isAutoSyncing: false,
        syncMeta: dirtyAfterClear,
      }),
    ).toBe("cleared");
    expect(hasAnyBackup(dirtyAfterClear)).toBe(false);

    // T4: başarılı Drive yedeği -> var; dosya dışa aktarma -> var
    updateDriveSyncMeta({ lastKnownRemoteFileId: "drive-file-2", clearedLocalDataAt: null });
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(true);
    executeAtomicLocalClear({ persistCleared: () => ({ written: true }) });
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(false);
    writeLastFileExportAt("2026-12-28T11:00:00.000Z");
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(true);

    // T5: yalnız lastAutoSyncAt dolu -> temizleme -> işaret kalkar -> yok
    window.localStorage.clear();
    updateDriveSyncMeta({
      lastAutoSyncAt: "2026-12-28T09:00:00.000Z",
      lastKnownRemoteFileId: null,
    });
    executeAtomicLocalClear({ persistCleared: () => ({ written: true }) });
    releaseClearedFlagWithoutBaseline();
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(false);

    // T6: temizleme yok, dosya kimliği dolu -> var
    updateDriveSyncMeta({ lastKnownRemoteFileId: "drive-file-3", clearedLocalDataAt: null });
    expect(hasAnyBackup(readDriveSyncMeta())).toBe(true);
  });
});
