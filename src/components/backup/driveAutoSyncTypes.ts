import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import type { PendingRestorePreview } from "./backupUiHelpers";
import type { DriveSyncMeta } from "./driveAutoSyncState";
import type {
  AutoLoadedUndoRecord,
  DriveContinuePrompt,
  DriveRestoreOptions,
} from "./driveContinueAutoLoad";
import type { ManualSyncCompleteOptions } from "./useDriveAutoSyncLifecycle";

export interface NewerRemoteDriveBackup {
  modifiedTime: string;
  isDeviceDemoOrEmpty: boolean;
  hasPendingLocalChanges?: boolean;
  previousVersions?: DriveVersionSummary[];
}

export interface UseDriveAutoSyncOptions {
  state: StoredAppState;
  hydrated: boolean;
  userMutationSeq?: number;
  autoInstallmentMutationSeq?: number;
  storageProtectionLocked?: boolean;
  hasOpenUi?: boolean;
  onRestoreState: (
    nextState: Partial<StoredAppState>,
    options?: DriveRestoreOptions,
  ) => boolean | void;
  debounceMs?: number;
  pullThrottleMs?: number;
  active?: boolean;
}

export interface DriveAutoSyncController {
  autoSyncEnabled: boolean;
  syncMeta: DriveSyncMeta;
  isAutoSyncing: boolean;
  newerRemoteBackup: NewerRemoteDriveBackup | null;
  pendingContinuePrompt?: DriveContinuePrompt | null;
  autoLoadedUndo?: AutoLoadedUndoRecord | null;
  conflictBranches?: DriveVersionSummary[];
  previousVersions?: DriveVersionSummary[];
  pendingRemotePreview: PendingRestorePreview | null;
  remoteActionBusy: boolean;
  remoteActionError: string | null;
  toggleAutoSync: (enabled: boolean) => void;
  refreshDriveSession: () => Promise<void>;
  dismissNewerRemoteBackup: () => void;
  loadNewerRemoteBackup: () => Promise<void>;
  confirmRemotePreview: () => void;
  cancelRemotePreview: () => void;
  acceptConflictRemote?: () => Promise<void>;
  acceptConflictDevice?: () => Promise<void>;
  dismissContinuePrompt?: () => void;
  undoAutoLoadedBackup?: () => void;
  dismissAutoLoadedUndo?: () => void;
  notifyManualSyncComplete: (
    savedAt: string,
    options?: ManualSyncCompleteOptions,
  ) => void;
  selectDeviceConflictBranches?: (headsSnapshot: DriveVersionSummary[]) => boolean;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
  flushPendingPushNow: (accessTokenOverride?: string) => Promise<boolean>;
  cancelPendingPush?: () => void;
}
