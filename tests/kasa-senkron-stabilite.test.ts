import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as postVault } from "@/app/api/vault/route";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { fetchAndDecryptVault } from "@/components/privacy/vaultClient";
import {
  SESSION_VAULT_KEY_STORAGE,
  clearSessionVaultKey,
  readSessionVaultKey,
  resolveVaultFingerprint,
  saveVaultCredentialsToPasswordManager,
  writeSessionVaultKey,
} from "@/components/privacy/vaultRecoveryHelpers";
import { exportEncryptedVaultBackup, type Argon2idParams } from "@/core/crypto";
import * as dbModule from "@/core/db";
import { listEncryptedVaultRecords, type SqlExecutor } from "@/core/db";
import { createAnonymousSession, deriveVaultDeviceId, type EntropySource } from "@/core/finance";
import { deriveVaultAuthProof } from "@/core/finance/anonymousSession";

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
        cursor = (cursor * 41 + 19) & 0xff;
        out[i] = cursor;
      }
      return out;
    },
  };
}

function buildState(deviceId: string, syncedVaultDeviceId?: string): StoredAppState {
  return {
    version: 1,
    deviceId,
    vaultVersion: 3,
    syncedVaultDeviceId,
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
    cashflows: [
      {
        id: "cf-1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "85000.00",
        currency: "TRY",
        flowDate: "2026-11-01",
      },
    ],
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

describe("Kasa Senkron Stabilite — Parola Zehirlenmesi, LIMIT 1, Cache-Buster ve Kasa Izi", () => {
  it("ek parola bosken sifre yoneticisi parola zehirlemesi yapmaz", async () => {
    const storeSpy = vi.fn();
    class MockPasswordCredential {
      constructor(public readonly data: { id: string; password: string }) {}
    }
    vi.stubGlobal("window", { PasswordCredential: MockPasswordCredential });
    vi.stubGlobal("navigator", { credentials: { store: storeSpy } });

    const session = createAnonymousSession(createEntropy(7));
    const resEmpty = await saveVaultCredentialsToPasswordManager({
      recoveryCode: session.recoveryCode,
      passphrase: "",
    });
    const resSpaces = await saveVaultCredentialsToPasswordManager({
      recoveryCode: session.recoveryCode,
      passphrase: "   ",
    });

    expect(resEmpty).toBe(false);
    expect(resSpaces).toBe(false);
    expect(storeSpy).not.toHaveBeenCalled();
  });

  it("listEncryptedVaultRecords (recordType='full_vault') yalnizca en guncel tek satiri (LIMIT 1) sorgular", async () => {
    const seenSql: string[] = [];
    const mockExec: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      seenSql.push(sql);
      return { rows: [] as T[], rowCount: 0 };
    };

    const session = createAnonymousSession(createEntropy(15));
    await listEncryptedVaultRecords(mockExec, session.deviceId, "full_vault");
    await listEncryptedVaultRecords(mockExec, session.deviceId);

    expect(seenSql[0]).toMatch(/ORDER BY vault_version DESC, updated_at DESC\s+LIMIT 1/i);
    expect(seenSql[1]).not.toMatch(/LIMIT 1/i);
  });

  it("POST /api/vault yaniti Cache-Control: no-store, no-cache, must-revalidate basligi tasir", async () => {
    const session = createAnonymousSession(createEntropy(27));
    const state = buildState(session.deviceId);
    const { backup } = await exportEncryptedVaultBackup({
      deviceId: session.deviceId,
      recoveryCode: session.recoveryCode,
      payload: state,
      kdfParams: FAST_KDF,
    });

    const mockExec: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      if (/SELECT\s+COALESCE\(MAX\(vault_version\)/i.test(sql)) {
        return { rows: [{ current_version: 0 } as unknown as T], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 1 };
    };

    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({
      configured: true,
      provider: "neon-postgres",
    });
    vi.spyOn(dbModule, "createNeonHttpExecutor").mockReturnValue(mockExec);

    const req = new Request("http://localhost:3000/api/vault", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Vault-Proof": deriveVaultAuthProof(session.recoveryCode),
      },
      body: JSON.stringify({
        deviceId: session.deviceId,
        envelope: backup.envelope,
        expectedVersion: 0,
      }),
    });
    const res = await postVault(req);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store, no-cache, must-revalidate");
  });

  it("fetchAndDecryptVault no-store + cache-buster kullanir, bos kayitta ve sifre cozme hatasinda Kasa Izi mesajini doner", async () => {
    const session = createAnonymousSession(createEntropy(53));
    const derivedId = deriveVaultDeviceId(session.recoveryCode);
    const expectedTag = `#${derivedId.slice(0, 4).toUpperCase()}`;
    const state = buildState(derivedId, derivedId);

    const { backup } = await exportEncryptedVaultBackup({
      deviceId: derivedId,
      recoveryCode: session.recoveryCode,
      passphrase: "DogruEkParola2026!",
      payload: state,
      kdfParams: FAST_KDF,
    });

    const capturedCalls: Array<{ url: string; cache?: RequestCache }> = [];
    let mode: "empty" | "encrypted" = "empty";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        capturedCalls.push({ url, cache: init?.cache });

        if (mode === "empty") {
          return new Response(JSON.stringify({ deviceId: derivedId, records: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        const env = backup.envelope;
        return new Response(
          JSON.stringify({
            deviceId: derivedId,
            records: [
              {
                device_id: derivedId,
                record_type: env.recordType,
                envelope_version: env.v,
                alg: env.alg,
                kdf: env.kdf,
                pq_kem: env.pqKem,
                ciphertext: env.ciphertext,
                auth_tag: env.authTag,
                iv: env.iv,
                salt: env.salt,
                key_version: env.keyVersion,
                vault_version: 4,
                kdf_params_json: JSON.stringify(env.kdfParams),
                pq_kem_meta_json: JSON.stringify(env.pqKemMeta),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await expect(
      fetchAndDecryptVault({ recoveryCode: session.recoveryCode }),
    ).rejects.toThrow(
      `Kasa ${expectedTag} için sunucuda henüz kayıt yok. Önce diğer cihazda bu anahtarla 'Kasayı Şifrele & Senkronize Et' düğmesine basın.`,
    );

    expect(capturedCalls[0]?.cache).toBe("no-store");
    expect(capturedCalls[0]?.url).toMatch(
      new RegExp(`^/api/vault\\?deviceId=${derivedId}&t=\\d+$`),
    );

    mode = "encrypted";
    await expect(
      fetchAndDecryptVault({
        recoveryCode: session.recoveryCode,
        passphrase: "YanlisParola!",
      }),
    ).rejects.toThrow(
      `Kasa ${expectedTag} bulundu (v4) ancak açılamadı. Ek Kasa Parolası diğer cihazdakiyle birebir aynı olmalıdır (diğer cihazda ek parola koymadıysanız bu alanı tamamen boş bırakın).`,
    );

    const restored = await fetchAndDecryptVault({
      recoveryCode: session.recoveryCode,
      passphrase: "DogruEkParola2026!",
    });
    expect(restored.vaultVersion).toBe(4);
    expect(restored.holdings[0]?.symbol).toBe("THYAO.IS");
  });

  it("sessionStorage kasa anahtari kaliciligi ve gorsel Kasa Izi dogru calisir", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });

    const session = createAnonymousSession(createEntropy(63));
    const derivedId = deriveVaultDeviceId(session.recoveryCode);
    const expectedTag = `#${derivedId.slice(0, 4).toUpperCase()}`;

    writeSessionVaultKey(session.recoveryCode);
    expect(store.get(SESSION_VAULT_KEY_STORAGE)).toBe(session.recoveryCode);
    expect(readSessionVaultKey()).toBe(session.recoveryCode);
    expect(resolveVaultFingerprint({ recoveryCode: session.recoveryCode })).toBe(expectedTag);

    clearSessionVaultKey();
    expect(readSessionVaultKey()).toBe("");

    const html = renderToStaticMarkup(
      React.createElement(PrivacyAndBackupSheet, {
        state: buildState(session.deviceId, derivedId),
        onResetToDemo: () => {},
        onClearAll: () => {},
        onRestoreState: () => {},
      }),
    );
    expect(html).toContain(`Kasa ${expectedTag}`);
    expect(html).toContain("Sürüm");
    expect(html).toContain("v3");
    expect(html).toContain("1</span> varlık");
    expect(html).toContain("1</span> nakit akışı");
  });
});
