// @vitest-environment happy-dom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { getDriveStartupGateSnapshot, resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { hydrateStoredAppState } from "@/components/dashboard/portfolioStoreHydration";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { BesContractsSection } from "@/components/portfolio/BesContractsSection";
import { defaultIsoToday } from "@/components/portfolio/CorporateActionSheet";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { getTodayIso as getBesTodayIso, type BesContractsActions } from "@/components/portfolio/besUiHelpers";
import { getTodayIso as getTradeTodayIso } from "@/components/portfolio/tradeFormHelpers";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBesContract, createExtraBesContribution } from "@/core/finance";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";
import { createAsyncFakeWorld, makeState } from "./drive-ek8/asyncFakeWorld";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOOP_ACTIONS: BesContractsActions = {
  addBesContract: () => {
    throw new Error("noop");
  },
  updateBesContract: () => {},
  removeBesContract: () => {},
  toggleBesContractPause: () => {},
  changeBesContractAllocation: () => {},
  applyBesContractOpeningBalance: () => {},
  addExtraBesContribution: () => "id",
  settlePendingBesContribution: () => {},
};

function makeContract() {
  return createBesContract({
    id: "c-ui-1",
    provider: "AgeSA",
    label: "Yıllık BES",
    startDate: "2024-01-01",
    funds: [{ symbol: "AEY", weightPercent: "100" }],
    recurringPlan: {
      enabled: false,
      amountTry: "0",
      dayOfMonth: 5,
      paymentMethod: "BANK_ACCOUNT",
    },
  });
}

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

async function mount(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  await act(async () => {
    root.render(node);
  });
  return { host, root };
}

afterEach(async () => {
  while (mounted.length > 0) {
    const item = mounted.pop()!;
    await act(async () => {
      item.root.unmount();
    });
    item.host.remove();
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("BES yıla göre arayüz, B2 Drive parmak izi ve yerel tarih (T5 UI, T8, T9, T10)", () => {
  it("T5 (ekran): 2028'de fallback notu görünür, 2026 ve 2027'de görünmez", async () => {
    const contract = makeContract();
    const besSettings = { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "396360.00" };

    const view2028 = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BesContractsSection, {
          contracts: [contract],
          pendingContributions: [],
          holdings: [],
          besSettings,
          actions: NOOP_ACTIONS,
          asOfDate: "2028-02-01",
        }),
      ),
    );
    expect(view2028.host.querySelector('[data-testid="bes-cap-wage-fallback-note"]')?.textContent).toBe(
      "2028 asgari ücreti henüz tanımlı değil; 2027 değeriyle hesaplandı.",
    );
    expect(view2028.host.querySelector('[data-testid="bes-cap-remaining"]')?.textContent).toContain("103.118,40");

    for (const date of ["2026-12-31", "2027-01-01"]) {
      const view = await mount(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(BesContractsSection, {
            contracts: [contract],
            pendingContributions: [],
            holdings: [],
            besSettings,
            actions: NOOP_ACTIONS,
            asOfDate: date,
          }),
        ),
      );
      expect(view.host.querySelector('[data-testid="bes-cap-wage-fallback-note"]')).toBeNull();
    }
  });

  it("T8: 31.12.2026 ve 01.01.2027 açılışında kayıtlı veri ve Drive parmak izi aynı kalır, 0 yükleme isteği", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const saved: StoredAppState = {
      ...createDefaultState(),
      besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "396360.00" },
      besContracts: [makeContract()],
    };
    const rawSaved = JSON.stringify(saved);
    localStorage.setItem(STORAGE_KEY, rawSaved);

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 31, 12, 0, 0));
    const hydrated2026 = hydrateStoredAppState(createDefaultState());
    expect(hydrated2026.state).not.toBeNull();
    const fp2026 = await computeDriveSyncContentFingerprint(hydrated2026.state!);
    const rawAfter2026 = localStorage.getItem(STORAGE_KEY);

    vi.setSystemTime(new Date(2027, 0, 1, 12, 0, 0));
    const hydrated2027 = hydrateStoredAppState(createDefaultState());
    expect(hydrated2027.state).not.toBeNull();
    const fp2027 = await computeDriveSyncContentFingerprint(hydrated2027.state!);
    const rawAfter2027 = localStorage.getItem(STORAGE_KEY);

    expect(rawAfter2026).toBe(rawSaved);
    expect(rawAfter2027).toBe(rawSaved);
    expect(hydrated2026.state!.besSettings?.annualGrossMinimumWage).toBe("396360.00");
    expect(hydrated2027.state!.besSettings?.annualGrossMinimumWage).toBe("396360.00");
    expect(fp2026).toMatch(/^[0-9a-f]{64}$/);
    expect(fp2027).toBe(fp2026);
    expect(fetchSpy).toHaveBeenCalledTimes(0);
  });

  it("T8 (gerçek açılış): eşitleme açıkken 01.01.2027 açılışı Drive'ı kontrol eder ama kayıt değişmez ve 0 yedek gönderir", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "test-client-id");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 31, 12, 0, 0));
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    const world = createAsyncFakeWorld();
    world.autoFlushNet = true;
    world.cookieAccount = "accA";
    const uninstall = world.install();
    try {
      const saved: StoredAppState = {
        ...makeState(["THYAO"]),
        besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "396360.00" },
        besContracts: [makeContract()],
      };
      const remote = await world.seedRemoteFile("accA", saved);
      const rawSaved = JSON.stringify(saved);
      localStorage.setItem(STORAGE_KEY, rawSaved);
      const fp = await computeDriveSyncContentFingerprint(saved);
      expect(fp).toMatch(/^[0-9a-f]{64}$/);
      writeDriveAutoSyncEnabled(true);
      updateDriveSyncMeta({
        dirtyAt: null,
        lastAutoSyncAt: remote.modifiedTime,
        lastKnownRemoteFileId: remote.id,
        lastKnownRemoteModifiedAt: remote.modifiedTime,
        lastSyncedRemoteChecksum: remote.checksum,
        lastSyncedContentFingerprint: fp,
        lastKnownAncestors: [],
      });

      vi.setSystemTime(new Date(2027, 0, 1, 12, 0, 0));
      const ref: { current: ReturnType<typeof usePortfolioStore> | null } = { current: null };
      const Harness = () => {
        const store = usePortfolioStore();
        ref.current = store;
        useDriveAutoSync({
          state: store.state,
          hydrated: store.hydrated,
          userMutationSeq: store.userMutationSeq,
          autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
          onRestoreState: store.restoreState,
          debounceMs: 1,
          pullThrottleMs: 0,
        });
        return null;
      };
      await mount(createElement(ActionToastProvider, null, createElement(Harness)));
      await vi.waitFor(() => {
        expect(world.downloads.length).toBeGreaterThan(0);
        expect(getDriveStartupGateSnapshot().phase).toBe("ready");
      }, { timeout: 5000 });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect(world.posts.length).toBe(0);
      expect(readDriveSyncMeta().dirtyAt).toBeNull();
      expect(ref.current?.state.besSettings?.annualGrossMinimumWage).toBe("396360.00");
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").besSettings).toEqual(saved.besSettings);
      expect(await computeDriveSyncContentFingerprint(ref.current!.state)).toBe(fp);

      // Olumlu kontrol: ayni kurulumda gercek bir kayit eklenince yedek gonderilir.
      act(() => {
        ref.current?.addCashflow({
          flowDate: "2027-01-01", flowType: "INCOME", amount: "100,00", currency: "TRY", category: "Maas", note: "T8",
        });
      });
      await vi.waitFor(() => { expect(world.posts.length).toBe(1); }, { timeout: 5000 });
    } finally {
      uninstall();
      clearGoogleDriveToken();
      clearDriveSyncTracking();
      vi.unstubAllEnvs();
    }
  });

  it("T9: 01.01.2027 tavan kartı ve 2026/2027 hesaplayıcı ücret alanı doğru değerlerle açılır", async () => {
    const contract = makeContract();
    const pending2027 = createExtraBesContribution({
      id: "p-2027",
      contract,
      amountTry: "10000.00",
      paymentDate: "2027-01-01",
    });
    const besSettings = { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "396360.00" };

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 1, 12, 0, 0));
    const section = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BesContractsSection, {
          contracts: [contract],
          pendingContributions: [pending2027],
          holdings: [],
          besSettings,
          actions: NOOP_ACTIONS,
        }),
      ),
    );
    const capCardText = section.host.querySelector('[data-testid="bes-annual-cap-summary"]')?.textContent ?? "";
    expect(capCardText).toContain("2027");
    expect(capCardText).toContain("10.000,00");
    expect(section.host.querySelector('[data-testid="bes-cap-remaining"]')?.textContent).toContain("101.118,40");

    // Hesaplayıcı: 2026 -> 396360.00
    vi.setSystemTime(new Date(2026, 11, 31, 12, 0, 0));
    const calc2026 = await mount(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(TrCalculatorsPanel, { initialTab: "BES" })),
    );
    const wage2026 = Array.from(calc2026.host.querySelectorAll("label"))
      .find((l) => l.textContent?.includes("Yıllık Brüt Asgari Ücret"))
      ?.querySelector("input") as HTMLInputElement | null;
    expect(wage2026?.value).toBe("396360.00");

    // Hesaplayıcı: 2027 -> 515592.00
    vi.setSystemTime(new Date(2027, 0, 1, 12, 0, 0));
    const calc2027 = await mount(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(TrCalculatorsPanel, { initialTab: "BES" })),
    );
    const wage2027 = Array.from(calc2027.host.querySelectorAll("label"))
      .find((l) => l.textContent?.includes("Yıllık Brüt Asgari Ücret"))
      ?.querySelector("input") as HTMLInputElement | null;
    expect(wage2027?.value).toBe("515592.00");
  });

  it("T10: TR saati 01.01.2027 00:30 (UTC 31.12.2026 21:30Z) anında üç yardımcı ve tavan kartı 2027-01-01 verir", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T21:30:00.000Z"));
    // Saat diliminden bağımsız: UTC'de 2026-12-31 iken yerel saat 2027-01-01 00:30 (UTC+3)
    vi.spyOn(Date.prototype, "getFullYear").mockReturnValue(2027);
    vi.spyOn(Date.prototype, "getMonth").mockReturnValue(0);
    vi.spyOn(Date.prototype, "getDate").mockReturnValue(1);

    expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-31");
    expect(getBesTodayIso()).toBe("2027-01-01");
    expect(getTradeTodayIso()).toBe("2027-01-01");
    expect(defaultIsoToday()).toBe("2027-01-01");

    const section = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BesContractsSection, {
          contracts: [makeContract()],
          pendingContributions: [],
          holdings: [],
          besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "396360.00" },
          actions: NOOP_ACTIONS,
        }),
      ),
    );
    const capCardText = section.host.querySelector('[data-testid="bes-annual-cap-summary"]')?.textContent ?? "";
    expect(capCardText).toContain("2027");
    expect(section.host.querySelector('[data-testid="bes-cap-remaining"]')?.textContent).toContain("103.118,40");
  });
});
