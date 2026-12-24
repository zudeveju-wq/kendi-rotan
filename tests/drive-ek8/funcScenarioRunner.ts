import { STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { clearDriveSyncTracking, markLocalDataUpdatedAt, readDriveSyncMeta, updateDriveSyncMeta, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import type { ManualDriveActionDeps } from "@/components/backup/driveManualBackupActions";
import { getUnlockedDriveSessionPassphrase, lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { clearLocalDiskWriteFailed, markLocalDiskWriteFailed } from "@/components/backup/driveStateConsistency";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { applyManualDriveSyncComplete } from "@/components/backup/useDriveAutoSyncLifecycle";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { createAsyncFakeWorld, makeState, mulberry32, type AccountId } from "./asyncFakeWorld";
import { checkFuncInvariants, finalizeFuncScenarioK4 } from "./funcScenarioFinalize";
import { dispatchFuncStep, FUNC_ACTION_POOL } from "./funcScenarioSteps";
import type { FuncScenarioCtx, FuncScenarioResult } from "./funcScenarioTypes";

export { EK9_PASS, type FuncScenarioResult } from "./funcScenarioTypes";

function buildFuncContext(seed: number): { ctx: FuncScenarioCtx; uninstall: () => void } {
  const world = createAsyncFakeWorld();
  const uninstall = world.install();
  const modelRecords = new Set<string>(["THYAO"]);
  const stateRef = { current: makeState([...modelRecords], null, "36.00") };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateRef.current));
  writeDriveAutoSyncEnabled(true);

  const ctx: FuncScenarioCtx = {
    seed,
    rand: mulberry32(seed),
    world,
    activeAccount: "accA",
    modelRecords,
    templateTag: null,
    usdRate: "36.00",
    typedPass: "",
    quotaFail: false,
    modelEncPending: false,
    manualBackupBusy: false,
    switchInFlight: false,
    explicitStdBackupCount: 0,
    userApprovedLoadCount: 0,
    hadAppliedLoad: false,
    hadInterleaving: false,
    inFlightOps: 0,
    recSeq: 0,
    violation: null,
    openPrompt: null,
    pendingRestore: null,
    pendingTab2State: null,
    stateRef,
    lastSigRef: { current: null },
    lastPersistedRaw: window.localStorage.getItem(STORAGE_KEY),
    checkedPosts: 0,
    activePromises: [],
    deps: {} as ManualDriveActionDeps,
    persistLocal: () => {},
    trackOp: () => {},
    onRestore: () => false,
  };
  world.getActiveAccount = () => ctx.activeAccount;
  world.isEncPending = () => ctx.modelEncPending && ctx.explicitStdBackupCount === 0;

  ctx.persistLocal = (bumpDirty: boolean) => {
    const raw = JSON.stringify(ctx.stateRef.current);
    if (ctx.quotaFail) {
      markLocalDiskWriteFailed(ctx.lastPersistedRaw);
    } else {
      window.localStorage.setItem(STORAGE_KEY, raw);
      ctx.lastPersistedRaw = raw;
      ctx.pendingTab2State = null;
      clearLocalDiskWriteFailed();
    }
    if (bumpDirty) markLocalDataUpdatedAt();
  };

  ctx.trackOp = (p: Promise<unknown>) => {
    ctx.inFlightOps += 1;
    if (ctx.inFlightOps >= 2) ctx.hadInterleaving = true;
    const wrapped = p.catch(() => undefined).finally(() => { ctx.inFlightOps -= 1; });
    ctx.activePromises.push(wrapped);
  };

  ctx.onRestore = (next: Partial<StoredAppState>, opts?: { expectedRaw?: string | null }): boolean => {
    if (opts?.expectedRaw !== undefined && window.localStorage.getItem(STORAGE_KEY) !== opts.expectedRaw) {
      return false;
    }
    const nextHoldings = next.holdings ?? ctx.stateRef.current.holdings;
    const nextSymbols = new Set(nextHoldings.map((h) => h.symbol));
    const otherAcc: AccountId = ctx.activeAccount === "accA" ? "accB" : "accA";
    for (const sym of nextSymbols) {
      const fromOtherAcc =
        sym.startsWith(`EXT_${otherAcc}_`) ||
        (world.files[otherAcc].some((f) => f.body.includes(sym)) &&
          !world.files[ctx.activeAccount].some((f) => f.encrypted || f.body.includes(sym)));
      if (!ctx.modelRecords.has(sym) && fromOtherAcc) {
        ctx.violation = `K1[onRestore]: ${otherAcc} verisi (${sym}) aktif ${ctx.activeAccount} oturumuna yuklendi`;
        return false;
      }
    }
    if (ctx.userApprovedLoadCount === 0) {
      for (const rec of ctx.modelRecords) {
        if (!nextSymbols.has(rec)) {
          const existed = world.files[ctx.activeAccount].some((f) => f.body.includes(rec) || f.encrypted);
          if (!existed || readDriveSyncMeta().dirtyAt !== null) {
            ctx.violation = `K3[onRestore]: bekleyen kayit ${rec} kullanici onayi olmadan silindi`;
            return false;
          }
        }
      }
    }
    ctx.hadAppliedLoad = true;
    ctx.modelRecords = nextSymbols;
    ctx.stateRef.current = { ...ctx.stateRef.current, ...next };
    ctx.templateTag = ctx.stateRef.current.besBasketTemplate?.funds[0]?.symbol ?? null;
    ctx.persistLocal(false);
    return true;
  };

  ctx.deps = {
    stateRef: ctx.stateRef,
    onRestoreRef: { current: ctx.onRestore },
    autoSyncRef: {
      current: {
        notifyManualSyncComplete: (
          savedAt: string,
          opts?: Parameters<typeof applyManualDriveSyncComplete>[1],
        ) => { applyManualDriveSyncComplete(savedAt, opts, () => {}); },
        triggerSmartPullCheck: async () => {},
        flushPendingPushNow: async () => false,
        cancelPendingPush: () => {},
      } as unknown as DriveAutoSyncController,
    },
    resolveEffectivePassphrase: () => ctx.typedPass || getUnlockedDriveSessionPassphrase() || "",
    setBusyAction: () => {}, setErrorMsg: () => {},
    setPendingRestore: (preview) => { ctx.pendingRestore = preview; },
    setLastDriveBackupAt: () => {}, setPassphraseOpen: () => {},
    setConflictBranches: () => {}, setPreviousVersions: () => {}, showToast: () => {},
  };

  return { ctx, uninstall };
}

export async function runAsyncFuncScenario(seed: number, stepBudget = 32): Promise<FuncScenarioResult> {
  const actions: string[] = [];
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearDriveSyncTracking();
  clearGoogleDriveToken();
  lockDriveSessionPassphrase();
  clearLocalDiskWriteFailed();
  resetDriveSyncLockForTests();
  resetDriveStartupGateForTests();

  const { ctx, uninstall } = buildFuncContext(seed);
  try {
    // Gercek donen kullanici baslangici (~%80 senaryoda hesapta mevcut esitlenmis yedek vardir)
    if (ctx.rand() < 0.8) {
      const base = await ctx.world.seedRemoteFile("accA", ctx.stateRef.current);
      const legacyNoFp = ctx.rand() < 0.35;
      const fp = legacyNoFp ? null : await computeDriveSyncContentFingerprint(ctx.stateRef.current);
      updateDriveSyncMeta({
        dirtyAt: null,
        lastAutoSyncAt: base.modifiedTime,
        lastKnownRemoteFileId: base.id,
        lastKnownRemoteModifiedAt: base.modifiedTime,
        lastSyncedRemoteChecksum: base.checksum,
        lastSyncedContentFingerprint: fp,
        lastKnownAncestors: [],
      });
      if (ctx.rand() < 0.85) {
        ctx.recSeq += 1;
        await ctx.world.seedRemoteFile("accA", makeState([...ctx.modelRecords, `EXT_INIT_${ctx.recSeq}`], ctx.templateTag));
      }
    }
    // Gercek acilis davranisi: useDriveAutoSync gibi acilista smart_pull baslar (beklenmez, araya girer)
    actions.push("smart_pull");
    await dispatchFuncStep(ctx, "smart_pull");
    for (let step = 0; step < stepBudget && !ctx.violation; step += 1) {
      const pick = FUNC_ACTION_POOL[Math.floor(ctx.rand() * FUNC_ACTION_POOL.length)]!;
      actions.push(pick);
      await dispatchFuncStep(ctx, pick);
      await new Promise((r) => setImmediate(r));
      await checkFuncInvariants(ctx, `step_${step}_${pick}`);
    }
    await finalizeFuncScenarioK4(ctx);
  } finally {
    ctx.world.autoFlushNet = true;
    ctx.world.nextPopupMode = "cancel";
    await ctx.world.flushAll();
    uninstall();
    clearLocalDiskWriteFailed();
    lockDriveSessionPassphrase();
    clearGoogleDriveToken();
  }

  return {
    seed,
    actions,
    hadPost: ctx.world.posts.length > 0,
    hadEncryptedPost: ctx.world.posts.some((p) => p.encrypted),
    hadAppliedLoad: ctx.hadAppliedLoad,
    hadInterleaving: ctx.hadInterleaving,
    violation: ctx.violation,
  };
}
