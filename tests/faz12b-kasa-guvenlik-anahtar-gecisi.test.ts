import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { VaultConflictBanner } from "@/components/privacy/VaultConflictBanner";
import { VaultCredentialsForm } from "@/components/privacy/VaultCredentialsForm";
import { VaultSyncConflictError, encryptAndSyncVault } from "@/components/privacy/vaultClient";
import {
  buildRecoveryCardData,
  renderRecoveryCardHtml,
} from "@/components/privacy/vaultRecoveryCard";
import { saveVaultCredentialsToPasswordManager } from "@/components/privacy/vaultRecoveryHelpers";
import {
  createAnonymousSession,
  deriveVaultDeviceId,
  type EntropySource,
} from "@/core/finance";

function createEntropy(seedStart: number): EntropySource {
  let cursor = seedStart;
  return {
    nextBytes(length: number): Uint8Array {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) {
        cursor = (cursor * 37 + 23) & 0xff;
        out[i] = cursor;
      }
      return out;
    },
  };
}

function buildState(params: {
  deviceId: string;
  vaultVersion: number;
  syncedVaultDeviceId?: string;
}): StoredAppState {
  return {
    version: 1,
    deviceId: params.deviceId,
    vaultVersion: params.vaultVersion,
    syncedVaultDeviceId: params.syncedVaultDeviceId,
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
    netWorthSnapshots: [],
    fireSettings: {
      annualExpense: "360000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Faz 12B — v8 -> v0 Yeni Anahtar Gecisi Cakisma Duzeltmesi", () => {
  it("eski localStorage (syncedVaultDeviceId yok) ile v8 -> v0 yeni anahtar gecisinde 409'u v0 ile otomatik cozer", async () => {
    const oldSession = createAnonymousSession(createEntropy(13));
    const newSession = createAnonymousSession(createEntropy(71));
    const newVaultId = deriveVaultDeviceId(newSession.recoveryCode);
    const stateV8 = buildState({ deviceId: oldSession.deviceId, vaultVersion: 8 });

    const seenExpectedVersions: number[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as {
          deviceId: string;
          expectedVersion: number;
        };
        seenExpectedVersions.push(body.expectedVersion);

        if (body.expectedVersion !== 0) {
          return new Response(
            JSON.stringify({
              error: "VAULT_VERSION_CONFLICT",
              currentVersion: 0,
              expectedVersion: body.expectedVersion,
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }

        return new Response(
          JSON.stringify({ stored: true, vaultVersion: 1, zeroKnowledgeVerified: true }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const res = await encryptAndSyncVault({
      state: stateV8,
      recoveryCode: newSession.recoveryCode,
    });

    expect(seenExpectedVersions).toEqual([8, 0]);
    expect(res.synced).toBe(true);
    expect(res.vaultVersion).toBe(1);
    expect(res.vaultDeviceId).toBe(newVaultId);
    expect(res.migratedFromVersion).toBe(8);
    expect(res.message).toContain("v8 → v1");
  });

  it("syncedVaultDeviceId biliniyorsa yeni anahtara geciste ilk istekte dogrudan expectedVersion: 0 gonderir", async () => {
    const oldSession = createAnonymousSession(createEntropy(21));
    const newSession = createAnonymousSession(createEntropy(99));
    const oldVaultId = deriveVaultDeviceId(oldSession.recoveryCode);
    const newVaultId = deriveVaultDeviceId(newSession.recoveryCode);
    const stateV8 = buildState({
      deviceId: oldSession.deviceId,
      vaultVersion: 8,
      syncedVaultDeviceId: oldVaultId,
    });

    const seenExpectedVersions: number[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { expectedVersion: number };
        seenExpectedVersions.push(body.expectedVersion);
        return new Response(
          JSON.stringify({ stored: true, vaultVersion: 1, zeroKnowledgeVerified: true }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const res = await encryptAndSyncVault({
      state: stateV8,
      recoveryCode: newSession.recoveryCode,
    });

    expect(seenExpectedVersions).toEqual([0]);
    expect(res.synced).toBe(true);
    expect(res.vaultVersion).toBe(1);
    expect(res.vaultDeviceId).toBe(newVaultId);
    expect(res.migratedFromVersion).toBe(8);
  });

  it("hedef anahtar sunucuda zaten v3 ise cakismayi asla ezmez ve VaultSyncConflictError firlatir", async () => {
    const oldSession = createAnonymousSession(createEntropy(31));
    const existingOtherKey = createAnonymousSession(createEntropy(55));
    const stateV8 = buildState({
      deviceId: oldSession.deviceId,
      vaultVersion: 8,
      syncedVaultDeviceId: deriveVaultDeviceId(oldSession.recoveryCode),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            error: "VAULT_VERSION_CONFLICT",
            currentVersion: 3,
            expectedVersion: 0,
            message: "Sunucuda v3 kasa mevcut.",
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await expect(
      encryptAndSyncVault({
        state: stateV8,
        recoveryCode: existingOtherKey.recoveryCode,
      }),
    ).rejects.toBeInstanceOf(VaultSyncConflictError);
  });

  it("VaultConflictBanner sunucu v0 iken Yeni Kasayi v1 Olarak Baslat dugmesini gosterir", () => {
    const html = renderToStaticMarkup(
      React.createElement(VaultConflictBanner, {
        conflict: { currentVersion: 0, expectedVersion: 8, message: "Çakışma" },
        busy: false,
        merging: false,
        onRefreshFromServer: () => {},
        onMergeAndSync: () => {},
        onStartFreshVault: () => {},
      }),
    );
    expect(html).toContain("Yeni Kasayı v1 Olarak Başlat");
    expect(html).not.toContain("Sunucudan Yenile");
  });
});

describe("Faz 12B — Tek Tikla Kasa Kurtarma Karti", () => {
  it("gecerli anahtarla cevrimdisi, script-siz ve parolasiz kurtarma karti HTML uretir", () => {
    const session = createAnonymousSession(createEntropy(47));
    const card = buildRecoveryCardData({
      recoveryCode: session.recoveryCode.toLowerCase(),
      vaultVersion: 4,
      hasPassphrase: true,
      createdAt: new Date("2026-12-05T10:30:00Z"),
    });

    expect(card.recoveryCode).toBe(session.recoveryCode);
    expect(card.vaultDeviceId).toBe(deriveVaultDeviceId(session.recoveryCode));
    expect(card.vaultVersion).toBe(4);
    expect(card.hasPassphrase).toBe(true);

    const html = renderRecoveryCardHtml(card);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain(session.recoveryCode);
    expect(html).toContain(card.vaultDeviceId);
    expect(html).toContain("güvenlik gereği karta yazılmaz");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("http://");
    expect(html).not.toContain("https://");
  });

  it("gecersiz kasa anahtari ile kurtarma karti uretimini reddeder", () => {
    expect(() =>
      buildRecoveryCardData({
        recoveryCode: "GECERSIZ",
        vaultVersion: 1,
        hasPassphrase: false,
      }),
    ).toThrow("XXXX-XXXX-XXXX-XXXX");
  });
});

describe("Faz 12B — Parola Zehirlenmesine Karsi Korumali Form ve Sifre Yoneticisi", () => {
  it("VaultCredentialsForm gizli otomatik doldurmayi engeller ve ek parola aktifken uyari rozeti gosterir", () => {
    const htmlEmptyPass = renderToStaticMarkup(
      React.createElement(VaultCredentialsForm, {
        recoveryCode: "",
        passphrase: "",
        showPassphrase: false,
        isFreshGeneratedKey: false,
        copied: false,
        busyAction: null,
        onRecoveryCodeChange: () => {},
        onPassphraseChange: () => {},
        onToggleShowPassphrase: () => {},
        onGenerateCode: () => {},
        onCopyCode: () => {},
        onSubmitSync: () => {},
        onDownloadEncryptedBackup: () => {},
        onOpenRecoveryCard: () => {},
      }),
    );

    expect(htmlEmptyPass).toContain("<form");
    expect(htmlEmptyPass).toContain('autoComplete="off"');
    expect(htmlEmptyPass).toContain('data-lpignore="true"');
    expect(htmlEmptyPass).not.toContain('name="username"');
    expect(htmlEmptyPass).not.toContain('name="password"');
    expect(htmlEmptyPass).not.toContain('autoComplete="current-password"');
    expect(htmlEmptyPass).not.toContain("Ek parola aktif");
    expect(htmlEmptyPass).toContain('type="submit"');
    expect(htmlEmptyPass).toContain("Kasa Kurtarma Kartı");

    const htmlWithPass = renderToStaticMarkup(
      React.createElement(VaultCredentialsForm, {
        recoveryCode: "ABCD-EFGH-JKMN-PQR2",
        passphrase: "EkParola!2026",
        showPassphrase: false,
        isFreshGeneratedKey: true,
        copied: false,
        busyAction: null,
        onRecoveryCodeChange: () => {},
        onPassphraseChange: () => {},
        onToggleShowPassphrase: () => {},
        onGenerateCode: () => {},
        onCopyCode: () => {},
        onSubmitSync: () => {},
        onDownloadEncryptedBackup: () => {},
        onOpenRecoveryCard: () => {},
      }),
    );
    expect(htmlWithPass).toContain("Ek parola aktif — diğer cihazda da aynı parolayı girmelisiniz");
  });

  it("saveVaultCredentialsToPasswordManager yalnizca ek parola doluyken kaydeder; bosken parola zehirlemesi yapmaz", async () => {
    const stored: Array<{ id: string; password: string }> = [];
    class MockPasswordCredential {
      public readonly id: string;
      public readonly password: string;
      constructor(data: { id: string; password: string }) {
        this.id = data.id;
        this.password = data.password;
      }
    }

    vi.stubGlobal("window", { PasswordCredential: MockPasswordCredential });
    vi.stubGlobal("navigator", {
      credentials: {
        store: vi.fn(async (cred: { id: string; password: string }) => {
          stored.push({ id: cred.id, password: cred.password });
        }),
      },
    });

    const session = createAnonymousSession(createEntropy(88));
    const okWithPass = await saveVaultCredentialsToPasswordManager({
      recoveryCode: session.recoveryCode,
      passphrase: "EkParola!2026",
    });
    const okKeyOnly = await saveVaultCredentialsToPasswordManager({
      recoveryCode: session.recoveryCode,
    });
    const badCode = await saveVaultCredentialsToPasswordManager({
      recoveryCode: "INVALID",
    });

    expect(okWithPass).toBe(true);
    expect(okKeyOnly).toBe(false);
    expect(badCode).toBe(false);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toEqual({ id: session.recoveryCode, password: "EkParola!2026" });
  });
});
