import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import {
  createEncryptedBackupDownload,
  decryptUploadedBackup,
  encryptAndSyncVault,
  fetchAndDecryptVault,
} from "@/components/privacy/vaultClient";
import {
  createAnonymousSession,
  deriveVaultDeviceId,
  isValidDeviceId,
  type EntropySource,
} from "@/core/finance";

function createEntropy(seedStart: number): EntropySource {
  let cursor = seedStart;
  return {
    nextBytes(length: number): Uint8Array {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) {
        cursor = (cursor * 31 + 17) & 0xff;
        out[i] = cursor;
      }
      return out;
    },
  };
}

function buildState(deviceId: string): StoredAppState {
  return {
    version: 1,
    deviceId,
    vaultVersion: 0,
    displayCurrency: "TRY",
    usdTryRate: "36.50",
    holdings: [
      {
        id: "h-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "250",
        marketValueTry: "80000.00",
        costTry: "62500.00",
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

describe("Faz 10 — Tek Kasa Anahtari (deriveVaultDeviceId ve Istemci Akisi)", () => {
  it("deriveVaultDeviceId deterministiktir, normalize eder ve gecerli RFC 4122 v4 UUID uretir", () => {
    const codeA = "ABCD-EFGH-JKMN-PQR2";
    const codeB = "WXYZ-2345-6789-ABCD";

    const idA1 = deriveVaultDeviceId(codeA);
    const idA2 = deriveVaultDeviceId("  abcd efgh jkmn pqr2 ");
    const idA3 = deriveVaultDeviceId("abcdefghjkmnpqr2");
    const idB = deriveVaultDeviceId(codeB);

    expect(isValidDeviceId(idA1)).toBe(true);
    expect(idA1).toBe(idA1.toLowerCase());
    expect(idA2).toBe(idA1);
    expect(idA3).toBe(idA1);
    expect(idB).not.toBe(idA1);
    expect(isValidDeviceId(idB)).toBe(true);

    expect(() => deriveVaultDeviceId("")).toThrow();
    expect(() => deriveVaultDeviceId("INVALID-CODE")).toThrow();
    expect(() => deriveVaultDeviceId("IIII-LLLL-OOOO-UUUU")).toThrow();
    expect(() => deriveVaultDeviceId("ABCD@EFGH-JKLM-NPQR")).toThrow();
  });

  it("encryptAndSyncVault ve fetchAndDecryptVault farkli cihazda sadece recoveryCode ile calisir", async () => {
    const localSessionA = createAnonymousSession(createEntropy(11));
    const recoveryCode = localSessionA.recoveryCode;
    const derivedId = deriveVaultDeviceId(recoveryCode);
    const stateA = buildState(localSessionA.deviceId);
    const passphrase = "TekAnahtarParolasi!2026";

    const inMemoryVault = new Map<string, Record<string, unknown>>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/vault" && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as {
            deviceId: string;
            envelope: Record<string, unknown>;
          };
          inMemoryVault.set(body.deviceId, body.envelope);
          return new Response(
            JSON.stringify({ stored: true, vaultVersion: 1, zeroKnowledgeVerified: true }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.startsWith("/api/vault?deviceId=")) {
          const parsed = new URL(url, "http://localhost:3000");
          const reqDeviceId = parsed.searchParams.get("deviceId") ?? "";
          const env = inMemoryVault.get(reqDeviceId);
          if (!env) {
            return new Response(JSON.stringify({ deviceId: reqDeviceId, records: [] }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          return new Response(
            JSON.stringify({
              deviceId: reqDeviceId,
              records: [
                {
                  device_id: reqDeviceId,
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
                  vault_version: 1,
                  kdf_params_json: JSON.stringify(env.kdfParams),
                  pq_kem_meta_json: JSON.stringify(env.pqKemMeta),
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    const syncRes = await encryptAndSyncVault({
      state: stateA,
      recoveryCode,
      passphrase,
    });
    expect(syncRes.synced).toBe(true);
    expect(inMemoryVault.has(derivedId)).toBe(true);
    expect(inMemoryVault.has(localSessionA.deviceId)).toBe(false);

    // Farkli cihazda deviceId vermeden, kucuk harf + bosluklu anahtarla kasayi ac
    const restored = await fetchAndDecryptVault({
      recoveryCode: recoveryCode.toLowerCase().replace(/-/g, " "),
      passphrase,
    });
    expect(restored.holdings[0]?.symbol).toBe("THYAO.IS");
    expect(restored.holdings[0]?.marketValueTry).toBe("80000.00");
    expect(restored.vaultVersion).toBe(1);

    // Indirilen sifreli JSON yedek icinde de derivedId bulunmali ve tek anahtarla cozulmeli
    const backupJson = await createEncryptedBackupDownload({
      state: stateA,
      recoveryCode,
      passphrase,
    });
    const parsedBackup = JSON.parse(backupJson) as { deviceId?: string };
    expect(parsedBackup.deviceId).toBe(derivedId);

    const fromFile = await decryptUploadedBackup({
      jsonText: backupJson,
      recoveryCode,
      passphrase,
    });
    expect(fromFile.deviceId).toBe(derivedId);
    expect(fromFile.holdings[0]?.costTry).toBe("62500.00");
  });

  it("fetchAndDecryptVault geriye donuk uyumluluk icin verilen eski deviceId parametresini normalize eder", async () => {
    const legacySession = createAnonymousSession(createEntropy(42));
    const state = buildState(legacySession.deviceId);
    let requestedDeviceId = "";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/vault" && init?.method === "POST") {
          return new Response(JSON.stringify({ stored: true, vaultVersion: 1 }), {
            status: 201,
            headers: { "Content-Type": "application/json" },
          });
        }
        const parsed = new URL(url, "http://localhost:3000");
        requestedDeviceId = parsed.searchParams.get("deviceId") ?? "";
        return new Response(JSON.stringify({ deviceId: requestedDeviceId, records: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    await expect(
      fetchAndDecryptVault({
        deviceId: `  ${legacySession.deviceId.toUpperCase()}  `,
        recoveryCode: legacySession.recoveryCode,
      }),
    ).rejects.toThrow("henüz kayıt yok");
    expect(requestedDeviceId).toBe(legacySession.deviceId);
    expect(state.deviceId).toBe(legacySession.deviceId);
  });
});
