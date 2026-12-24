import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { PendingRestorePreview } from "@/components/backup/backupUiHelpers";
import type { DriveContinuePrompt } from "@/components/backup/driveContinueAutoLoad";
import type { ManualDriveActionDeps } from "@/components/backup/driveManualBackupActions";
import type { AccountId, AsyncFakeWorld } from "./asyncFakeWorld";

export const EK9_PASS = "Ek9GercekParola42!";

export interface FuncScenarioResult {
  seed: number;
  actions: string[];
  hadPost: boolean;
  hadEncryptedPost: boolean;
  hadAppliedLoad: boolean;
  hadInterleaving: boolean;
  violation: string | null;
}

export interface FuncScenarioCtx {
  seed: number;
  rand: () => number;
  world: AsyncFakeWorld;
  activeAccount: AccountId;
  modelRecords: Set<string>;
  templateTag: string | null;
  usdRate: string;
  typedPass: string;
  quotaFail: boolean;
  modelEncPending: boolean;
  manualBackupBusy: boolean;
  switchInFlight: boolean;
  explicitStdBackupCount: number;
  userApprovedLoadCount: number;
  hadAppliedLoad: boolean;
  hadInterleaving: boolean;
  inFlightOps: number;
  recSeq: number;
  violation: string | null;
  openPrompt: DriveContinuePrompt | null;
  pendingRestore: PendingRestorePreview | null;
  pendingTab2State: StoredAppState | null;
  stateRef: { current: StoredAppState };
  lastSigRef: { current: string | null };
  lastPersistedRaw: string | null;
  checkedPosts: number;
  activePromises: Promise<unknown>[];
  deps: ManualDriveActionDeps;
  persistLocal: (bumpDirty: boolean) => void;
  trackOp: (p: Promise<unknown>) => void;
  onRestore: (next: Partial<StoredAppState>, opts?: { expectedRaw?: string | null }) => boolean;
}
