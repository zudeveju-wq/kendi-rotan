import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import {
  markLocalDataUpdatedAt,
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { completeDriveSwitch, performDriveDisconnect, performDriveSwitchAccount, resolveDriveAccessToken } from "@/components/backup/driveBackupFlowHelpers";
import { applyAutoLoadOutcome } from "@/components/backup/driveContinueAutoLoad";
import { executeConflictLoadRemote, executeConflictUseDevice } from "@/components/backup/driveContinueExecution";
import { executeDriveSmartPullCheck } from "@/components/backup/driveContinuePull";
import { confirmPendingRestoreAction, runManualDriveBackupWithToken, runManualDriveRestoreWithToken } from "@/components/backup/driveManualBackupActions";
import { executeDrivePassphraseUnlock } from "@/components/backup/drivePassphraseUnlock";
import { getUnlockedDriveSessionPassphrase, lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { markDriveStartupCheckPending, markDriveStartupGateReady } from "@/components/backup/driveStartupGateSignal";
import { clearPendingDriveIntent, consumePendingDriveIntentRecord } from "@/components/backup/backupUiHelpers";
import { captureDriveAuthSessionStamp, isDriveAuthSessionStampMatch } from "@/lib/backup/driveAuthSessionStamp";
import { clearGoogleDriveToken, handleRedirectAuthCallback } from "@/lib/backup/googleDriveAuth";
import { makeState, type AccountId } from "./asyncFakeWorld";
import { EK9_PASS, type FuncScenarioCtx } from "./funcScenarioTypes";

const BES_CODES = ["AHA", "AGH", "BGL", "KZL", "ZPF"];

export const FUNC_ACTION_POOL: readonly FuncAction[] = [
  ...Array<FuncAction>(20).fill("release_net"),
  ...Array<FuncAction>(6).fill("release_popup"),
  "add_record", "add_record", "change_bes",
  "toggle_pass", "toggle_pass", "toggle_pass",
  "manual_backup", "manual_backup", "manual_backup",
  "auto_push", "auto_push",
  ...Array<FuncAction>(5).fill("smart_pull"),
  ...Array<FuncAction>(5).fill("conflict_act"),
  ...Array<FuncAction>(4).fill("manual_restore"),
  ...Array<FuncAction>(6).fill("confirm_restore"),
  "switch_account", "flush_redirect", "unlock_pass", "unlock_pass",
  "disconnect", "toggle_autosync", "reload_mem",
  "toggle_online", "toggle_quota", "refresh_price",
  "other_device", "other_device", "other_device",
  "tab2_write", "tab2_template", "tab2_adopt", "tab2_switch",
];

export type FuncAction =
  | "release_net" | "release_popup" | "add_record" | "change_bes" | "toggle_pass"
  | "manual_backup" | "auto_push" | "smart_pull" | "conflict_act" | "manual_restore"
  | "confirm_restore" | "switch_account" | "flush_redirect" | "unlock_pass"
  | "disconnect" | "toggle_autosync" | "reload_mem" | "toggle_online" | "toggle_quota"
  | "refresh_price" | "other_device" | "tab2_write" | "tab2_template" | "tab2_adopt" | "tab2_switch";

function runLocalToggleStep(ctx: FuncScenarioCtx, pick: FuncAction): boolean {
  if (pick === "toggle_pass") { ctx.typedPass = ctx.typedPass ? "" : EK9_PASS; return true; }
  if (pick === "reload_mem") { clearGoogleDriveToken(); lockDriveSessionPassphrase(); ctx.typedPass = ""; return true; }
  if (pick === "toggle_online") { ctx.world.online = !ctx.world.online; return true; }
  if (pick === "toggle_quota") { ctx.quotaFail = !ctx.quotaFail; if (!ctx.quotaFail) ctx.persistLocal(false); return true; }
  if (pick === "refresh_price") {
    ctx.usdRate = ctx.usdRate === "36.00" ? "39.50" : "36.00";
    ctx.stateRef.current = makeState([...ctx.modelRecords], ctx.templateTag, ctx.usdRate);
    if (!ctx.quotaFail) ctx.persistLocal(false);
    return true;
  }
  if (pick === "toggle_autosync") {
    const next = !readDriveAutoSyncEnabled();
    writeDriveAutoSyncEnabled(next);
    if (!next) { ctx.openPrompt = null; markDriveStartupGateReady(false); }
    return true;
  }
  return false;
}

function runNetOrLocalStep(ctx: FuncScenarioCtx, pick: FuncAction): boolean {
  if (pick === "release_net") {
    const count = Math.min(ctx.world.pendingNet.length, 1 + Math.floor(ctx.rand() * 4));
    for (let i = 0; i < count; i += 1) {
      const idx = Math.floor(ctx.rand() * ctx.world.pendingNet.length);
      const [op] = ctx.world.pendingNet.splice(idx, 1);
      op?.release(ctx.rand() < 0.06);
    }
    return true;
  }
  if (pick === "release_popup") {
    if (ctx.world.pendingPopup.length > 0) {
      const op = ctx.world.pendingPopup.shift()!;
      const r = ctx.rand();
      op.finish(r < 0.7 ? "ok" : r < 0.88 ? "cancel" : "blocked");
    }
    return true;
  }
  if (pick === "add_record") {
    ctx.recSeq += 1;
    ctx.modelRecords.add(`R${ctx.seed}_${ctx.recSeq}`);
    ctx.stateRef.current = makeState([...ctx.modelRecords], ctx.templateTag, ctx.usdRate);
    ctx.persistLocal(true);
    return true;
  }
  if (pick === "change_bes") {
    ctx.recSeq += 1;
    ctx.templateTag = BES_CODES[ctx.recSeq % BES_CODES.length]!;
    ctx.stateRef.current = makeState([...ctx.modelRecords], ctx.templateTag, ctx.usdRate);
    ctx.persistLocal(true);
    return true;
  }
  return runLocalToggleStep(ctx, pick);
}

function runSyncAction(ctx: FuncScenarioCtx, pick: FuncAction): boolean {
  if (pick === "manual_backup") {
    if (ctx.manualBackupBusy || ctx.switchInFlight) return true;
    ctx.manualBackupBusy = true;
    const stamp = captureDriveAuthSessionStamp();
    const enc = (ctx.typedPass || getUnlockedDriveSessionPassphrase() || "").length > 0;
    const curMeta = readDriveSyncMeta();
    const encSeq = enc ? (curMeta.encryptionRequestSeq ?? 0) + 1 : (curMeta.encryptionRequestSeq ?? 0);
    if (enc) { ctx.modelEncPending = true; updateDriveSyncMeta({ pendingEncryptionRequest: true, e2eeSyncPaused: true, encryptionRequestSeq: encSeq }); }
    const isStd = !enc && !curMeta.e2eeEnabled;
    if (isStd) ctx.explicitStdBackupCount += 1;
    ctx.world.nextPopupAccount = ctx.activeAccount; ctx.world.nextPopupMode = "defer";
    ctx.trackOp((async () => {
      try {
        const tok = await resolveDriveAccessToken(false, stamp);
        if (tok) { clearPendingDriveIntent(); await runManualDriveBackupWithToken(tok, ctx.deps, { encryptionRequested: enc, startedEpoch: stamp.epoch, startedEncryptionRequestSeq: encSeq }); }
      } finally { ctx.manualBackupBusy = false; if (isStd) ctx.explicitStdBackupCount -= 1; }
    })());
    return true;
  }
  if (pick === "auto_push") {
    ctx.trackOp(runDriveAutoPush(ctx.stateRef.current, undefined, { passphrase: getUnlockedDriveSessionPassphrase() ?? undefined }));
    return true;
  }
  if (pick === "smart_pull") {
    ctx.trackOp((async () => {
      markDriveStartupCheckPending();
      const out = await executeDriveSmartPullCheck(ctx.stateRef.current, false);
      if (out.status === "auto_load") {
        applyAutoLoadOutcome({ outcome: out, stateRef: ctx.stateRef, onRestoreRef: { current: ctx.onRestore }, lastSignatureRef: ctx.lastSigRef, storageProtectionLocked: false, hasOpenUi: false });
      } else if (out.status === "ask_conflict") {
        ctx.openPrompt = {
          remoteFileId: out.remoteFileId, remoteModifiedTime: out.remoteModifiedTime,
          remoteChecksum: out.remoteChecksum, remoteExportedAt: out.remoteExportedAt,
          remoteMode: out.remoteMode, remoteHasEncryptedHistory: out.remoteHasEncryptedHistory,
          remoteAncestors: out.remoteAncestors, localUpdatedAt: out.localUpdatedAt,
          capturedEpoch: out.startedEpoch, capturedChangeSeq: out.startedChangeSeq,
          capturedAdoptionSeq: out.startedAdoptionSeq, capturedExpectedRaw: out.expectedRaw,
          capturedContentFingerprint: out.localContentFingerprint,
        };
      }
      if (out.status !== "ask_conflict" && out.status !== "skipped") markDriveStartupGateReady(out.status === "auto_load");
    })());
    return true;
  }
  if (pick === "conflict_act") {
    if (!ctx.openPrompt) return true;
    const p = ctx.openPrompt;
    ctx.openPrompt = null;
    if (ctx.rand() < 0.35) {
      ctx.trackOp(executeConflictUseDevice({ prompt: p, stateRef: ctx.stateRef }));
    } else {
      ctx.userApprovedLoadCount += 1;
      ctx.trackOp(
        executeConflictLoadRemote({ prompt: p, stateRef: ctx.stateRef, onRestoreRef: { current: ctx.onRestore }, lastSignatureRef: ctx.lastSigRef })
          .finally(() => { ctx.userApprovedLoadCount -= 1; }),
      );
    }
    return true;
  }
  if (pick === "manual_restore") {
    if (ctx.switchInFlight) return true;
    const stamp = captureDriveAuthSessionStamp();
    ctx.world.nextPopupAccount = ctx.activeAccount;
    ctx.world.nextPopupMode = "defer";
    ctx.trackOp((async () => {
      const tok = await resolveDriveAccessToken(false, stamp);
      if (tok) {
        clearPendingDriveIntent();
        await runManualDriveRestoreWithToken(tok, ctx.deps, { startedEpoch: stamp.epoch });
      }
    })());
    return true;
  }
  if (pick === "confirm_restore") {
    const preview = ctx.pendingRestore;
    if (!preview) return true;
    ctx.userApprovedLoadCount += 1;
    try {
      confirmPendingRestoreAction(preview, {
        ...ctx.deps,
        updateLocalMeta: (iso) => updateDriveSyncMeta({ dirtyAt: null, localUpdatedAt: iso, clearedLocalDataAt: null }),
      });
    } finally {
      ctx.userApprovedLoadCount -= 1;
    }
    return true;
  }
  return false;
}

function runTab2Step(ctx: FuncScenarioCtx, pick: FuncAction): void {
  if (pick === "tab2_write" && !ctx.quotaFail) {
    ctx.recSeq += 1;
    ctx.pendingTab2State = makeState([...ctx.modelRecords, `T2_${ctx.recSeq}`], ctx.templateTag, ctx.usdRate);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ctx.pendingTab2State));
    markLocalDataUpdatedAt();
    return;
  }
  if (pick === "tab2_template" && !ctx.quotaFail) {
    ctx.recSeq += 1;
    const nextTpl = BES_CODES.find((c) => c !== ctx.templateTag) ?? "AHA";
    ctx.pendingTab2State = makeState([...ctx.modelRecords], nextTpl, ctx.usdRate);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ctx.pendingTab2State));
    markLocalDataUpdatedAt();
    return;
  }
  if (pick === "tab2_adopt" && ctx.pendingTab2State) {
    for (const h of ctx.pendingTab2State.holdings) ctx.modelRecords.add(h.symbol);
    ctx.templateTag = ctx.pendingTab2State.besBasketTemplate?.funds[0]?.symbol ?? ctx.templateTag;
    ctx.stateRef.current = ctx.pendingTab2State;
    ctx.lastPersistedRaw = window.localStorage.getItem(STORAGE_KEY);
    ctx.pendingTab2State = null;
    return;
  }
  if (pick === "tab2_switch") {
    const nextAcc: AccountId = ctx.activeAccount === "accA" ? "accB" : "accA";
    resetDriveAccountSessionMeta();
    updateDriveSyncMeta({ accountSwitchInProgress: false });
    ctx.world.cookieAccount = nextAcc;
    ctx.activeAccount = nextAcc;
    ctx.modelEncPending = false;
  }
}

function runAuthOrTabStep(ctx: FuncScenarioCtx, pick: FuncAction): void {
  if (pick === "switch_account") {
    if (ctx.switchInFlight) return;
    ctx.switchInFlight = true;
    const nextAcc: AccountId = ctx.activeAccount === "accA" ? "accB" : "accA";
    ctx.world.nextPopupAccount = nextAcc;
    ctx.world.nextPopupMode = "defer";
    ctx.trackOp((async () => {
      try {
        const res = await performDriveSwitchAccount(false);
        if (res.status === "authorized") {
          ctx.activeAccount = nextAcc;
          ctx.modelEncPending = false;
          completeDriveSwitch(async () => {}, () => {});
        }
      } finally { ctx.switchInFlight = false; }
    })());
    return;
  }
  if (pick === "flush_redirect" && ctx.world.pendingRedirect.length > 0) {
    const redir = ctx.world.pendingRedirect.shift()!;
    ctx.pendingRestore = null;
    while (ctx.world.pendingPopup.length > 0) ctx.world.pendingPopup.shift()?.finish("cancel");
    const pending = consumePendingDriveIntentRecord();
    if (!pending?.sessionStamp || !isDriveAuthSessionStampMatch(pending.sessionStamp)) return;
    ctx.activeAccount = redir.account;
    ctx.world.cookieAccount = redir.account;
    ctx.modelEncPending = false;
    ctx.trackOp((async () => {
      const tok = await handleRedirectAuthCallback(redir.search, Date.now(), { expectedStamp: pending.sessionStamp });
      if (tok && isDriveAuthSessionStampMatch(pending.sessionStamp!)) {
        updateDriveSyncMeta({ accountSwitchInProgress: false, sessionNeedsRefresh: false });
      }
    })());
    return;
  }
  if (pick === "unlock_pass") {
    if (ctx.switchInFlight) return;
    ctx.world.nextPopupAccount = ctx.activeAccount;
    ctx.world.nextPopupMode = "defer";
    ctx.trackOp(executeDrivePassphraseUnlock({ passphrase: ctx.typedPass || EK9_PASS, isCancelled: () => false }));
    return;
  }
  if (pick === "disconnect") {
    ctx.modelEncPending = false;
    ctx.trackOp(performDriveDisconnect());
    return;
  }
  runTab2Step(ctx, pick);
}

export async function dispatchFuncStep(ctx: FuncScenarioCtx, pick: FuncAction): Promise<void> {
  if (runNetOrLocalStep(ctx, pick)) return;
  if (runSyncAction(ctx, pick)) return;
  if (pick === "other_device") {
    ctx.recSeq += 1;
    await ctx.world.seedRemoteFile(
      ctx.activeAccount,
      makeState([...ctx.modelRecords, `EXT_${ctx.activeAccount}_${ctx.recSeq}`], ctx.templateTag),
      { fork: ctx.rand() < 0.12, passphrase: EK9_PASS },
    );
    return;
  }
  runAuthOrTabStep(ctx, pick);
}
