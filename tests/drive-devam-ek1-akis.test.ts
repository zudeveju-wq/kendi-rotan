// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebtRecord, DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import {
  clearDriveSyncTracking,
  DRIVE_AUTO_SYNC_ENABLED_KEY,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { isDriveSessionUnlocked, lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import {
  getDriveStartupGateSnapshot,
  resetDriveStartupGateForTests,
} from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, getTodayIsoDate, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FAST_KDF = { memoryKiB: 16384, iterations: 2, parallelism: 1, hashLength: 32 } as const;
type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeState(symbol: string, costTry: string, withDueDebt = false): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "77777777-7777-4777-8777-777777777777",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
    debts: withDueDebt ? [createDebtRecord({
      id: "debt-ek1-1", title: "Taksit", kind: "installment", currency: "TRY",
      remainingAmount: "12000", totalInstallments: 12, monthlyPayment: "1000",
      dueDay: 1, autoPayEnabled: true, autoPostToCashflow: false, firstDueDate: `${getTodayIsoDate().slice(0, 7)}-01`,
    })] : [],
  };
}

async function makePlainFile(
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

async function makeEncryptedFile(
  fileId: string, state: StoredAppState, modifiedTime: string, passphrase: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const driveChain = { fileId, parentFileId: parent?.id ?? null, parentChecksumSha256: parent?.checksum ?? null };
  const pkg = await createEncryptedDriveBackup(state, passphrase, {
    now: new Date(modifiedTime), driveChain, kdfParams: FAST_KDF,
  });
  return {
    file: { id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`, modifiedTime, body: JSON.stringify(pkg) },
    checksum: pkg.integritySha256,
  };
}

describe("KR-DRIVE-DEVAM-01-EK1 · Akış testleri (Madde 5, 6, 7)", () => {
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
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("Madde 5 (F05): başka sekmede storage olayıyla eşitleme kapanınca B sorusu kapanır ve taksit 1 kez işlenir", async () => {
    const state1 = makeState("THYAO", "3000", true);
    const stateLocal = makeState("GARAN", "4000", true);
    const stateRemote = makeState("ASELS", "5000", true);
    const v1 = await makePlainFile("file_f5_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makePlainFile("file_f5_2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-5", expiresIn: 3600 }), { status: 200 });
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
    await vi.waitFor(() => { expect(ref.current?.sync.pendingContinuePrompt).not.toBeNull(); });
    expect(ref.current?.store.state.debts?.[0]?.processedMonths ?? []).toHaveLength(0);

    // Başka sekme eşitlemeyi kapatır (storage olayı)
    window.localStorage.setItem(DRIVE_AUTO_SYNC_ENABLED_KEY, "0");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: DRIVE_AUTO_SYNC_ENABLED_KEY, newValue: "0", oldValue: "1",
      }));
    });
    await vi.waitFor(() => {
      expect(ref.current?.sync.pendingContinuePrompt).toBeNull();
      expect(getDriveStartupGateSnapshot().phase).toBe("ready");
      expect(ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    });
    act(() => root.unmount());
    host.remove();
  });

  it("Madde 6 (F06): stale_refresh sonrası ağ yanıt vermezse 8 sn sonra taksit işlenir; sonradan A ile gelen borç 1 kez işlenir", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const state1 = makeState("THYAO", "3000", false);
    const state2WithDebt = makeState("ASELS", "5000", true);
    const v1 = await makePlainFile("file_f6_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makePlainFile("file_f6_2", state2WithDebt, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const files = [v1.file];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-6", expiresIn: 3600 }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      if (url.includes("alt=media")) {
        const m = files.find((f) => url.includes(encodeURIComponent(f.id)));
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
    // Açılışta borç yok, kapı ready olur
    await vi.waitFor(() => { expect(getDriveStartupGateSnapshot().phase).toBe("ready"); });
    expect(ref.current?.store.state.debts).toHaveLength(0);

    // Daha sonra Drive'a vadesi gelmiş borç içeren v2 gelir -> A yükler ve taksit 1 kez işlenir, Geri al kalır (L)
    files.push(v2.file);
    await act(async () => { await ref.current?.sync.triggerSmartPullCheck(true); });
    await vi.waitFor(() => {
      expect(ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
      expect(ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    });
    expect(ref.current?.sync.autoLoadedUndo).not.toBeNull();
    act(() => root.unmount());
    host.remove();

    // 6b: soru -> stale_refresh -> ağ yanıt vermez -> 8 sn sonra taksit işlenir
    vi.restoreAllMocks();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    const stLocalDebt = makeState("GARAN", "4000", true);
    const stBaseDebt = makeState("THYAO", "3000", true);
    const vb1 = await makePlainFile("file_f6b_1", stBaseDebt, "2026-12-22T10:00:00.000Z");
    const vb2 = await makePlainFile("file_f6b_2", state2WithDebt, "2026-12-22T12:00:00.000Z", {
      id: vb1.file.id, checksum: vb1.checksum,
    });
    const fpb1 = await computeDriveSyncContentFingerprint(stBaseDebt);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stLocalDebt));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: vb1.file.id, lastKnownRemoteModifiedAt: vb1.file.modifiedTime,
      lastSyncedRemoteChecksum: vb1.checksum, lastSyncedContentFingerprint: fpb1, dirtyAt: null,
    });
    let hangList = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-6b", expiresIn: 3600 }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) {
        if (hangList) return new Promise<Response>(() => {});
        return new Response(JSON.stringify({ files: [vb1.file, vb2.file].map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        const m = [vb1.file, vb2.file].find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(m?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const root2: Root = createRoot(host2);
    act(() => { root2.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await vi.waitFor(() => { expect(ref.current?.sync.pendingContinuePrompt).not.toBeNull(); });
    // Başka sekme veri yazar (stale_refresh) ve sonraki liste yanıt vermez
    hangList = true;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeState("SASA", "9000", true)));
    void ref.current?.sync.acceptConflictRemote?.();
    await vi.waitFor(() => { expect(getDriveStartupGateSnapshot().phase).toBe("waiting"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(8100); });
    expect(ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    act(() => root2.unmount());
    host2.remove();
  });

  it("Madde 7 (F07): şifreli yedekte Kilidi aç düğmesi doğru parolada A/B başlatır, yanlışta kilidi açmaz, hesap değişiminde iptal eder", async () => {
    const PASS = "GucluParola14!";
    const state1 = makeState("THYAO", "3000");
    const state2 = makeState("ASELS", "5000");
    const v1 = await makeEncryptedFile("file_e7_1", state1, "2026-12-22T10:00:00.000Z", PASS);
    const v2 = await makeEncryptedFile("file_e7_2", state2, "2026-12-22T12:00:00.000Z", PASS, {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1,
      e2eeEnabled: true, e2eeSyncPaused: true, dirtyAt: null,
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-7", expiresIn: 3600 }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [v1.file, v2.file].map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      if (url.includes("alt=media")) {
        const m = [v1.file, v2.file].find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(m?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const ref: { current: ReturnType<typeof usePortfolioStore> | null } = { current: null };
    function CardHarness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 5000, pullThrottleMs: 0,
      });
      ref.current = store;
      return createElement(DriveAndFileBackupCard, {
        state: store.state, onRestoreState: store.restoreState, driveAutoSync: sync,
      });
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(CardHarness))); });

    // Parola bölümünü aç
    await vi.waitFor(() => { expect(host.querySelector('[data-testid="drive-e2ee-passphrase-toggle"]')).not.toBeNull(); });
    act(() => { host.querySelector<HTMLButtonElement>('[data-testid="drive-e2ee-passphrase-toggle"]')?.click(); });
    const input = host.querySelector<HTMLInputElement>('[data-testid="drive-e2ee-passphrase-input"]');
    const unlockBtn = host.querySelector<HTMLButtonElement>('[data-testid="drive-e2ee-unlock-btn"]');
    expect(input).not.toBeNull();
    expect(unlockBtn).not.toBeNull();

    const setInput = (val: string) => {
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, val);
        input!.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    // 7a: yanlış parola -> oturum kilitli kalır, yükleme yok
    setInput("YanlisParola14!");
    act(() => { unlockBtn!.click(); });
    await vi.waitFor(() => {
      expect(host.querySelector('[data-testid="backup-error-banner"]')?.textContent ?? "").toContain("açamadı");
    }, { timeout: 15_000 });
    expect(isDriveSessionUnlocked()).toBe(false);
    expect(ref.current?.state.holdings[0]?.symbol).toBe("THYAO");

    // 7b: doğru parola -> oturum açılır ve A hemen çalışıp ASELS yükler
    setInput(PASS);
    act(() => { unlockBtn!.click(); });
    await vi.waitFor(() => {
      expect(isDriveSessionUnlocked()).toBe(true);
      expect(ref.current?.state.holdings[0]?.symbol).toBe("ASELS");
    }, { timeout: 15_000 });

    // 7c: hesap değişimi -> yazılmış parola temizlenir
    setInput("TaslakParola14!");
    act(() => { resetDriveAccountSessionMeta(); });
    await vi.waitFor(() => {
      expect(host.querySelector<HTMLInputElement>('[data-testid="drive-e2ee-passphrase-input"]')?.value ?? "").toBe("");
    });
    act(() => root.unmount());
    host.remove();
  }, 40_000);
});
