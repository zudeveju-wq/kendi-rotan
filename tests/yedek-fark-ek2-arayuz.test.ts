// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDriveSyncTracking, updateDriveSyncMeta, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { saveDriveConflictCopy } from "@/components/backup/driveConflictCopy";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";
import { buildForkFixture, makeBranchState, resetDriveTestEnv, setupFakeDrive, waitUntil } from "./helpers/driveDalTestHarness";
import { assertExpectedDiff, clickCancel, makeBackupState, makeDeviceState, mountAppHarness, readDiffSummary } from "./helpers/yedekFarkArayuzHarness";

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

describe("KR-DRIVE-FARK-01 EK2 — Gerçek Kart ve Düğmelerle Kabul Testleri (L2, L5, L13)", () => {
  it("L2: beş önizleme yolunun beşi gerçek düğmeyle açılır; fark listesi aynı; Vazgeç sonrası veri bayt bayt aynı, 0 POST", async () => {
    const device = makeDeviceState();
    const backup = makeBackupState();
    const prevEnv = await createBackupEnvelope(backup, {
      driveChain: { fileId: "f_l2_prev", parentFileId: null, parentChecksumSha256: null },
    });
    const headEnv = await createBackupEnvelope(backup, {
      driveChain: { fileId: "f_l2_head", parentFileId: "f_l2_prev", parentChecksumSha256: prevEnv.checksumSha256 },
    });
    const fx = await buildForkFixture();
    const drive = setupFakeDrive([
      fx.toFile("f_l2_prev", "2026-12-19T09:00:00.000Z", prevEnv),
      fx.toFile("f_l2_head", "2026-12-20T09:00:00.000Z", headEnv),
    ]);
    saveDriveConflictCopy(backup);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: "f_unrelated_old",
      lastKnownRemoteModifiedAt: "2026-12-10T09:00:00.000Z",
      lastSyncedRemoteChecksum: "0".repeat(64),
    });

    const h = mountAppHarness(cleanups, device);
    await waitUntil(() => h.getStore().hydrated);
    await waitUntil(() => h.host.querySelector('[data-testid="drive-newer-backup-load-btn"]') !== null);
    const rawBefore = window.localStorage.getItem(STORAGE_KEY);

    // 1) Dosya yolu (gercek file input)
    const file = new File([serializeBackupEnvelope(headEnv)], "l2.json", { type: "application/json" });
    const fileInput = h.host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
    Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
    act(() => { fileInput.dispatchEvent(new Event("change", { bubbles: true })); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    const baselineDiff = readDiffSummary(h.host);
    assertExpectedDiff(h.host, "1-dosya");
    await clickCancel(h.host);

    // 2) Cihaz kopyasi yolu (gercek dugme)
    await waitUntil(() => !h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-copy-preview-btn"]')?.disabled);
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-copy-preview-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    expect(readDiffSummary(h.host)).toEqual(baselineDiff);
    await clickCancel(h.host);

    // 3) Drive'dan Geri Yukle yolu (gercek dugme)
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    expect(readDiffSummary(h.host)).toEqual(baselineDiff);
    await clickCancel(h.host);

    // 4) Onceki surum yolu (gercek dugme)
    await waitUntil(() => h.host.querySelector('[data-testid="drive-previous-version-btn-0"]') !== null);
    await act(async () => { await new Promise((r) => setTimeout(r, 470)); });
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-previous-version-btn-0"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    expect(readDiffSummary(h.host)).toEqual(baselineDiff);
    await clickCancel(h.host);

    // 5) Yeni Drive yedegi banneri "Yukle" yolu (gercek dugme)
    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-newer-backup-load-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    expect(readDiffSummary(h.host)).toEqual(baselineDiff);
    await clickCancel(h.host);

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawBefore);
    expect(drive.getPostCount()).toBe(0);
  });

  it("L2 (çakışan sürüm): iki açık uçta gerçek 'Önizle ve Seç' düğmesi doğru listeyi açar; Vazgeç sonrası veri aynı, 0 POST", async () => {
    const device = makeDeviceState();
    const fx = await buildForkFixture();
    const branchEnv = await createBackupEnvelope(makeBackupState(), {
      driveChain: { fileId: "f_l2_fork", parentFileId: "ek2_root_0", parentChecksumSha256: fx.f0.checksumSha256 },
    });
    const drive = setupFakeDrive([
      fx.initial[0]!,
      fx.initial[1]!,
      fx.toFile("f_l2_fork", "2026-12-20T09:30:00.000Z", branchEnv),
    ]);
    writeDriveAutoSyncEnabled(true);
    const h = mountAppHarness(cleanups, device);
    await waitUntil(() => h.host.querySelectorAll('[data-testid^="drive-conflict-branch-btn-"]').length === 2);
    const rawBefore = window.localStorage.getItem(STORAGE_KEY);

    const branchIdx = (h.getSync().conflictBranches ?? []).findIndex((branch) => branch.id === "f_l2_fork");
    expect(branchIdx).toBeGreaterThanOrEqual(0);
    act(() => { h.host.querySelector<HTMLButtonElement>(`[data-testid="drive-conflict-branch-btn-${branchIdx}"]`)!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="backup-restore-preview"]') !== null);
    assertExpectedDiff(h.host, "cakisan-surum");
    await clickCancel(h.host);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawBefore);
    expect(drive.getPostCount()).toBe(0);
  });

  it("L5: soru kartının iki gerçek düğmesi ayrı ayrı cihaz verisi ve Drive gönderimini doğrular", async () => {
    const device = makeDeviceState();
    const remote = makeBackupState();
    const baseEnv = await createBackupEnvelope(makeBranchState("BASE", "5.00"), {
      driveChain: { fileId: "f_base_l5", parentFileId: null, parentChecksumSha256: null },
    });
    const remoteEnv = await createBackupEnvelope(remote, {
      driveChain: { fileId: "f_rem_l5", parentFileId: "f_base_l5", parentChecksumSha256: baseEnv.checksumSha256 },
    });
    const fx = await buildForkFixture();

    const mountConflict = async () => {
      const drive = setupFakeDrive([
        fx.toFile("f_base_l5", "2026-12-19T10:00:00.000Z", baseEnv),
        fx.toFile("f_rem_l5", "2026-12-20T10:00:00.000Z", remoteEnv),
      ]);
      writeDriveAutoSyncEnabled(true);
      updateDriveSyncMeta({
        dirtyAt: "2026-12-20T09:50:00.000Z",
        localUpdatedAt: "2026-12-20T09:50:00.000Z",
        lastKnownRemoteFileId: "f_base_l5",
        lastKnownRemoteModifiedAt: "2026-12-19T10:00:00.000Z",
        lastSyncedRemoteChecksum: baseEnv.checksumSha256,
      });
      const h = mountAppHarness(cleanups, device);
      await waitUntil(() => h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') !== null);
      return { h, drive };
    };

    // Dugme 1: "Drive'dakini yukle"
    const s1 = await mountConflict();
    act(() => { s1.h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-load-remote-btn"]')!.click(); });
    await waitUntil(() => s1.h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') === null);
    expect(s1.h.getStore().state.cashflows.map((c) => c.id).sort()).toEqual(["cf-kira", "cf-ortak", "cf-yedek"]);
    expect(s1.h.getStore().state.cashflows.find((c) => c.id === "cf-kira")?.amount).toBe("22000.00");
    expect(s1.drive.getPostCount()).toBe(0);
    s1.h.unmount();

    // Dugme 2: "Bu cihazdakini kullan"
    resetDriveTestEnv();
    vi.restoreAllMocks();
    const s2 = await mountConflict();
    act(() => { s2.h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-use-device-btn"]')!.click(); });
    await waitUntil(() => s2.h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') === null);
    expect(s2.h.getStore().state.cashflows.map((c) => c.id).sort()).toEqual(["cf-cihaz", "cf-kira", "cf-ortak"]);
    expect(s2.drive.getPostCount()).toBe(1);
    expect(s2.drive.files.has("f_rem_l5")).toBe(true);
  });

  it("L13: gerçek 'Sonra' düğmesinden sonra üst hata uyarısı geri döner", async () => {
    const device = makeDeviceState();
    const remote = makeBackupState();
    const baseEnv = await createBackupEnvelope(makeBranchState("B13", "5.00"), {
      driveChain: { fileId: "f_b13", parentFileId: null, parentChecksumSha256: null },
    });
    const remoteEnv = await createBackupEnvelope(remote, {
      driveChain: { fileId: "f_r13", parentFileId: "f_b13", parentChecksumSha256: baseEnv.checksumSha256 },
    });
    const fx = await buildForkFixture();
    setupFakeDrive([
      fx.toFile("f_b13", "2026-12-19T10:00:00.000Z", baseEnv),
      fx.toFile("f_r13", "2026-12-20T10:00:00.000Z", remoteEnv),
    ]);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-20T09:50:00.000Z",
      localUpdatedAt: "2026-12-20T09:50:00.000Z",
      lastKnownRemoteFileId: "f_b13",
      lastKnownRemoteModifiedAt: "2026-12-19T10:00:00.000Z",
      lastSyncedRemoteChecksum: baseEnv.checksumSha256,
    });
    const h = mountAppHarness(cleanups, device);
    await waitUntil(() => h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') !== null);
    act(() => { updateDriveSyncMeta({ lastSyncErrorAt: "2026-12-20T10:05:00.000Z" }); });
    expect(h.host.textContent).not.toContain("Son Google Drive yedeklemesi tamamlanamadı");
    expect(h.host.textContent).toContain("Seçim Kartına Git");

    act(() => { h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-later-btn"]')!.click(); });
    await waitUntil(() => h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]') === null);
    expect(h.host.textContent).toContain("Son Google Drive yedeklemesi tamamlanamadı");
  });
});
