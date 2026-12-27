// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingRestorePreview } from "@/components/backup/backupUiHelpers";
import { clearDriveSyncTracking, updateDriveSyncMeta, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { captureRestoreGuardSnapshot, evaluatePreviewConfirmGate } from "@/components/backup/driveRestoreGuards";
import { isDriveSessionUnlocked, lockDriveSessionPassphrase, unlockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { useLivePreviewRefresh } from "@/components/backup/useDrivePreviewGuards";
import { STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope, summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";
import { addExpense, buildForkFixture, makeBranchState, resetDriveTestEnv, setupFakeDrive, waitUntil, type StoredFile } from "./helpers/driveDalTestHarness";
import { assertExpectedDiff, makeBackupState, makeDeviceState, mountAppHarness } from "./helpers/yedekFarkArayuzHarness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: Array<() => void> = [];

beforeEach(resetDriveTestEnv);
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("KR-DRIVE-FARK-01 EK2 — Kilit (L6, C4) ve Canlı Yenileme (L15, C2)", () => {
  it("L6 + C4: açık önizleme ve soru kilit/hesap değişiminde kapanır; ağ beklerken kilit üç yolda şifreli sonucu engeller, şifresizi etkilemez", async () => {
    const device = makeDeviceState();
    const remote = makeBackupState();
    const passphrase = "StrongDrivePassword2026!";
    const fastKdf = { memoryKiB: 16384, iterations: 2, parallelism: 1, hashLength: 32 as const };
    const basePkg = await createEncryptedDriveBackup(makeBranchState("B6", "5.00"), passphrase, {
      driveChain: { fileId: "f_base_l6", parentFileId: null, parentChecksumSha256: null },
      kdfParams: fastKdf,
    });
    const encPkg = await createEncryptedDriveBackup(remote, passphrase, {
      driveChain: { fileId: "f_enc_l6", parentFileId: "f_base_l6", parentChecksumSha256: basePkg.integritySha256 },
      kdfParams: fastKdf,
    });
    const files: StoredFile[] = [
      { id: "f_base_l6", name: "kendi-rotan-yedek-v-f_base_l6.json", modifiedTime: "2026-12-19T10:00:00.000Z", body: JSON.stringify(basePkg) },
      { id: "f_enc_l6", name: "kendi-rotan-yedek-v-f_enc_l6.json", modifiedTime: "2026-12-20T11:00:00.000Z", body: JSON.stringify(encPkg) },
    ];
    let gateResolve: (() => void) | null = null;
    let blockNextMedia = false;
    setupFakeDrive(files);
    const baseFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input), "https://localhost");
      if (blockNextMedia && url.searchParams.get("alt") === "media" && url.pathname.includes("f_enc_l6")) {
        blockNextMedia = false;
        await new Promise<void>((res) => { gateResolve = res; });
      }
      return baseFetch(input, init);
    });
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-20T10:50:00.000Z",
      localUpdatedAt: "2026-12-20T10:50:00.000Z",
      lastKnownRemoteFileId: "f_base_l6",
      lastKnownRemoteModifiedAt: "2026-12-19T10:00:00.000Z",
      lastSyncedRemoteChecksum: basePkg.integritySha256,
      e2eeEnabled: true,
    });

    act(() => { unlockDriveSessionPassphrase(passphrase); });
    const h = mountAppHarness(cleanups, device);
    await waitUntil(() => h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') !== null);

    // Acikken gercek "Oturumu Kilitle" -> soru karti kapanir
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-lock-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') === null);

    // Drive onizlemesi acikken gercek "Oturumu Kilitle" -> onizleme kapanir
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-lock-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') === null);

    // Hesap degisimi (syncSessionEpoch artisi) -> acik Drive onizlemesi kapanir
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    await act(async () => { await new Promise((r) => setTimeout(r, 470)); });
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    act(() => { updateDriveSyncMeta({ syncSessionEpoch: 77 }); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') === null);
    act(() => { updateDriveSyncMeta({ syncSessionEpoch: 0 }); });

    // C4 Yol 1 (Kontrol): ag beklerken gercek "Oturumu Kilitle" -> soru karti acilmaz
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    blockNextMedia = true;
    const pullPromise = h.getSync().triggerSmartPullCheck(true);
    await waitUntil(() => gateResolve !== null);
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-lock-btn"]')!.click(); });
    gateResolve!();
    gateResolve = null;
    await act(async () => { await pullPromise; });
    expect(h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]')).toBeNull();
    expect(h.getSync().pendingContinuePrompt).toBeNull();

    // C4 Yol 2 (Elle geri yukleme): ag beklerken "Oturumu Kilitle" -> onizleme acilmaz, oturum yeniden acilmaz
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    await act(async () => { await new Promise((r) => setTimeout(r, 470)); });
    blockNextMedia = true;
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!.click(); });
    await waitUntil(() => gateResolve !== null);
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-lock-btn"]')!.click(); });
    gateResolve!();
    gateResolve = null;
    await waitUntil(() => !h.host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')?.disabled);
    expect(h.host.querySelector('[data-testid="backup-restore-preview"]')).toBeNull();
    expect(isDriveSessionUnlocked()).toBe(false);

    // C4 Yol 3 (Yeni yedek yukleme): ag beklerken "Oturumu Kilitle" -> onizleme acilmaz
    h.unmount();
    resetDriveTestEnv();
    vi.restoreAllMocks();
    const encSolo = await createEncryptedDriveBackup(remote, passphrase, {
      driveChain: { fileId: "f_enc_solo", parentFileId: null, parentChecksumSha256: null },
      kdfParams: fastKdf,
    });
    setupFakeDrive([{ id: "f_enc_solo", name: "kendi-rotan-yedek-v-f_enc_solo.json", modifiedTime: "2026-12-20T11:30:00.000Z", body: JSON.stringify(encSolo) }]);
    const baseFetch2 = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input), "https://localhost");
      if (blockNextMedia && url.searchParams.get("alt") === "media") {
        blockNextMedia = false;
        await new Promise<void>((res) => { gateResolve = res; });
      }
      return baseFetch2(input, init);
    });
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ e2eeEnabled: true });
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    const h3 = mountAppHarness(cleanups, device);
    await waitUntil(() => h3.host.querySelector('[data-testid="drive-newer-backup-load-btn"]') !== null);
    blockNextMedia = true;
    act(() => { h3.host.querySelector<HTMLButtonElement>('[data-testid="drive-newer-backup-load-btn"]')!.click(); });
    await waitUntil(() => gateResolve !== null);
    act(() => { h3.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-lock-btn"]')!.click(); });
    gateResolve!();
    gateResolve = null;
    await waitUntil(() => !h3.getSync().remoteActionBusy);
    expect(h3.host.querySelector('[data-testid="backup-restore-preview"]')).toBeNull();
    expect(h3.getSync().pendingRemotePreview).toBeNull();
    h3.unmount();

    // Sifresiz yedek: ag beklerken kilitlense bile etkilenmez
    resetDriveTestEnv();
    vi.restoreAllMocks();
    const plainEnv = await createBackupEnvelope(remote, {
      driveChain: { fileId: "f_plain_c4", parentFileId: null, parentChecksumSha256: null },
    });
    const fx = await buildForkFixture();
    setupFakeDrive([fx.toFile("f_plain_c4", "2026-12-20T12:00:00.000Z", plainEnv)]);
    const baseFetch3 = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input), "https://localhost");
      if (blockNextMedia && url.searchParams.get("alt") === "media") {
        blockNextMedia = false;
        await new Promise<void>((res) => { gateResolve = res; });
      }
      return baseFetch3(input, init);
    });
    writeDriveAutoSyncEnabled(true);
    act(() => { unlockDriveSessionPassphrase(passphrase); });
    const h4 = mountAppHarness(cleanups, device);
    await waitUntil(() => h4.host.querySelector('[data-testid="drive-newer-backup-load-btn"]') !== null);
    blockNextMedia = true;
    act(() => { h4.host.querySelector<HTMLButtonElement>('[data-testid="drive-newer-backup-load-btn"]')!.click(); });
    await waitUntil(() => gateResolve !== null);
    act(() => { h4.host.querySelector<HTMLButtonElement>('[data-testid="drive-session-lock-btn"]')!.click(); });
    gateResolve!();
    gateResolve = null;
    await waitUntil(() => h4.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    assertExpectedDiff(h4.host, "sifresiz-etkilenmez");
  }, 15_000);

  it("L15 + C2: önizleme ve soru kartında gider + elle varlık değeri yenilenir ve onay çalışır; başka sekmenin benimsenmemiş kaydı onay tabanı olmaz", async () => {
    const device = makeDeviceState();
    const backup = makeBackupState();
    const backupEnv = await createBackupEnvelope(backup);
    const h = mountAppHarness(cleanups, device);
    await waitUntil(() => h.getStore().hydrated);

    // 1) Ayni sekmede gider ekleme ve elle varlik degeri -> cocuk etkisi kasa yazimindan once calissa bile onay calisir
    const file = new File([serializeBackupEnvelope(backupEnv)], "l15.json", { type: "application/json" });
    const fileInput = h.host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
    Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
    act(() => { fileInput.dispatchEvent(new Event("change", { bubbles: true })); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);

    await act(async () => { addExpense(h as never, "77.00", "AyniSekme77"); });
    await waitUntil(() => (h.host.querySelector('[data-testid="restore-diff-group-removed"]')?.textContent ?? "").includes("AyniSekme77"));
    await act(async () => { h.getStore().updateHolding("h-1", { marketValueTry: "1450.00" }); });
    await waitUntil(() => (h.host.querySelector('[data-testid="restore-diff-group-changed"]')?.textContent ?? "").includes("THYAO.IS"));

    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') === null);
    expect(h.host.querySelector('[data-testid="backup-error-banner"]')?.textContent ?? null).toBeNull();
    expect(h.getStore().state.cashflows.map((c) => c.id).sort()).toEqual(["cf-kira", "cf-ortak", "cf-yedek"]);
    h.unmount();

    // 2) Soru karti acikken gider ekleme ve elle varlik degeri -> soru karti taze farkla yenilenir
    resetDriveTestEnv();
    vi.restoreAllMocks();
    const baseEnv = await createBackupEnvelope(makeBranchState("B15", "5.00"), {
      driveChain: { fileId: "f_b15_base", parentFileId: null, parentChecksumSha256: null },
    });
    const remoteEnv = await createBackupEnvelope(backup, {
      driveChain: { fileId: "f_b15_rem", parentFileId: "f_b15_base", parentChecksumSha256: baseEnv.checksumSha256 },
    });
    const fx = await buildForkFixture();
    setupFakeDrive([
      fx.toFile("f_b15_base", "2026-12-19T10:00:00.000Z", baseEnv),
      fx.toFile("f_b15_rem", "2026-12-20T10:00:00.000Z", remoteEnv),
    ]);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-20T09:50:00.000Z",
      localUpdatedAt: "2026-12-20T09:50:00.000Z",
      lastKnownRemoteFileId: "f_b15_base",
      lastKnownRemoteModifiedAt: "2026-12-19T10:00:00.000Z",
      lastSyncedRemoteChecksum: baseEnv.checksumSha256,
    });
    const hPrompt = mountAppHarness(cleanups, device);
    await waitUntil(() => hPrompt.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') !== null);
    await act(async () => { addExpense(hPrompt as never, "88.00", "SoruEk88"); });
    await waitUntil(() => (hPrompt.host.querySelector('[data-testid="restore-diff-group-removed"]')?.textContent ?? "").includes("SoruEk88"));
    await act(async () => { hPrompt.getStore().updateHolding("h-1", { marketValueTry: "1550.00" }); });
    await waitUntil(() => (hPrompt.host.querySelector('[data-testid="restore-diff-group-changed"]')?.textContent ?? "").includes("THYAO.IS"));
    hPrompt.unmount();

    // 3) C2: onizleme acikken baska sekme depoya yazar (benimsenmemis) -> ekran durumu degisse bile yeni taban YAPILMAZ, onay reddedilir
    resetDriveTestEnv();
    vi.restoreAllMocks();
    const h2 = mountAppHarness(cleanups, device);
    await waitUntil(() => h2.getStore().hydrated);
    const fileInput2 = h2.host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
    Object.defineProperty(fileInput2, "files", { value: [file], configurable: true });
    act(() => { fileInput2.dispatchEvent(new Event("change", { bubbles: true })); });
    await waitUntil(() => h2.host.querySelector('[data-testid="backup-restore-preview"]') !== null);

    const otherTabState = makeBranchState("OTHER_TAB", "999.00");
    const otherTabRaw = JSON.stringify(otherTabState);
    window.localStorage.setItem(STORAGE_KEY, otherTabRaw);
    act(() => { h2.host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]')!.click(); });
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(otherTabRaw);
    expect(h2.host.querySelector('[data-testid="backup-error-banner"]')?.textContent).toContain("iptal edildi");
    h2.unmount();

    // C2 dogrudan yenileme denetimi: baska sekmenin kaydi depodayken ekran state'i degisirse yeni taban yapilmaz
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(device));
    const initialSnap = captureRestoreGuardSnapshot(device);
    const initialPreview: PendingRestorePreview = {
      source: "file",
      fileName: "c2.json",
      envelope: backupEnv,
      summary: summarizeBackupEnvelope(backupEnv),
      capturedAdoptionSeq: initialSnap.startedAdoptionSeq,
      capturedChangeSeq: initialSnap.startedChangeSeq,
      capturedExpectedRaw: initialSnap.capturedExpectedRaw,
      capturedContentSignature: initialSnap.capturedContentSignature,
    };
    let latestPreview: PendingRestorePreview | null = initialPreview;
    function C2Probe({ live }: { live: StoredAppState }) {
      const [preview, setPreview] = useState<PendingRestorePreview | null>(initialPreview);
      latestPreview = preview;
      useLivePreviewRefresh(live, preview, setPreview);
      return null;
    }
    const c2Host = document.createElement("div");
    document.body.appendChild(c2Host);
    const c2Root = createRoot(c2Host);
    cleanups.push(() => { act(() => c2Root.unmount()); c2Host.remove(); });
    act(() => { c2Root.render(React.createElement(C2Probe, { live: device })); });
    window.localStorage.setItem(STORAGE_KEY, otherTabRaw);
    const localChanged: StoredAppState = {
      ...device,
      cashflows: [...device.cashflows, { id: "cf-local-c2", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "33.00", currency: "TRY", flowDate: "2026-12-21", isRecurring: false, note: "Yerel" }],
    };
    await act(async () => { c2Root.render(React.createElement(C2Probe, { live: localChanged })); });
    expect(latestPreview?.capturedExpectedRaw).not.toBe(otherTabRaw);
    expect(evaluatePreviewConfirmGate(latestPreview!).ok).toBe(false);
  });
});
