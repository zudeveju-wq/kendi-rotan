import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createCrossTabSyncBridge,
  type CrossTabChannelLike,
  type CrossTabMessage,
} from "@/components/dashboard/crossTabSync";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { VaultConflictBanner } from "@/components/privacy/VaultConflictBanner";
import {
  VaultSyncStatusBadge,
  resolveVaultSyncBadgeState,
} from "@/components/privacy/VaultSyncStatusBadge";
import { encryptAndSyncVault } from "@/components/privacy/vaultClient";
import {
  VAULT_OUTBOX_STORAGE_KEY,
  enqueueVaultSyncItem,
  flushQueuedVaultSync,
  readVaultOutbox,
  readVaultSyncMeta,
  type StorageLike,
} from "@/components/privacy/vaultOfflineQueue";
import {
  exportEncryptedVaultBackup,
  inspectPlaintextLeakage,
  type Argon2idParams,
} from "@/core/crypto";
import {
  createAnonymousSession,
  deriveVaultDeviceId,
  type EntropySource,
} from "@/core/finance";

const FAST_KDF: Argon2idParams = {
  memoryKiB: 16_384,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

function createEntropy(seedStart: number): EntropySource {
  let cursor = seedStart;
  return {
    nextBytes(length: number): Uint8Array {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) {
        cursor = (cursor * 43 + 17) & 0xff;
        out[i] = cursor;
      }
      return out;
    },
  };
}

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function buildSampleState(deviceId: string, vaultVersion = 0): StoredAppState {
  return {
    version: 1,
    deviceId,
    vaultVersion,
    displayCurrency: "TRY",
    usdTryRate: "36.50",
    holdings: [
      {
        id: "h-thyao",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "500",
        marketValueTry: "185000.00",
        costTry: "120000.00",
      },
    ],
    cashflows: [
      {
        id: "cf-1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "92000.00",
        currency: "TRY",
        flowDate: "2026-12-01",
      },
    ],
    netWorthSnapshots: [],
    fireSettings: {
      annualExpense: "420000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Faz 13C — 1) Zero-Knowledge Çevrimdışı Kuyruk ve Ağ Hatası", () => {
  it("çevrimdışı / ağ hatasında encryptAndSyncVault şifreli zarfı kuyruğa alır; düz metin veya gizli anahtar sızmaz", async () => {
    const mem = createMemoryStorage();
    vi.stubGlobal("window", {
      localStorage: mem,
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    const session = createAnonymousSession(createEntropy(11));
    const passphrase = "CokGizliParola!2026";
    const state = buildSampleState(session.deviceId, 0);

    const result = await encryptAndSyncVault({
      state,
      recoveryCode: session.recoveryCode,
      passphrase,
    });

    expect(result.synced).toBe(false);
    expect(result.queued).toBe(true);
    expect(result.message).toContain("çevrimdışı kuyruğa alındı");

    const rawOutbox = mem.getItem(VAULT_OUTBOX_STORAGE_KEY);
    expect(rawOutbox).toBeTruthy();
    expect(rawOutbox!).not.toContain("THYAO.IS");
    expect(rawOutbox!).not.toContain("185000");
    expect(rawOutbox!).not.toContain(session.recoveryCode);
    expect(rawOutbox!).not.toContain(passphrase);

    const items = readVaultOutbox(mem);
    expect(items).toHaveLength(1);
    const leakage = inspectPlaintextLeakage({
      deviceId: items[0]!.deviceId,
      envelope: items[0]!.envelope,
      expectedVersion: items[0]!.expectedVersion,
    });
    expect(leakage.clean).toBe(true);

    // Aynı deviceId için ikinci kuyruk yazımı eskisinin yerine geçer (tekil son-durum)
    enqueueVaultSyncItem(
      {
        deviceId: items[0]!.deviceId,
        envelope: items[0]!.envelope,
        expectedVersion: 2,
      },
      mem,
    );
    const deduped = readVaultOutbox(mem);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]!.expectedVersion).toBe(2);
  });
});

describe("Faz 13C — 2) flushQueuedVaultSync (201 OK & 409 Conflict)", () => {
  it("çevrimiçi olunca kuyruğu POST /api/vault ile gönderip temizler; 409 alınca sunucuyu ezmeden conflict kaydeder", async () => {
    const mem = createMemoryStorage();
    const session = createAnonymousSession(createEntropy(29));
    const vaultId = deriveVaultDeviceId(session.recoveryCode);
    const { backup } = await exportEncryptedVaultBackup({
      deviceId: vaultId,
      recoveryCode: session.recoveryCode,
      payload: buildSampleState(vaultId, 1),
      kdfParams: FAST_KDF,
    });

    enqueueVaultSyncItem(
      { deviceId: vaultId, envelope: backup.envelope, expectedVersion: 1 },
      mem,
    );

    const offlineRes = await flushQueuedVaultSync({ storage: mem, isOnline: false });
    expect(offlineRes.status).toBe("offline");
    expect(readVaultOutbox(mem)).toHaveLength(1);

    const okFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ stored: true, vaultVersion: 2 }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const syncedRes = await flushQueuedVaultSync({
      storage: mem,
      isOnline: true,
      fetchImpl: okFetch,
    });
    expect(syncedRes.status).toBe("synced");
    if (syncedRes.status === "synced") {
      expect(syncedRes.vaultVersion).toBe(2);
    }
    expect(readVaultOutbox(mem)).toHaveLength(0);
    expect(readVaultSyncMeta(mem).dirty).toBe(false);
    expect(readVaultSyncMeta(mem).lastSyncedAtIso).toBeTruthy();

    // 409 Conflict: kuyruk temizlenir, sunucu ezilmez, lastConflict kaydedilir
    enqueueVaultSyncItem(
      { deviceId: vaultId, envelope: backup.envelope, expectedVersion: 2 },
      mem,
    );
    const conflictFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: "VAULT_VERSION_CONFLICT",
            currentVersion: 5,
            expectedVersion: 2,
            message: "Sunucuda v5 mevcut.",
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
    );
    const conflictRes = await flushQueuedVaultSync({
      storage: mem,
      isOnline: true,
      fetchImpl: conflictFetch,
    });
    expect(conflictRes.status).toBe("conflict");
    expect(readVaultOutbox(mem)).toHaveLength(0);
    expect(readVaultSyncMeta(mem).lastConflict).toMatchObject({
      currentVersion: 5,
      expectedVersion: 2,
    });
  });
});

describe("Faz 13C — 3) VaultSyncStatusBadge Tüm Durumlar", () => {
  it("local_only, synced, dirty, offline_queued, queued, syncing ve conflict durumlarını doğru etiket ve tonla render eder", () => {
    const cases = [
      {
        props: { vaultVersion: 0, isDirty: false, queuedCount: 0, hasConflict: false, isSyncing: false, isOnline: true },
        status: "local_only",
        label: "Yalnızca Cihazda",
        tone: "kr-badge-neutral",
      },
      {
        props: { vaultVersion: 3, isDirty: false, queuedCount: 0, hasConflict: false, isSyncing: false, isOnline: true },
        status: "synced",
        label: "Bulut Güncel · v3",
        tone: "kr-tone-positive",
      },
      {
        props: { vaultVersion: 3, isDirty: true, queuedCount: 0, hasConflict: false, isSyncing: false, isOnline: true },
        status: "dirty",
        label: "Senkron Bekliyor",
        tone: "kr-tone-gold",
      },
      {
        props: { vaultVersion: 1, isDirty: true, queuedCount: 1, hasConflict: false, isSyncing: false, isOnline: false },
        status: "offline_queued",
        label: "Çevrimdışı · Kuyrukta",
        tone: "kr-tone-gold",
      },
      {
        props: { vaultVersion: 1, isDirty: true, queuedCount: 1, hasConflict: false, isSyncing: false, isOnline: true },
        status: "queued",
        label: "Kuyrukta (1)",
        tone: "kr-tone-gold",
      },
      {
        props: { vaultVersion: 1, isDirty: false, queuedCount: 0, hasConflict: false, isSyncing: true, isOnline: true },
        status: "syncing",
        label: "Senkronize Ediliyor...",
        tone: "kr-tone-accent",
      },
      {
        props: { vaultVersion: 2, isDirty: true, queuedCount: 1, hasConflict: true, isSyncing: false, isOnline: true },
        status: "conflict",
        label: "Kasa Çakışması (409)",
        tone: "kr-tone-negative",
      },
    ] as const;

    for (const c of cases) {
      const resolved = resolveVaultSyncBadgeState(c.props);
      expect(resolved.status).toBe(c.status);
      expect(resolved.label).toBe(c.label);
      expect(resolved.toneClass).toBe(c.tone);

      const html = renderToStaticMarkup(
        React.createElement(VaultSyncStatusBadge, { ...c.props, onClick: () => {} }),
      );
      expect(html).toContain('data-testid="header-vault-sync-badge"');
      expect(html).toContain(`data-sync-status="${c.status}"`);
      expect(html).toContain(c.label);
      expect(html).toContain(c.tone);
    }
  });
});

describe("Faz 13C — 4) Tekil VaultConflictBanner (v0 & remote > local)", () => {
  it("v0 geçişini ve remote > local durumunu ham amber/slate sızıntısı olmadan tek bileşende render eder", () => {
    const htmlV0 = renderToStaticMarkup(
      React.createElement(VaultConflictBanner, {
        conflict: { currentVersion: 0, expectedVersion: 4, message: "Yeni kasa" },
        busy: false,
        merging: false,
        onRefreshFromServer: () => {},
        onMergeAndSync: () => {},
        onStartFreshVault: () => {},
      }),
    );
    expect(htmlV0).toContain("Yeni Kasayı v1 Olarak Başlat");
    expect(htmlV0).toContain("kr-tone-gold");
    expect(htmlV0).not.toContain("bg-amber-50");

    const htmlRemoteNewer = renderToStaticMarkup(
      React.createElement(VaultConflictBanner, {
        conflict: { currentVersion: 6, expectedVersion: 2, message: "Sunucu daha güncel." },
        busy: false,
        merging: false,
        onRefreshFromServer: () => {},
        onMergeAndSync: () => {},
      }),
    );
    expect(htmlRemoteNewer).toContain("Sunucuda daha güncel kasa bulundu (Yerel v2 · Sunucu v6)");
    expect(htmlRemoteNewer).toContain("Sunucudakini Al (v6)");
    expect(htmlRemoteNewer).toContain("Birleştir &amp; Gönder");
    expect(htmlRemoteNewer).toContain("kr-tone-gold");
    expect(htmlRemoteNewer).not.toContain("bg-amber-50");
  });
});

describe("Faz 13C — 5) crossTabSync Döngü Koruması ve Mesaj İletimi", () => {
  it("kendi tabId mesajını yoksayar, diğer sekmeden gelen STATE_UPDATED ve VAULT_LOCKED olaylarını iletir", () => {
    const listeners = new Set<(event: { data: unknown }) => void>();
    const makeChannel = (): CrossTabChannelLike => ({
      postMessage: (data) => {
        for (const fn of listeners) {
          fn({ data });
        }
      },
      addEventListener: (_type, fn) => {
        listeners.add(fn);
      },
      removeEventListener: (_type, fn) => {
        listeners.delete(fn);
      },
    });

    const receivedA: CrossTabMessage[] = [];
    const receivedB: CrossTabMessage[] = [];
    const bridgeA = createCrossTabSyncBridge({ tabId: "tab-A", createChannel: makeChannel });
    const bridgeB = createCrossTabSyncBridge({ tabId: "tab-B", createChannel: makeChannel });

    bridgeA.subscribe((m) => receivedA.push(m));
    bridgeB.subscribe((m) => receivedB.push(m));

    bridgeA.publish("STATE_UPDATED");
    bridgeA.publish("VAULT_LOCKED", "manual");

    expect(receivedA).toHaveLength(0);
    expect(receivedB.map((m) => m.type)).toEqual(["STATE_UPDATED", "VAULT_LOCKED"]);
    expect(receivedB[1]?.reason).toBe("manual");

    bridgeA.dispose();
    bridgeB.dispose();
  });
});
