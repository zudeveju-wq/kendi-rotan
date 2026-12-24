// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import {
  clearDriveSyncTracking, DRIVE_SYNC_META_STORAGE_KEY, markLocalDataUpdatedAt,
  readDriveSyncMeta, resetDriveAccountSessionMeta, updateDriveSyncMeta, writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { runLoadNewerRemoteBackup } from "@/components/backup/driveAutoSyncRemoteActions";
import { decideDriveContinue } from "@/components/backup/driveContinueDecision";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { executeDriveSmartPullCheck } from "@/components/backup/driveContinuePull";
import { runManualDriveRestoreWithToken } from "@/components/backup/driveManualBackupActions";
import {
  isDriveSessionUnlocked, lockDriveSessionPassphrase, unlockDriveSessionPassphrase,
} from "@/components/backup/driveSessionMemory";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const FAST_KDF = { memoryKiB: 16384, iterations: 2, parallelism: 1, hashLength: 32 } as const;
type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeState(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "99999999-9999-4999-8999-999999999999",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
  };
}

async function makePlainFile(
  fileId: string, state: StoredAppState, modifiedTime: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const env = await createBackupEnvelope(state, {
    now: new Date(modifiedTime),
    driveChain: { fileId, parentFileId: parent?.id ?? null, parentChecksumSha256: parent?.checksum ?? null },
  });
  return {
    file: { id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`, modifiedTime, body: serializeBackupEnvelope(env) },
    checksum: env.checksumSha256,
  };
}

async function makeEncryptedFile(
  fileId: string, state: StoredAppState, modifiedTime: string, passphrase: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const pkg = await createEncryptedDriveBackup(state, passphrase, {
    now: new Date(modifiedTime), kdfParams: FAST_KDF,
    driveChain: { fileId, parentFileId: parent?.id ?? null, parentChecksumSha256: parent?.checksum ?? null },
  });
  return {
    file: { id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`, modifiedTime, body: JSON.stringify(pkg) },
    checksum: pkg.integritySha256,
  };
}

function installDriveFetch(getFiles: () => FakeFile[], onMedia?: (fileId: string) => void) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/auth/drive/refresh") {
      return new Response(JSON.stringify({ accessToken: "tok-ek3", expiresIn: 3600 }), { status: 200 });
    }
    if (url.includes("spaces=appDataFolder")) {
      return new Response(JSON.stringify({
        files: getFiles().map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      }), { status: 200 });
    }
    if (url.includes("alt=media")) {
      const m = getFiles().find((f) => url.includes(encodeURIComponent(f.id)));
      if (m) onMedia?.(m.id);
      return new Response(m?.body ?? "", { status: m ? 200 : 404 });
    }
    return new Response("{}", { status: 200 });
  });
}

describe("KR-DRIVE-DEVAM-01-EK3 · Astra 2. tur düzeltme testleri (Madde 1–5)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    lockDriveSessionPassphrase();
    document.body.innerHTML = "";
  });

  it("Madde 1 (F01): içerik eşitliği onarımında parmak izi beklerken kayıt eklenirse dirtyAt silinmez; hesap değişirse taban null kalır", async () => {
    const stateSame = makeState("THYAO", "3000");
    const stateEdited = makeState("GARAN", "9000");
    const v1 = await makePlainFile("file_ek3_1a", stateSame, "2026-12-22T10:00:00.000Z");
    installDriveFetch(() => [v1.file]);

    // 1a: parmak izi beklerken kullanıcı yeni kayıt ekler -> dirtyAt korunur, meta tabanı v1 olmaz
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateSame));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-22T10:05:00.000Z" });
    const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
    let mutated = false;
    vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementation(async (algo, data) => {
      const out = await origDigest(algo, data);
      const text = new TextDecoder().decode(data as ArrayBuffer);
      if (!mutated && text.includes('"isDemoData":false') && text.includes("THYAO")) {
        mutated = true;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateEdited));
        markLocalDataUpdatedAt();
      }
      return out;
    });
    const out1a = await executeDriveSmartPullCheck(stateSame, false);
    expect(mutated).toBe(true);
    expect(out1a.status).not.toBe("in_sync");
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBeNull();

    // 1b: aynı beklemede hesap değişir -> yeni hesabın tabanı null kalır
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateSame));
    let switched = false;
    vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementation(async (algo, data) => {
      const out = await origDigest(algo, data);
      const text = new TextDecoder().decode(data as ArrayBuffer);
      if (!switched && text.includes('"isDemoData":false') && text.includes("THYAO")) {
        switched = true;
        resetDriveAccountSessionMeta();
      }
      return out;
    });
    const out1b = await executeDriveSmartPullCheck(stateSame, false);
    expect(switched).toBe(true);
    expect(out1b.status).toBe("skipped");
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBeNull();
  });

  it("Madde 2: elle geri yükleme indirirken hesap değişirse oturum kilitli, e2eeEnabled false; kontrol sırasında hesap değişirse e2eeEnabled false", async () => {
    const pass = "Ek3GucluParola99!";
    const remoteState = makeState("ASELS", "5000");
    const enc = await makeEncryptedFile("file_ek3_2a", remoteState, "2026-12-22T12:00:00.000Z", pass);

    // 2a: elle geri yükleme indirirken hesap değişir -> oturum kilitli, e2eeEnabled false, veri aynı
    let switchedManual = false;
    installDriveFetch(() => [enc.file], () => {
      if (!switchedManual) {
        switchedManual = true;
        resetDriveAccountSessionMeta();
      }
    });
    const emptyState = createDefaultState();
    const onRestore = vi.fn(() => true);
    await runManualDriveRestoreWithToken("tok-ek3", {
      stateRef: { current: emptyState },
      onRestoreRef: { current: onRestore },
      autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as unknown as DriveAutoSyncController },
      resolveEffectivePassphrase: () => pass,
      setBusyAction: () => {}, setErrorMsg: () => {}, setPendingRestore: () => {},
      setLastDriveBackupAt: () => {}, setPassphraseOpen: () => {},
      setConflictBranches: () => {}, setPreviousVersions: () => {}, showToast: () => {},
    });
    expect(switchedManual).toBe(true);
    expect(isDriveSessionUnlocked()).toBe(false);
    expect(readDriveSyncMeta().e2eeEnabled).toBe(false);
    expect(onRestore).not.toHaveBeenCalled();

    // 2b: kontrol sürerken (parmak izi beklemesinde) hesap değişir ve uzak şifreli -> yeni hesapta e2eeEnabled false
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    lockDriveSessionPassphrase();
    let switchedPull = false;
    installDriveFetch(() => [enc.file]);
    const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
    vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementation(async (algo, data) => {
      const out = await origDigest(algo, data);
      const text = new TextDecoder().decode(data as ArrayBuffer);
      if (!switchedPull && text.includes('"isDemoData":false')) {
        switchedPull = true;
        resetDriveAccountSessionMeta();
      }
      return out;
    });
    const resPull = await executeDriveSmartPullCheck(emptyState, false);
    expect(switchedPull).toBe(true);
    expect(resPull.status).toBe("skipped");
    expect(readDriveSyncMeta().e2eeEnabled).toBe(false);
  });

  it("Madde 3 (F02): başka sekmede storage olayıyla epoch değişince RAM oturumu kilitlenir, yazılı parola silinir (kart açık ve kapalı)", async () => {
    const pass = "Ek3OturumParola99!";
    unlockDriveSessionPassphrase(pass);
    expect(isDriveSessionUnlocked()).toBe(true);

    // 3a: Kart kapalı (yalnız useDriveAutoSync) -> storage olayıyla epoch değişir -> RAM oturumu kilitlenir
    writeDriveAutoSyncEnabled(true);
    const ref: { current: DriveAutoSyncController | null } = { current: null };
    function AutoSyncOnly() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, onRestoreState: store.restoreState,
        debounceMs: 60000, pullThrottleMs: 60000,
      });
      ref.current = sync;
      return null;
    }
    const host1 = document.createElement("div");
    document.body.appendChild(host1);
    const root1: Root = createRoot(host1);
    act(() => { root1.render(createElement(ActionToastProvider, null, createElement(AutoSyncOnly))); });
    const meta1 = { ...readDriveSyncMeta(), syncSessionEpoch: (readDriveSyncMeta().syncSessionEpoch ?? 0) + 1 };
    window.localStorage.setItem(DRIVE_SYNC_META_STORAGE_KEY, JSON.stringify(meta1));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: DRIVE_SYNC_META_STORAGE_KEY, newValue: JSON.stringify(meta1),
      }));
    });
    expect(isDriveSessionUnlocked()).toBe(false);
    act(() => root1.unmount());

    // 3b: Kart açık + parola yazılı -> storage olayıyla epoch değişir -> RAM kilitli + input boş
    unlockDriveSessionPassphrase(pass);
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const root2: Root = createRoot(host2);
    function CardHost() {
      const store = usePortfolioStore();
      return createElement(DriveAndFileBackupCard, {
        state: store.state, onRestoreState: store.restoreState,
      });
    }
    act(() => { root2.render(createElement(ActionToastProvider, null, createElement(CardHost))); });
    const toggleBtn = host2.querySelector<HTMLButtonElement>('[data-testid="drive-e2ee-passphrase-toggle"]');
    act(() => { toggleBtn?.click(); });
    const input = host2.querySelector<HTMLInputElement>('[data-testid="drive-e2ee-passphrase-input"]')!;
    const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setNative.call(input, pass);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe(pass);
    const meta2 = { ...readDriveSyncMeta(), syncSessionEpoch: (readDriveSyncMeta().syncSessionEpoch ?? 0) + 1 };
    window.localStorage.setItem(DRIVE_SYNC_META_STORAGE_KEY, JSON.stringify(meta2));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: DRIVE_SYNC_META_STORAGE_KEY, newValue: JSON.stringify(meta2),
      }));
    });
    expect(isDriveSessionUnlocked()).toBe(false);
    expect(host2.querySelector<HTMLInputElement>('[data-testid="drive-e2ee-passphrase-input"]')?.value).toBe("");
    act(() => root2.unmount());
  });

  it("Madde 4 (F03): runLoadNewerRemoteBackup ataları indirilen gerçek baştan (v3 -> v2, v1) alır; eski v2 listesi stale_remote_list olur", async () => {
    const s1 = makeState("THYAO", "1000");
    const s2 = makeState("GARAN", "2000");
    const s3 = makeState("ASELS", "3000");
    const v1 = await makePlainFile("file_ek3_4v1", s1, "2026-12-22T10:00:00.000Z");
    const v2 = await makePlainFile("file_ek3_4v2", s2, "2026-12-22T11:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const v3 = await makePlainFile("file_ek3_4v3", s3, "2026-12-22T12:00:00.000Z", {
      id: v2.file.id, checksum: v2.checksum,
    });
    installDriveFetch(() => [v1.file, v2.file, v3.file]);

    // Bildirim eski v2 (previousVersions: [v1]) iken Drive'da v3 var
    const emptyState = createDefaultState();
    const onRestore = vi.fn(() => true);
    await runLoadNewerRemoteBackup({
      stateRef: { current: emptyState },
      onRestoreRef: { current: onRestore },
      lastSignatureRef: { current: null },
      newerRemoteBackup: {
        modifiedTime: v2.file.modifiedTime,
        isDeviceDemoOrEmpty: true,
        hasPendingLocalChanges: false,
        previousVersions: [{
          id: v1.file.id, modifiedTime: v1.file.modifiedTime,
          exportedAt: v1.file.modifiedTime, checksum: v1.checksum, mode: "standard_plain", parentFileId: null,
        }],
      },
      setNewerRemoteBackup: () => {}, setPendingRemotePreview: () => {},
      setRemoteActionBusy: () => {}, setRemoteActionError: () => {}, showToast: () => {},
    });
    const meta = readDriveSyncMeta();
    expect(meta.lastKnownRemoteFileId).toBe(v3.file.id);
    expect(meta.lastKnownAncestors?.map((a) => a.id)).toEqual([v2.file.id, v1.file.id]);
    // Sonraki eski v2 listesi stale_remote_list olur
    const fp3 = await computeDriveSyncContentFingerprint(s3);
    const decision = decideDriveContinue({
      autoSyncEnabled: true, online: true, sessionNeedsRefresh: false,
      storageProtectionLocked: false, versionWriteBlocked: false, accountSwitchInProgress: false,
      hasOpenUi: false, remoteKind: "standard_plain",
      remoteHead: { id: v2.file.id, checksum: v2.checksum, modifiedTime: v2.file.modifiedTime },
      remotePreviousVersions: [{ id: v1.file.id, checksum: v1.checksum }],
      hasUnlockedPassphrase: false,
      baseline: { fileId: v3.file.id, checksum: v3.checksum, modifiedTime: v3.file.modifiedTime },
      baselineAncestors: meta.lastKnownAncestors ?? [],
      dirtyAt: null, localContentFingerprint: fp3, lastSyncedContentFingerprint: fp3,
      remoteContentFingerprint: fp3, isDeviceEmpty: false, hasClearedFlag: false,
    });
    expect(decision).toEqual({ action: "skip", reason: "stale_remote_list" });
  });

  it("Madde 5 (eksik test): şifreli uzak yedek + doğru parola + bekleyen kayıt -> ancestor_dirty sorusu çıkar, veri değişmez", async () => {
    const pass = "Ek3SifreliBParola99!";
    const s1 = makeState("THYAO", "3000");
    const sLocal = makeState("GARAN", "4000");
    const sRemote = makeState("ASELS", "5000");
    const v1 = await makeEncryptedFile("file_ek3_5v1", s1, "2026-12-22T10:00:00.000Z", pass);
    const v2 = await makeEncryptedFile("file_ek3_5v2", sRemote, "2026-12-22T12:00:00.000Z", pass, {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(s1);
    installDriveFetch(() => [v1.file, v2.file]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      e2eeEnabled: true, e2eeSyncPaused: false,
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1,
      dirtyAt: "2026-12-22T11:00:00.000Z",
    });
    unlockDriveSessionPassphrase(pass);
    const outcome = await executeDriveSmartPullCheck(sLocal, false);
    expect(outcome.status).toBe("ask_conflict");
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("GARAN");
  });
});
