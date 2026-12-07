// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { ANDROID_NOTIFICATION_PERMISSION_EVENT } from "@/components/notifications/androidNotificationBridge";
import { NotificationPreferencesCard } from "@/components/notifications/NotificationPreferencesCard";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { useVaultAutoSync, type UseVaultAutoSyncOptions } from "@/components/privacy/useVaultAutoSync";
import {
  autoPullVaultWithDeviceKey,
  autoPushVaultWithDeviceKey,
} from "@/components/privacy/vaultAutoSync";
import {
  clearDeviceVaultKey,
  getDeviceVaultKey,
  provisionDeviceVaultKeyFromCredentials,
  setAutoSyncEnabled,
} from "@/components/privacy/vaultDeviceKeyStore";
import { clearVaultOutbox, markVaultClean, readVaultOutbox } from "@/components/privacy/vaultOfflineQueue";
import { VAULT_AUTH_REFRESH_MESSAGE } from "@/components/privacy/vaultRemoteEnvelope";
import type { Argon2idParams } from "@/core/crypto";
import { deriveVaultAuthProof, deriveVaultDeviceId } from "@/core/finance/anonymousSession";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const TEST_CODE = "K7M4-P9Q2-R3T8-W6X5";
const TEST_VAULT_ID = deriveVaultDeviceId(TEST_CODE);
const TEST_PROOF = deriveVaultAuthProof(TEST_CODE);

function makeState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  return {
    version: 1,
    deviceId: TEST_VAULT_ID,
    vaultVersion: 2,
    syncedVaultDeviceId: TEST_VAULT_ID,
    displayCurrency: "TRY",
    usdTryRate: "36.50",
    holdings: [
      {
        id: "h-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "32000.00",
        costTry: "25000.00",
      },
    ],
    cashflows: [],
    recurringTemplates: [],
    dividends: [],
    netWorthSnapshots: [],
    quickEntries: [],
    fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    ...overrides,
  };
}

function AutoSyncProbe(props: UseVaultAutoSyncOptions) {
  const res = useVaultAutoSync(props);
  return React.createElement(
    "div",
    { "data-testid": "autosync-probe-notice" },
    res.passphraseRequiredNotice ?? "",
  );
}

describe("UI & AutoSync Guvenlik Dogrulamasi", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    await clearDeviceVaultKey();
    clearVaultOutbox();
    markVaultClean({ syncedAtIso: null, clearConflict: true });
    setAutoSyncEnabled(true);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await clearDeviceVaultKey();
    clearVaultOutbox();
  });

  it("PrivacyAndBackupSheet 'Bulut Kasasını Sil' 2 adimli onay ile DELETE /api/vault cagirir ve anahtari temizler", async () => {
    await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_CODE,
      kdfParams: FAST_KDF,
    });

    const deleteCalls: Array<{ url: string; method?: string; proof?: string | null }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const hdrs = new Headers(init?.headers);
        deleteCalls.push({
          url: String(input),
          method: init?.method,
          proof: hdrs.get("x-vault-proof"),
        });
        return new Response(
          JSON.stringify({ deleted: true, deviceId: TEST_VAULT_ID, deletedRecords: 3 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const onVaultVersionChange = vi.fn();
    const container = document.createElement("div");
    const root: Root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(PrivacyAndBackupSheet, {
          state: makeState(),
          onResetToDemo: vi.fn(),
          onClearAll: vi.fn(),
          onRestoreState: vi.fn(),
          onVaultVersionChange,
        }),
      );
    });

    const delBtn = container.querySelector<HTMLButtonElement>('[data-testid="delete-cloud-vault-btn"]');
    expect(delBtn).not.toBeNull();
    expect(delBtn?.textContent).toContain("Bulut Kasasını Sil");
    expect(delBtn?.className).toContain("min-h-[48px]");

    // 1. adim: onay dugmesini ac
    await act(async () => {
      delBtn?.click();
    });
    expect(deleteCalls).toHaveLength(0);

    // 2. adim: kalici silmeyi onayla
    const confirmBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="confirm-delete-cloud-vault-btn"]',
    );
    expect(confirmBtn).not.toBeNull();
    await act(async () => {
      confirmBtn?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0]?.method).toBe("DELETE");
    expect(deleteCalls[0]?.url).toContain(`/api/vault?deviceId=${TEST_VAULT_ID}`);
    expect(deleteCalls[0]?.proof).toBe(TEST_PROOF);
    expect(await getDeviceVaultKey(TEST_VAULT_ID)).toBeNull();
    expect(readVaultOutbox()).toHaveLength(0);
    expect(onVaultVersionChange).toHaveBeenCalledWith(0);
    expect(container.querySelector('[data-testid="vault-status-msg"]')?.textContent).toContain(
      "kalıcı olarak silindi",
    );

    await act(async () => root.unmount());
  });

  it("PrivacyAndBackupSheet 'Tüm Veriyi Sil' anahtar yokken yalnizca yerel veriyi siler ve tutarli mesaj verir", async () => {
    const onClearAll = vi.fn();
    const container = document.createElement("div");
    const root: Root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(PrivacyAndBackupSheet, {
          state: makeState({ vaultVersion: 0, syncedVaultDeviceId: undefined }),
          onResetToDemo: vi.fn(),
          onClearAll,
          onRestoreState: vi.fn(),
        }),
      );
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="clear-all-btn"]')?.click();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="confirm-clear-btn"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onClearAll).toHaveBeenCalledTimes(1);
    const statusText = container.querySelector('[data-testid="vault-status-msg"]')?.textContent ?? "";
    expect(statusText).toContain("cihazdan silindi");
    expect(statusText).toContain("Bulut Kasasını Sil");

    await act(async () => root.unmount());
  });

  it("PrivacyAndBackupSheet 'Tüm Veriyi Sil' aktif cihaz anahtari varken once bulut kasasini da siler", async () => {
    await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_CODE,
      kdfParams: FAST_KDF,
    });
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ deleted: true, deviceId: TEST_VAULT_ID, deletedRecords: 1 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const onClearAll = vi.fn();
    const container = document.createElement("div");
    const root: Root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(PrivacyAndBackupSheet, {
          state: makeState(),
          onResetToDemo: vi.fn(),
          onClearAll,
          onRestoreState: vi.fn(),
        }),
      );
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="clear-all-btn"]')?.click();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="confirm-clear-btn"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onClearAll).toHaveBeenCalledTimes(1);
    const statusText = container.querySelector('[data-testid="vault-status-msg"]')?.textContent ?? "";
    expect(statusText).toContain("bulut kasası kaydınız kalıcı olarak silindi");

    await act(async () => root.unmount());
  });

  it("autoPush/autoPull ve useVaultAutoSync HTTP 401 gelince net Turkce uyari verir ve tekrar denemeyi durdurur", async () => {
    const keyRecord = await provisionDeviceVaultKeyFromCredentials({
      vaultId: TEST_VAULT_ID,
      recoveryCode: TEST_CODE,
      kdfParams: FAST_KDF,
    });

    const unauthorizedFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "UNAUTHORIZED_VAULT_ACCESS" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    ) as unknown as typeof fetch;

    const pushRes = await autoPushVaultWithDeviceKey({
      state: makeState(),
      keyRecord,
      fetchImpl: unauthorizedFetch,
    });
    expect(pushRes).toEqual({ status: "auth_required", message: VAULT_AUTH_REFRESH_MESSAGE });

    const pullRes = await autoPullVaultWithDeviceKey({
      localVersion: 1,
      isLocalDirty: false,
      keyRecord,
      fetchImpl: unauthorizedFetch,
    });
    expect(pullRes).toEqual({ status: "auth_required", message: VAULT_AUTH_REFRESH_MESSAGE });

    let hookCalls = 0;
    const container = document.createElement("div");
    const root: Root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(AutoSyncProbe, {
          state: makeState(),
          hydrated: true,
          userMutationSeq: 0,
          isLocked: false,
          onSyncedVersion: vi.fn(),
          onRemotePulled: vi.fn(),
          fetchImpl: (async () => {
            hookCalls += 1;
            return new Response(JSON.stringify({ error: "UNAUTHORIZED_VAULT_ACCESS" }), { status: 401 });
          }) as unknown as typeof fetch,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(hookCalls).toBe(1);
    expect(container.querySelector('[data-testid="autosync-probe-notice"]')?.textContent).toBe(
      VAULT_AUTH_REFRESH_MESSAGE,
    );

    // 401 sonrasinda online olayi tekrar tekrar istek atmaz
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
    });
    expect(hookCalls).toBe(1);

    await act(async () => root.unmount());
  });

  it("NotificationPreferencesCard Android izin olayi (granted/denied) geldiginde rozet ve statusMsg gunceller", async () => {
    const container = document.createElement("div");
    const root: Root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(NotificationPreferencesCard, { isAndroidApp: true }));
    });

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(ANDROID_NOTIFICATION_PERMISSION_EVENT, { detail: { status: "granted" } }),
      );
    });
    expect(container.querySelector('[data-testid="notif-permission-badge"]')?.textContent).toContain(
      "İzin Verildi",
    );
    expect(container.querySelector('[data-testid="notif-status-msg"]')?.textContent).toContain(
      "Bildirim izni verildi",
    );

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(ANDROID_NOTIFICATION_PERMISSION_EVENT, { detail: { status: "denied" } }),
      );
    });
    expect(container.querySelector('[data-testid="notif-permission-badge"]')?.textContent).toContain(
      "Engellendi",
    );
    expect(container.querySelector('[data-testid="notif-status-msg"]')?.textContent).toContain(
      "Bildirim izni reddedildi",
    );

    await act(async () => root.unmount());
  });
});
