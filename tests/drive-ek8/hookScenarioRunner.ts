import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { clearDriveSyncTracking, readDriveSyncMeta, resetDriveAccountSessionMeta, updateDriveSyncMeta, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { getDriveStartupGateSnapshot, resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { clearLocalDiskWriteFailed } from "@/components/backup/driveStateConsistency";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import {
  createAsyncFakeWorld,
  extractSymbolsFromBody,
  makeState,
  mulberry32,
  type AccountId,
} from "./asyncFakeWorld";
import { EK9_PASS, type FuncScenarioResult } from "./funcScenarioRunner";
import { installStorageQuotaGuard, type StorageQuotaController } from "./storageQuotaTestHelper";

const BES_CODES = ["AHA", "AGH", "BGL", "KZL", "ZPF"];

const HOOK_POOL = [
  "release_net", "release_net", "release_net", "release_popup",
  "add_cashflow", "save_bes", "toggle_pass", "backup", "restore",
  "confirm_restore", "preview_version", "unlock", "switch", "redirect_return",
  "conflict_device", "conflict_remote", "disconnect", "toggle_autosync",
  "reload", "toggle_online", "toggle_quota", "other_device", "tab2_switch",
] as const;

type HookPick = (typeof HOOK_POOL)[number];

interface HookRunnerState {
  seed: number;
  rand: () => number;
  world: ReturnType<typeof createAsyncFakeWorld>;
  activeAccount: AccountId;
  quotaActive: boolean;
  quotaGuard: StorageQuotaController;
  modelEncPending: boolean;
  hadAppliedLoad: boolean;
  recSeq: number;
  remount: (search?: string) => void;
  storeRef: { current: ReturnType<typeof usePortfolioStore> | null };
  backupRef: { current: ReturnType<typeof useDriveAndFileBackup> | null };
}

function runHookBackupAction(hs: HookRunnerState, pick: HookPick): boolean {
  const b = hs.backupRef.current;
  if (!b) return false;
  if (pick === "toggle_pass") { act(() => { b.setDrivePassphrase(b.drivePassphrase ? "" : EK9_PASS); }); return true; }
  if (pick === "backup") {
    if (b.drivePassphrase.trim().length > 0) hs.modelEncPending = true;
    hs.world.nextPopupAccount = hs.activeAccount; hs.world.nextPopupMode = "defer";
    act(() => { b.handleDriveBackup(); }); return true;
  }
  if (pick === "restore") {
    hs.world.nextPopupAccount = hs.activeAccount; hs.world.nextPopupMode = "defer";
    act(() => { b.handleDriveRestore(); }); return true;
  }
  if (pick === "confirm_restore") {
    if (b.pendingRestore) { hs.hadAppliedLoad = true; act(() => { b.handleConfirmRestore(); }); }
    return true;
  }
  if (pick === "preview_version") {
    const list = hs.world.files[hs.activeAccount];
    if (list.length > 0) {
      hs.world.nextPopupAccount = hs.activeAccount; hs.world.nextPopupMode = "defer";
      act(() => { b.handlePreviewDriveVersion(list[0]!.id, { isHistoricalRollback: true }); });
    }
    return true;
  }
  if (pick === "unlock") {
    hs.world.nextPopupAccount = hs.activeAccount; hs.world.nextPopupMode = "defer";
    act(() => { b.handleUnlockDrivePassphrase(); }); return true;
  }
  if (pick === "switch") {
    hs.world.nextPopupAccount = hs.activeAccount === "accA" ? "accB" : "accA";
    hs.world.nextPopupMode = "defer"; act(() => { b.handleDriveSwitchAccount(); }); return true;
  }
  if (pick === "conflict_device") {
    if (b.autoSync.pendingContinuePrompt) act(() => { void b.autoSync.acceptConflictDevice?.(); });
    return true;
  }
  if (pick === "conflict_remote") {
    if (b.autoSync.pendingContinuePrompt) { hs.hadAppliedLoad = true; act(() => { void b.autoSync.acceptConflictRemote?.(); }); }
    return true;
  }
  if (pick === "disconnect") { act(() => { b.handleDriveDisconnect(); }); return true; }
  if (pick === "toggle_autosync") { act(() => { b.autoSync.toggleAutoSync(!b.autoSync.autoSyncEnabled); }); return true; }
  return false;
}

function releaseHookIo(hs: HookRunnerState, pick: HookPick): boolean {
  if (pick === "release_net") {
    if (hs.world.pendingNet.length > 0) {
      const idx = Math.floor(hs.rand() * hs.world.pendingNet.length);
      hs.world.pendingNet.splice(idx, 1)[0]?.release(hs.rand() < 0.08);
    }
    return true;
  }
  if (pick === "release_popup") {
    if (hs.world.pendingPopup.length > 0) {
      const op = hs.world.pendingPopup.shift()!;
      const r = hs.rand();
      const mode = r < 0.55 ? "ok" : r < 0.8 ? "cancel" : "blocked";
      if (mode === "ok") hs.activeAccount = op.account;
      op.finish(mode);
    }
    return true;
  }
  return false;
}

async function dispatchHookPick(hs: HookRunnerState, pick: HookPick): Promise<void> {
  if (runHookBackupAction(hs, pick) || releaseHookIo(hs, pick)) return;
  const s = hs.storeRef.current;
  if (pick === "add_cashflow" && s) {
    hs.recSeq += 1;
    act(() => { s.addCashflow({ flowDate: "2026-12-23", flowType: "INCOME", amount: `${100 + hs.recSeq},00`, currency: "TRY", category: "Maas", note: `H${hs.seed}_${hs.recSeq}` }); });
  } else if (pick === "save_bes" && s) {
    hs.recSeq += 1;
    act(() => { s.saveBesBasketTemplate({ funds: [{ symbol: BES_CODES[hs.recSeq % BES_CODES.length]!, weightPercent: "100" }], includeStateContribution: true, stateSymbol: "AGH" }); });
  } else if (pick === "redirect_return" && hs.world.pendingRedirect.length > 0) {
    const redir = hs.world.pendingRedirect.shift()!;
    hs.activeAccount = redir.account; hs.remount(redir.search);
  } else if (pick === "reload") { hs.remount(""); }
  else if (pick === "toggle_online") { hs.world.online = !hs.world.online; }
  else if (pick === "toggle_quota") { hs.quotaActive = !hs.quotaActive; hs.quotaGuard.setActive(hs.quotaActive); }
  else if (pick === "other_device") {
    hs.recSeq += 1;
    await hs.world.seedRemoteFile(hs.activeAccount, makeState(["THYAO", `EXT_${hs.recSeq}`]), { fork: hs.rand() < 0.12, passphrase: EK9_PASS });
  } else if (pick === "tab2_switch") {
    const nextAcc: AccountId = hs.activeAccount === "accA" ? "accB" : "accA";
    resetDriveAccountSessionMeta(); updateDriveSyncMeta({ accountSwitchInProgress: false });
    hs.world.cookieAccount = nextAcc; hs.activeAccount = nextAcc; hs.modelEncPending = false;
  }
}

export async function runAsyncHookScenario(seed: number, stepBudget = 24): Promise<FuncScenarioResult> {
  const rand = mulberry32(seed);
  const actions: string[] = [];

  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/ayarlar");
  clearDriveSyncTracking();
  clearGoogleDriveToken();
  lockDriveSessionPassphrase();
  clearLocalDiskWriteFailed();
  resetDriveSyncLockForTests();
  resetDriveStartupGateForTests();

  const initialState = makeState(["THYAO"]);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initialState));
  writeDriveAutoSyncEnabled(true);

  const world = createAsyncFakeWorld();
  const uninstall = world.install();

  const quotaGuard = installStorageQuotaGuard({ targetKey: STORAGE_KEY, initiallyActive: false });
  const storeRef: { current: ReturnType<typeof usePortfolioStore> | null } = { current: null };
  const backupRef: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };

  function Harness() {
    const store = usePortfolioStore();
    const autoSync = useDriveAutoSync({
      state: store.state, hydrated: store.hydrated,
      userMutationSeq: store.userMutationSeq, autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
      storageProtectionLocked: store.storageProtectionLocked, onRestoreState: store.restoreState,
      debounceMs: 15, pullThrottleMs: 10, active: true,
    });
    const backup = useDriveAndFileBackup(store.state, store.restoreState, autoSync, store.storageProtectionLocked);
    storeRef.current = store;
    backupRef.current = backup;
    return null;
  }

  let host = document.createElement("div");
  document.body.appendChild(host);
  let root: Root = createRoot(host);
  const mount = () => { act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); }); };
  const remount = (search = "") => {
    while (world.pendingPopup.length > 0) world.pendingPopup.shift()?.finish("cancel");
    act(() => { root.unmount(); });
    host.remove();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();
    window.history.replaceState({}, "", search ? `/ayarlar${search}` : "/ayarlar");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    mount();
  };

  const hs: HookRunnerState = {
    seed, rand, world, activeAccount: "accA", quotaActive: false, quotaGuard, modelEncPending: false,
    hadAppliedLoad: false, recSeq: 0, remount, storeRef, backupRef,
  };

  let hadInterleaving = false;
  let violation: string | null = null;
  let checkedPosts = 0;

  mount();
  world.getActiveAccount = () => hs.activeAccount;
  await new Promise((r) => setImmediate(r));

  const checkInvariants = async (ctx: string) => {
    if (violation) return;
    if (world.pendingNet.length + world.pendingPopup.length >= 2) hadInterleaving = true;
    if (JSON.stringify(window.localStorage).includes(EK9_PASS) || JSON.stringify(window.sessionStorage).includes(EK9_PASS)) {
      violation = `K2[${ctx}]: parola depolamaya sizdi`;
      return;
    }
    while (checkedPosts < world.posts.length) {
      const p = world.posts[checkedPosts]!;
      checkedPosts += 1;
      if (p.body.includes(EK9_PASS)) { violation = `K2[${ctx}]: parola govdeye sizdi`; return; }
      if (p.account !== p.sentAtAccount) {
        violation = `K1[${ctx}]: ${p.account} tokeni aktif ${p.sentAtAccount} oturumunda POST atti`;
        return;
      }
      if (p.encrypted) {
        const syms = await extractSymbolsFromBody(p.body, true, EK9_PASS);
        if (!syms) { violation = `K2[${ctx}]: sifreli POST parolayla acilamadi`; return; }
        hs.modelEncPending = false;
      } else if (hs.modelEncPending && !backupRef.current?.isBusy) {
        violation = `K2[${ctx}]: sifreleme beklenirken otomatik duz metin POST gitti`;
        return;
      }
    }
  };

  try {
    for (let step = 0; step < stepBudget && !violation; step += 1) {
      const pick = HOOK_POOL[Math.floor(rand() * HOOK_POOL.length)]!;
      actions.push(pick);
      await dispatchHookPick(hs, pick);
      await new Promise((r) => setImmediate(r));
      await checkInvariants(`hstep_${step}_${pick}`);
    }

    world.online = true;
    hs.quotaActive = false;
    quotaGuard.setActive(false);
    world.autoFlushNet = true;
    world.nextPopupMode = "cancel";
    await world.flushAll();
    await act(async () => { await new Promise((r) => setTimeout(r, 15)); });
    await world.flushAll();
    if (backupRef.current?.autoSync.autoSyncEnabled) {
      await act(async () => { await backupRef.current?.autoSync.triggerSmartPullCheck(true); });
    }
    await checkInvariants("hook_k4");
    if (!violation && getDriveStartupGateSnapshot().phase === "waiting" && !backupRef.current?.autoSync.pendingContinuePrompt) {
      violation = "K4[hook]: baslangic kapisi waiting'de takili kaldi";
    }
  } finally {
    world.autoFlushNet = true;
    world.nextPopupMode = "cancel";
    await world.flushAll();
    act(() => { root.unmount(); });
    host.remove();
    quotaGuard.restore();
    uninstall();
    clearLocalDiskWriteFailed();
    lockDriveSessionPassphrase();
    clearGoogleDriveToken();
  }

  return {
    seed,
    actions,
    hadPost: world.posts.length > 0,
    hadEncryptedPost: world.posts.some((p) => p.encrypted),
    hadAppliedLoad: hs.hadAppliedLoad || readDriveSyncMeta().lastAutoSyncAt !== null,
    hadInterleaving,
    violation,
  };
}
