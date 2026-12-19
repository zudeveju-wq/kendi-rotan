// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canAutoPushState, runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { clearDriveSyncTracking, clearDriveWriteBrake, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  CORRUPT_STATE_QUARANTINE_KEY,
  hasRealPersistedState,
  parseStoredAppState,
  writeStoredAppState,
} from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { validateRecurringTemplateLinks } from "@/core/finance";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  uploadBackupToDrive: vi.fn(async () => ({ id: "f1", modifiedTime: "2026-12-19T12:00:00.000Z" })),
  inspectRemoteDriveBackupState: vi.fn(),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) {
      super(msg);
      this.code = code;
    }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type PortfolioStoreValue = ReturnType<typeof usePortfolioStore> & {
  storageProtectionLocked?: boolean;
};

function buildSyntheticCorruptRaw(): { raw: string; parsedObj: Record<string, unknown> } {
  const base = createDefaultState();
  const parsedObj = {
    ...base,
    version: 1,
    isDemoData: false,
    deviceId: "11111111-1111-4111-8111-111111111111",
    usdTryRate: "35.00",
    holdings: [
      {
        id: "h-sentetik-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "400",
        marketValueTry: "120000.00",
        costTry: "100000.00",
        portfolioId: base.portfolios?.[0]?.id ?? "portfolio-default",
        updatedAt: "2026-12-15T10:00:00.000Z",
      },
    ],
    cashflows: [
      {
        id: "cf-maas-1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "45000.00",
        currency: "TRY",
        flowDate: "2026-12-01",
        isRecurring: false,
      },
      {
        id: "cf-gider-bozuk-1",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "18000.00",
        currency: "TRY",
        flowDate: "2026-12-05",
        isRecurring: "false",
      },
    ],
    recurringTemplates: [],
  };
  return { raw: JSON.stringify(parsedObj), parsedObj };
}

function buildValidRealState(): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    version: 1,
    isDemoData: false,
    deviceId: "22222222-2222-4222-8222-222222222222",
    usdTryRate: "35.00",
    holdings: [
      {
        id: "h-valid-1",
        symbol: "ASELS.IS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "200",
        marketValueTry: "80000.00",
        costTry: "60000.00",
        portfolioId: base.portfolios?.[0]?.id ?? "portfolio-default",
        updatedAt: "2026-12-15T10:00:00.000Z",
      },
    ],
    cashflows: [
      {
        id: "cf-valid-maas",
        flowType: "INCOME",
        category: "SALARY",
        amount: "45000.00",
        currency: "TRY",
        flowDate: "2026-12-01",
        isRecurring: false,
      },
    ],
    recurringTemplates: [],
  };
}

async function flushMicrotasks(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("KR-FIN-AY-01-EK4 · Okunamayan Yerel Kayıt Koruma Kilidi (T16–T20)", () => {
  const roots: Root[] = [];

  function mountStoreHook() {
    let latest!: PortfolioStoreValue;
    function Harness() {
      latest = usePortfolioStore() as PortfolioStoreValue;
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => {
      root.render(React.createElement(Harness));
    });
    return {
      get current() {
        return latest;
      },
    };
  }

  beforeEach(() => {
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearDriveWriteBrake();
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          usdTryRate: "38.50",
          eurTryRate: "41.20",
          updatedAt: "2026-12-19T12:00:00.000Z",
          prices: {},
        }),
      }),
    );
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("T16: okunamayan ham kayıt açılış ve fiyat yenilemesi sonrasında birebir korunur, karantinaya alınır ve kilit açılır", async () => {
    const { raw, parsedObj } = buildSyntheticCorruptRaw();
    const validation = validateRecurringTemplateLinks(
      parsedObj.recurringTemplates,
      parsedObj.cashflows,
    );
    expect(validation.ok).toBe(false);
    if (!validation.ok) {
      expect(validation.reason).toContain("isRecurring");
    }

    window.localStorage.setItem(STORAGE_KEY, raw);
    const hook = mountStoreHook();
    await flushMicrotasks(8);

    expect(hook.current.hydrated).toBe(true);
    expect(hook.current.pricesReady).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw);
    const quarantined = window.localStorage.getItem(CORRUPT_STATE_QUARANTINE_KEY);
    expect(quarantined).not.toBeNull();
    expect(JSON.parse(quarantined as string).raw).toBe(raw);
    expect(hook.current.storageProtectionLocked).toBe(true);
  });

  it("T17: karantina yazımı kota hatası fırlatsa bile ham kayıt birebir korunur ve kilit açık kalır", async () => {
    const { raw } = buildSyntheticCorruptRaw();
    window.localStorage.setItem(STORAGE_KEY, raw);

    const originalSetItem = window.localStorage.setItem.bind(window.localStorage);
    vi.spyOn(window.localStorage, "setItem").mockImplementation((key: string, value: string) => {
      if (key === CORRUPT_STATE_QUARANTINE_KEY) {
        throw new Error("QuotaExceededError");
      }
      return originalSetItem(key, value);
    });

    const hook = mountStoreHook();
    await flushMicrotasks(8);

    expect(hook.current.hydrated).toBe(true);
    expect(hook.current.pricesReady).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw);
    expect(window.localStorage.getItem(CORRUPT_STATE_QUARANTINE_KEY)).toBeNull();
    expect(hook.current.storageProtectionLocked).toBe(true);
  });

  it("T18 (F12-D): kilit açıkken kullanıcı gider eklese bile ham kayıt değişmez ve Drive otomatik gönderimi engellenir", async () => {
    const { raw } = buildSyntheticCorruptRaw();
    window.localStorage.setItem(STORAGE_KEY, raw);
    writeDriveAutoSyncEnabled(true);

    const hook = mountStoreHook();
    await flushMicrotasks(8);

    act(() => {
      hook.current.addCashflow({
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "2400.00",
        currency: "TRY",
        flowDate: "2026-12-12",
        note: "Market Alışverişi",
      });
    });
    await flushMicrotasks(6);

    expect(hook.current.state.cashflows.some((c) => c.note === "Market Alışverişi")).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw);
    expect(
      canAutoPushState(hook.current.state, {
        storageProtectionLocked: hook.current.storageProtectionLocked,
      }),
    ).toBe(false);
    const pushResult = await runDriveAutoPush(hook.current.state, "mock-token", {
      storageProtectionLocked: hook.current.storageProtectionLocked,
    } as Parameters<typeof runDriveAutoPush>[2]);
    expect(pushResult.pushed).toBe(false);
    expect((pushResult as { pausedReason?: string }).pausedReason).toBe("storage_protection_locked");
    expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();
  });

  it("T19: kilit açıkken resetToDemo, clearAllData ve geçerli restoreState kilidi kapatıp normal yazmaya döner", async () => {
    const { raw } = buildSyntheticCorruptRaw();

    // 1) resetToDemo
    window.localStorage.setItem(STORAGE_KEY, raw);
    const hookDemo = mountStoreHook();
    await flushMicrotasks(8);
    expect(hookDemo.current.storageProtectionLocked).toBe(true);

    act(() => {
      hookDemo.current.resetToDemo();
    });
    await flushMicrotasks(6);

    expect(hookDemo.current.storageProtectionLocked).toBe(false);
    const demoRawAfter = window.localStorage.getItem(STORAGE_KEY);
    expect(demoRawAfter).not.toBe(raw);
    const parsedDemo = parseStoredAppState(demoRawAfter ?? "", createDefaultState());
    expect(parsedDemo?.isDemoData).toBe(true);

    // 2) clearAllData
    window.localStorage.setItem(STORAGE_KEY, raw);
    const hookClear = mountStoreHook();
    await flushMicrotasks(8);
    expect(hookClear.current.storageProtectionLocked).toBe(true);

    act(() => {
      hookClear.current.clearAllData();
    });
    await flushMicrotasks(6);

    expect(hookClear.current.storageProtectionLocked).toBe(false);
    const clearedRaw = window.localStorage.getItem(STORAGE_KEY);
    expect(clearedRaw).not.toBe(raw);
    const parsedCleared = parseStoredAppState(clearedRaw ?? "", createDefaultState());
    expect(parsedCleared?.holdings).toHaveLength(0);
    expect(parsedCleared?.cashflows).toHaveLength(0);

    // 3) restoreState + sonraki yazma normal sürer
    window.localStorage.setItem(STORAGE_KEY, raw);
    const hookRestore = mountStoreHook();
    await flushMicrotasks(8);
    expect(hookRestore.current.storageProtectionLocked).toBe(true);

    const validBackup = buildValidRealState();
    let restoredOk = false;
    act(() => {
      restoredOk = hookRestore.current.restoreState(validBackup);
    });
    await flushMicrotasks(6);

    expect(restoredOk).toBe(true);
    expect(hookRestore.current.storageProtectionLocked).toBe(false);
    const afterRestoreRaw = window.localStorage.getItem(STORAGE_KEY);
    expect(afterRestoreRaw).not.toBe(raw);
    const parsedRestored = parseStoredAppState(afterRestoreRaw ?? "", createDefaultState());
    expect(parsedRestored?.holdings[0]?.symbol).toBe("ASELS.IS");

    act(() => {
      hookRestore.current.addCashflow({
        flowType: "FIXED_EXPENSE",
        category: "BILLS",
        amount: "950.00",
        currency: "TRY",
        flowDate: "2026-12-18",
        note: "Yeni Fatura",
      });
    });
    await flushMicrotasks(6);

    const afterFollowUpRaw = window.localStorage.getItem(STORAGE_KEY);
    const parsedFollowUp = parseStoredAppState(afterFollowUpRaw ?? "", createDefaultState());
    expect(parsedFollowUp?.cashflows.some((c) => c.note === "Yeni Fatura")).toBe(true);
  });

  it("T20 (gerileme): geçerli kayıt, boş depo açılışı ve hasRealPersistedState demo koruma zırhı bozulmaz", async () => {
    // 1) Geçerli kayıt açılışı
    const validState = buildValidRealState();
    const validRaw = JSON.stringify(validState);
    window.localStorage.setItem(STORAGE_KEY, validRaw);

    const hookValid = mountStoreHook();
    await flushMicrotasks(8);
    expect(hookValid.current.storageProtectionLocked).toBe(false);
    expect(hookValid.current.state.holdings[0]?.symbol).toBe("ASELS.IS");

    // 2) Demo üzerine gerçek kaydı ezmeme zırhı
    expect(hasRealPersistedState(window.localStorage.getItem(STORAGE_KEY))).toBe(true);
    const blocked = writeStoredAppState(createDefaultState(), { allowDemoOverwrite: false });
    expect(blocked.written).toBe(false);
    expect(blocked.blockedDemoOverwrite).toBe(true);

    // 3) Boş depo açılışı
    window.localStorage.clear();
    const hookEmpty = mountStoreHook();
    await flushMicrotasks(8);
    expect(hookEmpty.current.storageProtectionLocked).toBe(false);
    expect(hookEmpty.current.isDemoData).toBe(true);
  });
});
