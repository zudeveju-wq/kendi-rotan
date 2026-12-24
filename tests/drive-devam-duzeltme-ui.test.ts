// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebtRecord, DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import {
  getDriveStartupGateSnapshot,
  resetDriveStartupGateForTests,
} from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { DebtSection } from "@/components/debt/DebtSection";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeStateWithDebtAndHolding(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "33333333-3333-4333-8333-333333333333",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
    debts: [createDebtRecord({
      id: "debt-edit-1", title: "Kredi Kartı", kind: "credit_card", currency: "TRY",
      remainingAmount: "5000", monthlyPayment: "1000", dueDay: 15, autoPayEnabled: false,
    })],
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

function installFakeDrive(initialFiles: FakeFile[]) {
  const files = [...initialFiles];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/auth/drive/refresh") {
      return new Response(JSON.stringify({ accessToken: "tok-fix", expiresIn: 3600 }), { status: 200 });
    }
    if (url.includes("spaces=appDataFolder")) {
      return new Response(
        JSON.stringify({ files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }),
        { status: 200 },
      );
    }
    if (url.includes("alt=media")) {
      const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
      return new Response(matched?.body ?? "", { status: matched ? 200 : 404 });
    }
    return new Response("{}", { status: 200 });
  });
  return { files };
}

const wait = (ms = 80) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("KR-DRIVE-DEVAM-01 Düzeltme · Madde 1 (J sekme içi form) ve Madde 2 (I temizleme işareti)", () => {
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

  it("Madde 1 (J): gerçek DebtSection borç düzenleme formu açıkken otomatik yükleme ertelenir, yazılan metin durur, kapanınca yüklenir", async () => {
    const state1 = makeStateWithDebtAndHolding("THYAO", "3000");
    const state2 = makeStateWithDebtAndHolding("ASELS", "5000");
    const v1 = await makeVersionedFile("file_j1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_j2", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const drive = installFakeDrive([v1.file]);

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      // hasOpenUi prop'u elle verilmez; DebtSection'ın kendi açtığı form otomatik algılanmalıdır
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return createElement(DebtSection, {
        debts: store.state.debts ?? [], usdTryRate: store.state.usdTryRate,
        includeDebtsInNetWorth: true, customCategories: [],
        onAddCustomCategory: () => undefined,
        onAddDebt: store.addDebt, onUpdateDebt: store.updateDebt, onPayDebt: store.payDebt,
        onCloseDebtEarly: store.closeDebtEarly, onDeleteDebt: store.deleteDebt,
        onToggleIncludeInNetWorth: store.setIncludeDebtsInNetWorth,
      });
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await wait(60);

    // Gerçek DebtSection içinden düzenleme formunu aç ve metin yaz
    const editBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
      (btn) => btn.textContent?.trim() === "Düzenle",
    );
    expect(editBtn).not.toBeNull();
    act(() => { editBtn!.click(); });
    await wait(30);
    const titleInput = document.querySelector<HTMLInputElement>('[data-testid="debt-title-input"]');
    expect(titleInput).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(titleInput, "Yazılan taslak borç");
      titleInput!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Form açıkken Drive'a v2 gelir ve kontrol tetiklenir -> yükleme ERTELENMELİ, yazılan metin durmalı
    drive.files.push(v2.file);
    await act(async () => { await ref.current?.sync.triggerSmartPullCheck(true); });
    await wait(50);
    expect(ref.current?.store.state.holdings[0]?.symbol).toBe("THYAO");
    expect(document.querySelector<HTMLInputElement>('[data-testid="debt-title-input"]')?.value).toBe("Yazılan taslak borç");

    // Formu kapat -> kontrol kendiliğinden yeniden çalışır ve ASELS yüklenir
    const closeBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Kapat"]');
    expect(closeBtn).not.toBeNull();
    act(() => { closeBtn!.click(); });
    await wait(100);
    expect(ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");

    act(() => root.unmount());
    host.remove();
  });

  it("Madde 2 (I): kayıt ekle+sil+Tümünü temizle ve temizle+FIRE ayarı değiştir sonrası Drive bağlanınca veri geri gelmez", async () => {
    const remoteState = makeStateWithDebtAndHolding("ASELS", "5000");
    const v1 = await makeVersionedFile("file_i_fix", remoteState, "2026-12-22T10:00:00.000Z");
    installFakeDrive([v1.file]);

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await wait(40);

    // Senaryo 2a: kayıt ekle, sil (deletedRecords dolar), Tümünü temizle, taban sıfırla, Drive bağla
    act(() => {
      ref.current?.store.addHolding({
        symbol: "THYAO", name: "THYAO", assetClass: "BIST",
        quantity: "5", costTry: "1000", marketValueTry: "1000", currency: "TRY",
      });
    });
    const addedId = ref.current?.store.state.holdings[0]?.id ?? "";
    act(() => { ref.current?.store.deleteHolding(addedId); });
    act(() => { ref.current?.store.clearAllData(); });
    expect(readDriveSyncMeta().clearedLocalDataAt).not.toBeNull();
    resetDriveAccountSessionMeta();
    expect(readDriveSyncMeta().clearedLocalDataAt).not.toBeNull();

    act(() => { ref.current?.sync.toggleAutoSync(true); });
    await wait(80);
    expect(ref.current?.store.state.holdings).toHaveLength(0);

    // Senaryo 2b: temizle, FIRE ayarı değiştir, taban sıfırla, Drive bağla -> veri yine gelmemeli
    act(() => { ref.current?.sync.toggleAutoSync(false); });
    act(() => { ref.current?.store.clearAllData(); });
    act(() => { ref.current?.store.updateFireSettings({ annualExpense: "600000" }); });
    expect(readDriveSyncMeta().clearedLocalDataAt).not.toBeNull();
    resetDriveAccountSessionMeta();
    act(() => { ref.current?.sync.toggleAutoSync(true); });
    await wait(80);
    expect(ref.current?.store.state.holdings).toHaveLength(0);

    act(() => root.unmount());
    host.remove();
  });

  it("Madde 6a (K): undoAutoLoadedBackup başka sekmenin henüz benimsenmemiş kaydını ezmez", async () => {
    const state1 = makeStateWithDebtAndHolding("THYAO", "3000");
    const state2 = makeStateWithDebtAndHolding("ASELS", "5000");
    const v1 = await makeVersionedFile("file_k6_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_k6_2", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    installFakeDrive([v1.file, v2.file]);

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await wait(80);
    expect(ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    expect(ref.current?.sync.autoLoadedUndo).not.toBeNull();

    // Başka sekme henüz benimsenmeden depoya SASA yazar; Geri al tıklanınca SASA ezilmemeli
    const otherTabState = makeStateWithDebtAndHolding("SASA", "9000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(otherTabState));
    act(() => { ref.current?.sync.undoAutoLoadedBackup?.(); });
    await wait(40);
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("SASA");
    act(() => root.unmount());
    host.remove();
  });

  it("Madde 6b (M): B sorusu açıkken çevrimdışı veya öne gelme kontrolü taksit kapısını ready yapmaz", async () => {
    const state1 = makeStateWithDebtAndHolding("THYAO", "3000");
    const stateLocal = makeStateWithDebtAndHolding("GARAN", "4000");
    const stateRemote = makeStateWithDebtAndHolding("ASELS", "5000");
    const v1 = await makeVersionedFile("file_m6_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_m6_2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    installFakeDrive([v1.file, v2.file]);

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await wait(80);
    expect(ref.current?.sync.pendingContinuePrompt).not.toBeNull();
    expect(getDriveStartupGateSnapshot().phase).toBe("prompt_open");

    // Çevrimdışı iken tekrar kontrol tetiklenir -> kapı hâlâ prompt_open kalmalı, ready olmamalı
    const onlineSpy = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => { await ref.current?.sync.triggerSmartPullCheck(true); });
    onlineSpy.mockRestore();
    expect(getDriveStartupGateSnapshot().phase).toBe("prompt_open");
    act(() => root.unmount());
    host.remove();
  });
});
