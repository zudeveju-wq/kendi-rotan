import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { expect, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { DriveNewerBackupBanner } from "@/components/backup/DriveNewerBackupBanner";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { DriveSyncAttentionBar } from "@/components/dashboard/DriveSyncAttentionBar";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { waitUntil } from "./driveDalTestHarness";

export function makeDeviceState(): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "11111111-1111-4111-8111-111111111111",
    holdings: [{
      id: "h-1", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY",
      quantity: "10", marketValueTry: "1000.00", costTry: "800.00", updatedAt: "2026-12-01T10:00:00.000Z",
    }],
    cashflows: [
      { id: "cf-ortak", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "10.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Ortak" },
      { id: "cf-cihaz", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "12.00", currency: "TRY", flowDate: "2026-12-02", isRecurring: false, note: "Yalnız Cihaz" },
      { id: "cf-kira", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "20000.00", currency: "TRY", flowDate: "2026-12-03", isRecurring: false, note: "Kira" },
    ],
  };
}

export function makeBackupState(): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "22222222-2222-4222-8222-222222222222",
    holdings: [{
      id: "h-1", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY",
      quantity: "10", marketValueTry: "1000.00", costTry: "800.00", updatedAt: "2026-12-01T10:00:00.000Z",
    }],
    cashflows: [
      { id: "cf-ortak", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "10.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Ortak" },
      { id: "cf-yedek", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "14.00", currency: "TRY", flowDate: "2026-12-04", isRecurring: false, note: "Yalnız Yedek" },
      { id: "cf-kira", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "22000.00", currency: "TRY", flowDate: "2026-12-03", isRecurring: false, note: "Kira" },
    ],
  };
}

export function mountAppHarness(
  cleanups: Array<() => void>,
  initialState: StoredAppState,
) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initialState));
  let storeRef!: ReturnType<typeof usePortfolioStore>;
  let syncRef!: ReturnType<typeof useDriveAutoSync>;
  function App() {
    const store = usePortfolioStore();
    const sync = useDriveAutoSync({
      state: store.state,
      hydrated: store.hydrated,
      userMutationSeq: store.userMutationSeq,
      onRestoreState: store.restoreState,
      debounceMs: 60_000,
      pullThrottleMs: 0,
    });
    storeRef = store;
    syncRef = sync;
    return React.createElement(
      "div",
      null,
      React.createElement(DriveSyncAttentionBar, {
        autoSyncEnabled: sync.autoSyncEnabled,
        isAutoSyncing: sync.isAutoSyncing,
        syncMeta: sync.syncMeta,
        hasOpenContinuePrompt: Boolean(sync.pendingContinuePrompt),
        onOpenBackupSettings: vi.fn(),
      }),
      React.createElement(DriveNewerBackupBanner, { currentState: store.state, driveAutoSync: sync }),
      React.createElement(DriveAndFileBackupCard, {
        state: store.state,
        onRestoreState: store.restoreState,
        driveAutoSync: sync,
      }),
    );
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  let root!: Root;
  act(() => {
    root = createRoot(host);
    root.render(
      React.createElement(PrivacyProvider, { defaultPrivate: false },
        React.createElement(ActionToastProvider, null, React.createElement(App))),
    );
  });
  let unmounted = false;
  const unmount = () => {
    if (unmounted) return;
    unmounted = true;
    act(() => root.unmount());
    host.remove();
  };
  cleanups.push(unmount);
  return { host, getStore: () => storeRef, getSync: () => syncRef, unmount };
}

export function readDiffSummary(host: HTMLElement): [string, string, string] {
  const added = host.querySelector('[data-testid="restore-diff-group-added"]')?.textContent ?? "";
  const removed = host.querySelector('[data-testid="restore-diff-group-removed"]')?.textContent ?? "";
  const changed = host.querySelector('[data-testid="restore-diff-group-changed"]')?.textContent ?? "";
  return [added, removed, changed];
}

export function assertExpectedDiff(host: HTMLElement, label: string): void {
  const [added, removed, changed] = readDiffSummary(host);
  expect(added, label).toContain("Yalnız Yedek");
  expect(removed, label).toContain("Yalnız Cihaz");
  expect(changed, label).toContain("Kira");
}

export async function clickCancel(host: HTMLElement): Promise<void> {
  const cancelBtn = host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-cancel-btn"]')!;
  expect(cancelBtn).not.toBeNull();
  act(() => { cancelBtn.click(); });
  await waitUntil(() => host.querySelector('[data-testid="backup-restore-preview"]') === null);
}
