// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeDriveSmartPullCheck } from "@/components/backup/driveContinuePull";
import { buildRestoreSemanticSignature } from "@/components/backup/driveRestoreGuards";
import {
  getDriveStartupGateSnapshot,
  resetDriveStartupGateForTests,
} from "@/components/backup/driveStartupGateSignal";
import {
  resetDriveSyncLockForTests,
  tryAcquireDriveSyncLock,
} from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken, storeGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { installStorageQuotaGuard } from "./drive-ek8/storageQuotaTestHelper";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeState(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "20202020-2020-4202-8202-202020202020",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    }],
  };
}

describe("KR-DRIVE-DEVAM-01-EK7 · K3 (Madde 4, 5, 6)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("Madde 4a: Yalnız besBasketTemplate farkında eski ekran tutarsız sayılır -> recheck, dirtyAt durur", async () => {
    const base = makeState("THYAO", "1000");
    const withTemplate: StoredAppState = {
      ...base,
      besBasketTemplate: {
        funds: [{ symbol: "AHA", weightPercent: "100" }],
        includeStateContribution: true,
        stateSymbol: "AGH",
      },
    };
    const env = await createBackupEnvelope(base, {
      now: new Date("2026-12-23T12:00:00.000Z"),
      driveChain: { fileId: "file_ek7_4a_01", parentFileId: null, parentChecksumSha256: null },
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(withTemplate));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-23T12:05:00.000Z",
      lastKnownRemoteFileId: "file_ek7_4a_01",
      lastKnownRemoteModifiedAt: "2026-12-23T12:00:00.000Z",
      lastSyncedRemoteChecksum: env.checksumSha256,
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-4a", expiresIn: 3600 }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [{ id: "file_ek7_4a_01", name: "kendi-rotan-yedek-v-file_ek7_4a_01.json", modifiedTime: "2026-12-23T12:00:00.000Z" }] }), { status: 200 });
      if (url.includes("alt=media")) return new Response(serializeBackupEnvelope(env), { status: 200 });
      return new Response("{}", { status: 200 });
    });

    const outcome = await executeDriveSmartPullCheck(base, true);
    expect(outcome.status).toBe("recheck");
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-23T12:05:00.000Z");
  });

  it("Madde 4b: StoredAppState bütün alanları imzada veya bilerek dışarıda sınıflandırılmıştır", () => {
    const sample: Required<StoredAppState> = {
      ...createDefaultState(),
      syncedVaultDeviceId: "dev-1",
      portfolios: [{ id: DEFAULT_PORTFOLIO_ID, name: "Genel" }],
      customCashflowCategories: [],
      recurringTemplates: [],
      dividends: [],
      besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "396360.00" },
      besBasketTemplate: { funds: [{ symbol: "AHA", weightPercent: "100" }], includeStateContribution: true, stateSymbol: "AGH" },
      besContracts: [],
      besPendingContributions: [],
      termDeposits: [],
      debts: [],
      includeDebtsInNetWorth: true,
      quickEntries: [],
      deletedRecords: {},
    };
    const inSignature = new Set([
      "portfolios", "holdings", "cashflows", "customCashflowCategories", "recurringTemplates",
      "dividends", "besSettings", "besBasketTemplate", "besContracts", "besPendingContributions",
      "termDeposits", "debts", "includeDebtsInNetWorth", "netWorthSnapshots", "quickEntries",
      "deletedRecords", "fireSettings",
    ]);
    const intentionallyExcluded = new Set([
      "version", "deviceId", "vaultVersion", "syncedVaultDeviceId", "displayCurrency", "usdTryRate",
    ]);
    for (const key of Object.keys(sample)) {
      expect(inSignature.has(key) || intentionallyExcluded.has(key), `Sınıflandırılmamış alan: ${key}`).toBe(true);
    }
    const sigBase = buildRestoreSemanticSignature(sample);
    const sigTplDiff = buildRestoreSemanticSignature({ ...sample, besBasketTemplate: null });
    const sigDebtToggleDiff = buildRestoreSemanticSignature({ ...sample, includeDebtsInNetWorth: false });
    const sigPriceDiff = buildRestoreSemanticSignature({ ...sample, displayCurrency: "USD", usdTryRate: "45.00" });
    expect(sigBase).not.toBe(sigTplDiff);
    expect(sigBase).not.toBe(sigDebtToggleDiff);
    expect(sigBase).toBe(sigPriceDiff);
  });

  it("Madde 5: setItem kota hatası + yeni kayıt -> elle ve otomatik Drive yedeği yeni kaydı gönderir, uzak eski içerik kaydı ezmez", async () => {
    const initial = makeState("THYAO", "1000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    writeDriveAutoSyncEnabled(true);
    storeGoogleDriveToken("tok-quota", 3600, Date.now());

    const uploaded: Array<{ id: string; modifiedTime: string; body: string }> = [];
    let genIdx = 0;
    const remoteOldEnv = await createBackupEnvelope(initial, {
      now: new Date("2026-12-23T11:00:00.000Z"),
      driveChain: { fileId: "file_ek7_q_old1", parentFileId: null, parentChecksumSha256: null },
    });
    const remoteOldBody = serializeBackupEnvelope(remoteOldEnv);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: "file_ek7_q_old1",
      lastKnownRemoteModifiedAt: "2026-12-23T11:00:00.000Z",
      lastSyncedRemoteChecksum: remoteOldEnv.checksumSha256,
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-quota", expiresIn: 3600 }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({
          files: [
            { id: "file_ek7_q_old1", name: "kendi-rotan-yedek-v-file_ek7_q_old1.json", modifiedTime: "2026-12-23T11:00:00.000Z" },
            ...uploaded.map((u) => ({ id: u.id, name: `kendi-rotan-yedek-v-${u.id}.json`, modifiedTime: u.modifiedTime })),
          ],
        }), { status: 200 });
      }
      if (url.includes("generateIds")) { genIdx += 1; return new Response(JSON.stringify({ ids: [`file_ek7_q_new${genIdx}`] }), { status: 200 }); }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        const parts = String(init.body ?? "").split("\r\n\r\n");
        const meta = JSON.parse(parts[1].split("\r\n--")[0]) as { id?: string };
        const jsonBody = (parts[2] ?? "").split("\r\n--")[0] ?? "";
        const id = meta.id ?? `file_ek7_q_up${uploaded.length + 1}`;
        const modifiedTime = `2026-12-23T13:0${uploaded.length + 1}:00.000Z`;
        uploaded.push({ id, modifiedTime, body: jsonBody });
        return new Response(JSON.stringify({ id, modifiedTime }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        if (url.includes("file_ek7_q_old1")) return new Response(remoteOldBody, { status: 200 });
        const found = uploaded.find((u) => url.includes(encodeURIComponent(u.id)));
        return new Response(found?.body ?? "", { status: found ? 200 : 404 });
      }
      return new Response("{}", { status: 200 });
    });

    const storeRef: { current: ReturnType<typeof usePortfolioStore> | null } = { current: null };
    const autoSyncRef: { current: DriveAutoSyncController | null } = { current: null };
    const backupRef: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const autoSync = useDriveAutoSync({
        state: store.state,
        hydrated: store.hydrated,
        userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked,
        onRestoreState: store.restoreState,
        debounceMs: 25,
        pullThrottleMs: 10,
        active: true,
      });
      storeRef.current = store;
      autoSyncRef.current = autoSync;
      backupRef.current = useDriveAndFileBackup(store.state, store.restoreState, autoSync, store.storageProtectionLocked);
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await vi.waitFor(() => { expect(storeRef.current?.hydrated).toBe(true); });

    // localStorage.setItem STORAGE_KEY için gerçek kota hatası fırlatsın (örnek üzerinde)
    const quota = installStorageQuotaGuard({ targetKey: STORAGE_KEY, initiallyActive: true });
    try {
      // (a) Yeni kayıt ekle -> diskte eski kalır, kancanın zamanlayıcısı otomatik yedeği gönderir
      act(() => {
        storeRef.current?.addCashflow({
          flowDate: "2026-12-23", flowType: "INCOME", amount: "9999,00", currency: "TRY", category: "Maas", note: "Kota oto timer",
        });
      });
      expect(storeRef.current?.state.cashflows.length).toBe(1);
      expect(window.localStorage.getItem(STORAGE_KEY)).not.toContain("Kota oto timer");

      // Uzak eski içerik -> pull kaydı ezmez
      const pullRes = await executeDriveSmartPullCheck(storeRef.current!.state, true);
      expect(pullRes.status).not.toBe("auto_load");
      expect(storeRef.current?.state.cashflows.length).toBe(1);

      // Kancanın zamanlayıcısıyla otomatik yedek 1 POST atar
      await vi.waitFor(() => { expect(uploaded.length).toBeGreaterThanOrEqual(1); }, { timeout: 2500 });
      expect(uploaded[0].body).toContain("Kota oto timer");

      // Elle yedek de kota sürerken yeni kaydı gönderir
      const beforeManual = uploaded.length;
      act(() => {
        storeRef.current?.addCashflow({
          flowDate: "2026-12-23", flowType: "VARIABLE_EXPENSE", amount: "123,00", currency: "TRY", category: "Market", note: "Kota elle",
        });
      });
      act(() => { backupRef.current?.handleDriveBackup(); });
      await vi.waitFor(() => {
        expect(uploaded.length).toBeGreaterThanOrEqual(beforeManual + 1);
        expect(backupRef.current?.busyAction).toBeNull();
      });
      expect(uploaded[uploaded.length - 1].body).toContain("Kota elle");

      // (c) Hata sürerken başka sekme diske yeni kayıt yazarsa 0 POST (EK5 koruması)
      const countBeforeTab2 = uploaded.length;
      const tab2State = makeState("GARAN", "5555");
      quota.writeDirect(STORAGE_KEY, JSON.stringify(tab2State));
      const blockedAuto = await runDriveAutoPush(storeRef.current!.state, "tok-quota");
      expect(blockedAuto.pushed).toBe(false);
      act(() => { backupRef.current?.handleDriveBackup(); });
      await vi.waitFor(() => { expect(backupRef.current?.busyAction).toBeNull(); });
      expect(uploaded.length).toBe(countBeforeTab2);

      // (b) Yer açılıp yeni kayıt yazılınca işaret kalkar ve disk güncellenir
      quota.setActive(false);
      act(() => {
        storeRef.current?.addCashflow({
          flowDate: "2026-12-23", flowType: "INCOME", amount: "777,00", currency: "TRY", category: "Ek", note: "Yer acildi",
        });
      });
      await vi.waitFor(() => {
        expect(window.localStorage.getItem(STORAGE_KEY)).toContain("Yer acildi");
      });
      expect(autoSyncRef.current).not.toBeNull();
    } finally {
      quota.restore();
    }

    act(() => root.unmount());
    host.remove();
  });

  it("Madde 6a: Eşitleme kilidi başka işlemde doluyken triggerSmartPullCheck başlangıç kapısını waiting'de bırakmaz", async () => {
    const localState = makeState("THYAO", "1000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(true);
    const release = tryAcquireDriveSyncLock("auto_push");
    expect(release).not.toBeNull();

    const ref: { current: DriveAutoSyncController | null } = { current: null };
    function Harness() {
      ref.current = useDriveAutoSync({ state: localState, hydrated: true, onRestoreState: vi.fn(() => true), active: true });
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });

    await vi.waitFor(() => { expect(getDriveStartupGateSnapshot().phase).toBe("ready"); });
    release?.();
    act(() => root.unmount());
    host.remove();
  });

  it("Madde 6b: Hesap değişimi yarım kaldıysa Oturumu Yenile uyarısı otomatik eşitleme kapalıyken de görünür", async () => {
    const localState = makeState("THYAO", "1000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(false);
    updateDriveSyncMeta({ accountSwitchInProgress: true, sessionNeedsRefresh: true });

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, {
        state: localState, onRestoreState: vi.fn(() => true),
      })));
    });

    await vi.waitFor(() => {
      expect(host.querySelector('[data-testid="drive-session-refresh-btn"]')).not.toBeNull();
    });
    act(() => root.unmount());
    host.remove();
  });

  it("EK10 Madde 1 mimari kilidi: writeStoredAppState src içinde yalnız portfolioStorePersistHelper ve portfolioStoreHydration tarafından çağrılır", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const callers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".tsx")) continue;
        const rel = path.relative(srcRoot, full).replace(/\\/g, "/");
        if (rel === "components/dashboard/portfolioStoreStorage.ts") continue;
        const content = fs.readFileSync(full, "utf8");
        if (/\bwriteStoredAppState\s*\(/.test(content)) callers.push(rel);
      }
    };
    walk(srcRoot);
    expect(callers.sort()).toEqual([
      "components/dashboard/portfolioStoreHydration.ts",
      "components/dashboard/portfolioStorePersistHelper.ts",
    ]);
  });
});
