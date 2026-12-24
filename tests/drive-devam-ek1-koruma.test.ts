// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { runLoadNewerRemoteBackup } from "@/components/backup/driveAutoSyncRemoteActions";
import { applyAutoLoadOutcome } from "@/components/backup/driveContinueAutoLoad";
import { decideDriveContinue } from "@/components/backup/driveContinueDecision";
import { executeConflictUseDevice } from "@/components/backup/driveContinueExecution";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { runManualDriveRestoreWithToken } from "@/components/backup/driveManualBackupActions";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { bumpExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeState(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "66666666-6666-4666-8666-666666666666",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
  };
}

async function makeVersionedFile(
  fileId: string, state: StoredAppState, modifiedTime: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const driveChain = { fileId, parentFileId: parent?.id ?? null, parentChecksumSha256: parent?.checksum ?? null };
  const env = await createBackupEnvelope(state, { now: new Date(modifiedTime), driveChain });
  return {
    file: { id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`, modifiedTime, body: serializeBackupEnvelope(env) },
    checksum: env.checksumSha256,
  };
}

describe("KR-DRIVE-DEVAM-01-EK1 · Koruma testleri (Madde 1, 2, 3, 4)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("Madde 1 (F01): elle geri yükleme indirme/parmak izi beklerken eklenen kaydı veya benimsenen sekmeyi ezmez", async () => {
    const remoteState = makeState("ASELS", "5000");
    const v1 = await makeVersionedFile("file_ek1_m1", remoteState, "2026-12-22T12:00:00.000Z");
    const emptyState = createDefaultState();
    const stateRef = { current: emptyState };
    let onMediaHit: (() => void) | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-ek1", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: [{ id: v1.file.id, name: v1.file.name, modifiedTime: v1.file.modifiedTime }] }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        onMediaHit?.();
        return new Response(v1.file.body, { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    // 1a: runManualDriveRestoreWithToken indirme beklerken cihaz boş olmaktan çıkar (THYAO eklenir) -> hemen yazılmaz, önizleme açılır
    const onRestore1a = vi.fn(() => true);
    const setPending1a = vi.fn();
    onMediaHit = () => {
      stateRef.current = makeState("THYAO", "3000");
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateRef.current));
    };
    await runManualDriveRestoreWithToken("tok-ek1", {
      stateRef, onRestoreRef: { current: onRestore1a },
      autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as unknown as DriveAutoSyncController },
      resolveEffectivePassphrase: () => "", setBusyAction: vi.fn(), setErrorMsg: vi.fn(),
      setPendingRestore: setPending1a, setLastDriveBackupAt: vi.fn(), setPassphraseOpen: vi.fn(),
      setConflictBranches: vi.fn(), setPreviousVersions: vi.fn(), showToast: vi.fn(),
    });
    expect(onRestore1a).not.toHaveBeenCalled();
    expect(setPending1a).toHaveBeenCalledWith(expect.objectContaining({ source: "drive" }));

    // 1b: runLoadNewerRemoteBackup parmak izi await'i sırasında başka sekme benimsenir -> yazılmaz
    onMediaHit = null;
    stateRef.current = emptyState;
    window.localStorage.removeItem(STORAGE_KEY);
    const onRestore1b = vi.fn(() => true);
    const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
    let bumped = false;
    vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementation(async (algo, data) => {
      const out = await origDigest(algo, data);
      const txt = new TextDecoder().decode(data as ArrayBuffer);
      if (!bumped && txt.includes('"isDemoData":false') && txt.includes("ASELS")) {
        bumped = true;
        bumpExternalAdoptionSeq();
      }
      return out;
    });
    await runLoadNewerRemoteBackup({
      stateRef, onRestoreRef: { current: onRestore1b }, lastSignatureRef: { current: null },
      newerRemoteBackup: { modifiedTime: v1.file.modifiedTime, isDeviceDemoOrEmpty: true },
      setNewerRemoteBackup: vi.fn(), setPendingRemotePreview: vi.fn(),
      setRemoteActionBusy: vi.fn(), setRemoteActionError: vi.fn(), showToast: vi.fn(),
    });
    expect(onRestore1b).not.toHaveBeenCalled();
  });

  it("Madde 2 (F02): A sonrası dosyadan geri yükleme ve Tümünü temizle eski Geri al hakkını kaldırır", async () => {
    const state1 = makeState("THYAO", "3000");
    const state2 = makeState("ASELS", "5000");
    const fileState = makeState("BIMAS", "7000");
    const v1 = await makeVersionedFile("file_ek1_2a", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_ek1_2b", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-2", expiresIn: 3600 }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [v1.file, v2.file].map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      if (url.includes("alt=media")) {
        const m = [v1.file, v2.file].find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(m?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 5000, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await vi.waitFor(() => { expect(ref.current?.sync.autoLoadedUndo).not.toBeNull(); });

    // 2a: dosyadan geri yükleme -> Geri al kalkar, BIMAS durur
    act(() => { ref.current?.store.restoreState(fileState); });
    await vi.waitFor(() => { expect(ref.current?.sync.autoLoadedUndo).toBeNull(); });
    expect(ref.current?.store.state.holdings[0]?.symbol).toBe("BIMAS");
    act(() => root.unmount());
    host.remove();

    // 2b: A -> Tümünü temizle -> Geri al kalkar
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const root2: Root = createRoot(host2);
    act(() => { root2.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await vi.waitFor(() => { expect(ref.current?.sync.autoLoadedUndo).not.toBeNull(); });
    act(() => { ref.current?.store.clearAllData(); });
    await vi.waitFor(() => { expect(ref.current?.sync.autoLoadedUndo).toBeNull(); });
    act(() => root2.unmount());
    host2.remove();
  });

  it("Madde 3 (F03): eski liste içerik eşitliğinden önce elenir; karar beklerken taban değişirse yüklenmez", async () => {
    const decision = decideDriveContinue({
      autoSyncEnabled: true, online: true, sessionNeedsRefresh: false,
      storageProtectionLocked: false, versionWriteBlocked: false, accountSwitchInProgress: false,
      hasOpenUi: false, remoteKind: "standard_plain",
      remoteHead: { id: "v1", modifiedTime: "2026-12-22T10:00:00.000Z", checksum: "1".repeat(64) },
      remotePreviousVersions: [], hasUnlockedPassphrase: false,
      baseline: { fileId: "v3", modifiedTime: "2026-12-22T12:00:00.000Z", checksum: "3".repeat(64) },
      baselineAncestors: [
        { id: "v2", checksum: "2".repeat(64) },
        { id: "v1", checksum: "1".repeat(64) },
      ],
      dirtyAt: "2026-12-22T12:05:00.000Z",
      localContentFingerprint: "fp-same-as-v1",
      lastSyncedContentFingerprint: "fp-v3",
      remoteContentFingerprint: "fp-same-as-v1",
      isDeviceEmpty: false, hasClearedFlag: false,
    });
    expect(decision).toEqual({ action: "skip", reason: "stale_remote_list" });

    // Karar beklerken taban değişirse applyAutoLoadOutcome yüklemez
    const st1 = makeState("THYAO", "3000");
    const st2 = makeState("ASELS", "5000");
    const env2 = await createBackupEnvelope(st2);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(st1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: "file_new_base", lastKnownRemoteModifiedAt: "2026-12-22T11:30:00.000Z",
      lastSyncedRemoteChecksum: "9".repeat(64),
    });
    const onRestore = vi.fn(() => true);
    const applied = applyAutoLoadOutcome({
      outcome: {
        status: "auto_load", envelope: env2, remoteFileId: "file_v2",
        remoteModifiedTime: "2026-12-22T12:00:00.000Z", remoteChecksum: env2.checksumSha256,
        remoteContentFingerprint: "fp2", remoteAncestors: [], remoteMode: "standard_plain",
        hasEncryptedHistory: false, previousVersions: [], isNewDeviceEmpty: false,
        startedEpoch: 0, startedChangeSeq: 0, startedAdoptionSeq: 0,
        expectedRaw: window.localStorage.getItem(STORAGE_KEY),
        startedBaselineFileId: "file_old_base", startedBaselineChecksum: "1".repeat(64),
      } as Parameters<typeof applyAutoLoadOutcome>[0]["outcome"],
      stateRef: { current: st1 }, onRestoreRef: { current: onRestore },
      lastSignatureRef: { current: null }, storageProtectionLocked: false, hasOpenUi: false,
    });
    expect(applied.status).toBe("aborted_stale");
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("Madde 4 (F04): D hazırlıkta kayıt düzenlenirse 0 POST; uploadBackupToDrive doğrulamasında hesap değişirse 0 POST", async () => {
    const state1 = makeState("THYAO", "3000");
    const stateLocal = makeState("GARAN", "4000");
    const stateRemote = makeState("ASELS", "5000");
    const v1 = await makeVersionedFile("file_f4_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_f4_2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, dirtyAt: "2026-12-22T11:00:00.000Z",
    });

    // 4a: D hazırlıkta (generateIds) kullanıcı kayıt düzenler -> POST sayısı 0, stale_refresh
    let postCount = 0;
    const files = [v1.file, v2.file];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-f4", expiresIn: 3600 }), { status: 200 });
      if (url.includes("/generateIds")) {
        updateDriveSyncMeta({ pendingChangeSeq: (readDriveSyncMeta().pendingChangeSeq ?? 0) + 1 });
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeState("KCHOL", "8000")));
        return new Response(JSON.stringify({ ids: ["gen_f4_1"] }), { status: 200 });
      }
      if (url.includes("uploadType=multipart") && (init?.method ?? "GET").toUpperCase() === "POST") {
        postCount += 1;
        return new Response(JSON.stringify({ id: "gen_f4_1", modifiedTime: "2026-12-22T15:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      if (url.includes("alt=media")) {
        const m = files.find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(m?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const metaStart = readDriveSyncMeta();
    const res4a = await executeConflictUseDevice({
      prompt: {
        remoteFileId: v2.file.id, remoteModifiedTime: v2.file.modifiedTime,
        remoteChecksum: v2.checksum, remoteExportedAt: v2.file.modifiedTime,
        remoteMode: "standard_plain", remoteHasEncryptedHistory: false,
        remoteAncestors: [{ id: v1.file.id, checksum: v1.checksum }],
        localUpdatedAt: metaStart.localUpdatedAt,
        capturedEpoch: metaStart.syncSessionEpoch ?? 0,
        capturedChangeSeq: metaStart.pendingChangeSeq ?? 0,
        capturedAdoptionSeq: 0,
        capturedExpectedRaw: window.localStorage.getItem(STORAGE_KEY),
        capturedContentFingerprint: await computeDriveSyncContentFingerprint(stateLocal),
      },
      stateRef: { current: stateLocal },
    });
    expect(postCount).toBe(0);
    expect(res4a.status).toBe("stale_refresh");

    // 4b: runDriveAutoPush -> uploadBackupToDrive iç doğrulaması (son digest) beklerken hesap değişir -> 0 POST
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-22T11:00:00.000Z" });
    let autoPostCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/generateIds")) return new Response(JSON.stringify({ ids: ["gen_auto_4b"] }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      if (url.includes("uploadType=multipart") && (init?.method ?? "GET").toUpperCase() === "POST") {
        autoPostCount += 1;
        return new Response(JSON.stringify({ id: "gen_auto_4b", modifiedTime: "2026-12-22T15:00:00.000Z" }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
    let switchedInUpload = false;
    vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementation(async (algo, data) => {
      const out = await origDigest(algo, data);
      const txt = new TextDecoder().decode(data as ArrayBuffer);
      // uploadBackupToDrive icindeki verifyOptionalDriveChain (baseChecksumSha256) asamasinda hesap degisir
      if (!switchedInUpload && txt.includes('"fileId":"gen_auto_4b"')) {
        switchedInUpload = true;
        resetDriveAccountSessionMeta();
      }
      return out;
    });
    const pushRes = await runDriveAutoPush(stateLocal, "tok-4b");
    expect(autoPostCount).toBe(0);
    expect(pushRes.pushed).toBe(false);
  });
});
