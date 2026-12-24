import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { readDriveSyncMeta, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { resolveDriveAccessToken } from "@/components/backup/driveBackupFlowHelpers";
import { applyAutoLoadOutcome, type DriveContinuePrompt } from "@/components/backup/driveContinueAutoLoad";
import { executeConflictUseDevice } from "@/components/backup/driveContinueExecution";
import { executeDriveSmartPullCheck } from "@/components/backup/driveContinuePull";
import { executeDrivePassphraseUnlock } from "@/components/backup/drivePassphraseUnlock";
import { unlockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { runManualDriveBackupWithToken } from "@/components/backup/driveManualBackupActions";
import { getDriveStartupGateSnapshot, markDriveStartupCheckPending, markDriveStartupGateReady } from "@/components/backup/driveStartupGateSignal";
import { isDriveSyncLockHeld } from "@/components/backup/driveSyncLock";
import { captureDriveAuthSessionStamp } from "@/lib/backup/driveAuthSessionStamp";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { extractSymbolsFromBody, makeState } from "./asyncFakeWorld";
import { EK9_PASS, type FuncScenarioCtx } from "./funcScenarioTypes";

export async function checkFuncInvariants(ctx: FuncScenarioCtx, label: string): Promise<void> {
  if (ctx.violation) return;
  if (
    JSON.stringify(window.localStorage).includes(EK9_PASS) ||
    JSON.stringify(window.sessionStorage).includes(EK9_PASS)
  ) {
    ctx.violation = `K2[${label}]: parola depolamaya sizdi`;
    return;
  }
  while (ctx.checkedPosts < ctx.world.posts.length) {
    const p = ctx.world.posts[ctx.checkedPosts]!;
    ctx.checkedPosts += 1;
    if (p.body.includes(EK9_PASS)) {
      ctx.violation = `K2[${label}]: parola govdeye sizdi`;
      return;
    }
    if (p.account !== p.sentAtAccount) {
      ctx.violation = `K1[${label}]: ${p.account} tokeni aktif ${p.sentAtAccount} oturumunda POST atti`;
      return;
    }
    if (!p.encrypted && p.sentEncPending) {
      ctx.violation = `K2[${label}]: sifreleme beklenirken duz metin POST gitti`;
      return;
    }
    if (p.encrypted) {
      const syms = await extractSymbolsFromBody(p.body, true, EK9_PASS);
      if (!syms) {
        ctx.violation = `K2[${label}]: sifreli POST parolayla acilamadi`;
        return;
      }
      ctx.modelEncPending = false;
    } else if (ctx.explicitStdBackupCount > 0) {
      ctx.modelEncPending = false;
    }
  }
}

async function reconcileK4PullAndBackup(
  ctx: FuncScenarioCtx,
  useEnc: boolean,
  k4Deps: FuncScenarioCtx["deps"],
  onStatus: (pull: string, conflict: string) => void,
): Promise<"conflict_branches" | "ok"> {
  const k4Stamp = captureDriveAuthSessionStamp();
  const tok = await resolveDriveAccessToken(false, k4Stamp);
  writeDriveAutoSyncEnabled(true);
  if (useEnc) {
    await executeDrivePassphraseUnlock({ passphrase: EK9_PASS, isCancelled: () => false });
    unlockDriveSessionPassphrase(EK9_PASS);
  }
  markDriveStartupCheckPending();
  let pull = await executeDriveSmartPullCheck(ctx.stateRef.current, false);
  if (pull.status === "passphrase_required") {
    await executeDrivePassphraseUnlock({ passphrase: EK9_PASS, isCancelled: () => false });
    pull = await executeDriveSmartPullCheck(ctx.stateRef.current, false);
  }
  let conflictStatus = "none";
  if (pull.status === "conflict_branches") {
    markDriveStartupGateReady(false);
    return "conflict_branches";
  }
  if (pull.status === "ask_conflict") {
    const prompt: DriveContinuePrompt = {
      remoteFileId: pull.remoteFileId, remoteModifiedTime: pull.remoteModifiedTime,
      remoteChecksum: pull.remoteChecksum, remoteExportedAt: pull.remoteExportedAt,
      remoteMode: pull.remoteMode, remoteHasEncryptedHistory: pull.remoteHasEncryptedHistory,
      remoteAncestors: pull.remoteAncestors, localUpdatedAt: pull.localUpdatedAt,
      capturedEpoch: pull.startedEpoch, capturedChangeSeq: pull.startedChangeSeq,
      capturedAdoptionSeq: pull.startedAdoptionSeq, capturedExpectedRaw: pull.expectedRaw,
      capturedContentFingerprint: pull.localContentFingerprint,
    };
    const cr = await executeConflictUseDevice({ prompt, stateRef: ctx.stateRef });
    conflictStatus = `${cr.status}:${cr.message}`;
  } else if (pull.status === "auto_load") {
    applyAutoLoadOutcome({
      outcome: pull, stateRef: ctx.stateRef, onRestoreRef: { current: ctx.onRestore },
      lastSignatureRef: ctx.lastSigRef, storageProtectionLocked: false, hasOpenUi: false,
    });
  } else if (pull.status === "remote_newer") {
    const remoteHead = ctx.world.files[ctx.activeAccount].at(-1);
    if (remoteHead) {
      const latestMeta = readDriveSyncMeta();
      const prompt: DriveContinuePrompt = {
        remoteFileId: remoteHead.id, remoteModifiedTime: remoteHead.modifiedTime,
        remoteChecksum: remoteHead.checksum, remoteExportedAt: remoteHead.modifiedTime,
        remoteMode: remoteHead.encrypted ? "encrypted_v1" : "standard_plain",
        remoteHasEncryptedHistory: remoteHead.encrypted, remoteAncestors: [],
        localUpdatedAt: latestMeta.localUpdatedAt,
        capturedEpoch: latestMeta.syncSessionEpoch ?? 0,
        capturedChangeSeq: latestMeta.pendingChangeSeq ?? 0,
        capturedAdoptionSeq: getExternalAdoptionSeq(), capturedExpectedRaw: window.localStorage.getItem(STORAGE_KEY),
        capturedContentFingerprint: null,
      };
      const cr = await executeConflictUseDevice({ prompt, stateRef: ctx.stateRef });
      conflictStatus = `${cr.status}:${cr.message}`;
    }
  }
  onStatus(pull.status, conflictStatus);
  if (tok) {
    await runManualDriveBackupWithToken(tok, k4Deps, {
      encryptionRequested: useEnc,
      startedEpoch: captureDriveAuthSessionStamp().epoch,
      startedEncryptionRequestSeq: readDriveSyncMeta().encryptionRequestSeq ?? 0,
    });
  }
  return "ok";
}

async function verifyK4DriveHead(
  ctx: FuncScenarioCtx,
  diag: string,
): Promise<void> {
  const head = ctx.world.files[ctx.activeAccount].at(-1);
  if (!head) {
    ctx.violation = `K4: aktif ${ctx.activeAccount} Drive basi bos kaldi (${diag})`;
    return;
  }
  const headSyms = await extractSymbolsFromBody(head.body, head.encrypted, EK9_PASS);
  if (!headSyms) {
    ctx.violation = `K4: aktif ${ctx.activeAccount} Drive basi cozulemedi`;
    return;
  }
  const headSymSet = new Set(headSyms);
  for (const sym of ctx.modelRecords) {
    if (!headSymSet.has(sym)) {
      ctx.violation = `K4: model kaydi ${sym} aktif ${ctx.activeAccount} Drive basinda yok (${diag})`;
      return;
    }
  }
}

export async function finalizeFuncScenarioK4(ctx: FuncScenarioCtx): Promise<void> {
  ctx.world.online = true;
  ctx.world.autoFlushNet = true;
  ctx.world.nextPopupMode = "cancel";
  await ctx.world.flushAll();
  const settleDeadline = performance.now() + 5_000;
  while ((isDriveSyncLockHeld() || ctx.inFlightOps > ctx.world.pendingRedirect.length) && performance.now() < settleDeadline) {
    await new Promise((r) => setTimeout(r, 1));
    await ctx.world.flushAll();
  }
  await checkFuncInvariants(ctx, "post_flush");
  if (ctx.violation) return;

  if (ctx.pendingTab2State) {
    for (const h of ctx.pendingTab2State.holdings) ctx.modelRecords.add(h.symbol);
    ctx.pendingTab2State = null;
  }
  ctx.quotaFail = false;
  ctx.stateRef.current = makeState([...ctx.modelRecords], ctx.templateTag, ctx.usdRate);
  ctx.persistLocal(false);

  ctx.world.autoFlushNet = true;
  ctx.world.nextPopupAccount = ctx.activeAccount;
  ctx.world.nextPopupMode = "ok";
  ctx.world.cookieAccount = ctx.activeAccount;
  clearGoogleDriveToken();

  if (ctx.openPrompt) {
    const p = ctx.openPrompt;
    ctx.openPrompt = null;
    await executeConflictUseDevice({ prompt: p, stateRef: ctx.stateRef });
  }

  const meta = readDriveSyncMeta();
  const useEnc = meta.e2eeEnabled === true || meta.pendingEncryptionRequest === true;
  ctx.typedPass = useEnc ? EK9_PASS : "";
  let k4Err: string | null = null;
  let k4PullStatus = "none";
  let k4ConflictStatus = "none";
  const k4Deps = {
    ...ctx.deps,
    setErrorMsg: (m: string | null) => { if (m) k4Err = m; },
    showToast: (m: string) => { if (!k4Err) k4Err = `toast:${m}`; },
  };
  if (!useEnc) ctx.explicitStdBackupCount += 1;
  let branchOutcome: "conflict_branches" | "ok" = "ok";
  try {
    branchOutcome = await reconcileK4PullAndBackup(ctx, useEnc, k4Deps, (p, c) => {
      k4PullStatus = p;
      k4ConflictStatus = c;
    });
  } finally {
    if (!useEnc) ctx.explicitStdBackupCount -= 1;
  }
  if (branchOutcome === "conflict_branches") {
    if (readDriveSyncMeta().accountSwitchInProgress) ctx.violation = "K4: accountSwitchInProgress acik kaldi";
    return;
  }
  await checkFuncInvariants(ctx, "k4_backup");
  if (ctx.violation) return;
  if (readDriveSyncMeta().accountSwitchInProgress) {
    ctx.violation = "K4: accountSwitchInProgress acik kaldi";
    return;
  }
  markDriveStartupCheckPending();
  const finalPull = await executeDriveSmartPullCheck(ctx.stateRef.current, false);
  if (finalPull.status !== "ask_conflict" && finalPull.status !== "skipped") {
    markDriveStartupGateReady(finalPull.status === "auto_load");
  }
  const diag = `pull=${k4PullStatus}, conflict=${k4ConflictStatus}, k4Err=${k4Err ?? "none"}`;
  if (getDriveStartupGateSnapshot().phase === "waiting") {
    ctx.violation = `K4: baslangic kapisi waiting'de takili kaldi (finalPull=${finalPull.status}, ${diag})`;
    return;
  }
  await verifyK4DriveHead(ctx, diag);
}
