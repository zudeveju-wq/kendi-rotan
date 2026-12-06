import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getVault, POST as postVault } from "@/app/api/vault/route";
import { bytesToBase64 } from "@/core/crypto";
import * as dbModule from "@/core/db";
import type { SqlExecutor, SqlParam } from "@/core/db";
import {
  createAnonymousSession,
  deriveVaultAuthProof,
  hashVaultAuthProof,
} from "@/core/finance/anonymousSession";
import { resetRateLimitBucketsForTests } from "@/core/security/rateLimit";

function opaque(length: number, fill: number): string {
  return bytesToBase64(new Uint8Array(length).fill(fill));
}

function makeEnvelope(fill: number) {
  return {
    v: 2 as const,
    alg: "AES-256-GCM" as const,
    kdf: "Argon2id" as const,
    kdfParams: { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 },
    pqKem: "ML-KEM-768-ready" as const,
    pqKemMeta: { standard: "FIPS-203" as const, encapsulatedKey: null, keyId: null },
    keyVersion: 1,
    recordType: "full_vault" as const,
    iv: opaque(12, fill),
    salt: opaque(16, fill + 1),
    ciphertext: opaque(16, fill + 2),
    authTag: opaque(16, fill + 3),
  };
}

function createProtectedVaultExecutor() {
  const devices = new Map<string, string>();
  const versions = new Map<string, number>();

  const executor: SqlExecutor = async <T extends Record<string, unknown>>(
    sql: string,
    params: ReadonlyArray<SqlParam> = [],
  ) => {
    if (/SELECT\s+recovery_code_hash\s+FROM\s+devices/i.test(sql)) {
      const hash = devices.get(String(params[0]));
      return {
        rows: hash ? ([{ recovery_code_hash: hash }] as unknown as T[]) : ([] as T[]),
        rowCount: hash ? 1 : 0,
      };
    }
    if (/INSERT\s+INTO\s+devices\b/i.test(sql)) {
      const id = String(params[0]);
      const nextHash = String(params[1]);
      const existing = devices.get(id);
      if (!existing || existing.startsWith("zk-device:")) {
        devices.set(id, nextHash);
      }
      return { rows: [] as T[], rowCount: 1 };
    }
    if (/SELECT\s+COALESCE\(MAX\(vault_version\)/i.test(sql)) {
      const key = `${String(params[0])}:${String(params[1])}`;
      return { rows: [{ current_version: versions.get(key) ?? 0 } as unknown as T], rowCount: 1 };
    }
    if (/INSERT\s+INTO\s+encrypted_vault_records/i.test(sql)) {
      const key = `${String(params[0])}:${String(params[1])}`;
      versions.set(key, Number(params[11]));
      return { rows: [] as T[], rowCount: 1 };
    }
    if (/FROM\s+encrypted_vault_records/i.test(sql)) {
      return { rows: [] as T[], rowCount: 0 };
    }
    throw new Error(`Beklenmeyen SQL: ${sql}`);
  };

  return { executor, devices };
}

describe("Kasa Sahiplik Kaniti (X-Vault-Proof) ve Hiz Siniri Guvenligi", () => {
  beforeEach(() => {
    resetRateLimitBucketsForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetRateLimitBucketsForTests();
  });

  it("X-Vault-Proof ile baglanan kasaya baskasi kanitsiz veya yanlis kanitla erisemez (HTTP 401)", async () => {
    const owner = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(19) });
    const attacker = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(29) });
    const ownerProof = deriveVaultAuthProof(owner.recoveryCode);
    const attackerProof = deriveVaultAuthProof(attacker.recoveryCode);

    const { executor, devices } = createProtectedVaultExecutor();
    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({ configured: true, provider: "neon-postgres" });
    vi.spyOn(dbModule, "createNeonHttpExecutor").mockReturnValue(executor);

    // 1) Sahibi kasayi olusturur ve proof baglanir
    const createRes = await postVault(
      new Request("http://localhost:3000/api/vault", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Vault-Proof": ownerProof,
          "x-forwarded-for": "198.51.100.10",
        },
        body: JSON.stringify({ deviceId: owner.deviceId, envelope: makeEnvelope(10), expectedVersion: 0 }),
      }),
    );
    expect(createRes.status).toBe(201);
    expect(devices.get(owner.deviceId)).toBe(`proof-v1:${hashVaultAuthProof(ownerProof)}`);

    // 2) Saldirgan deviceId bilse bile kanitsiz GET yapamaz
    const unauthGet = await getVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        headers: { "x-forwarded-for": "198.51.100.11" },
      }),
    );
    expect(unauthGet.status).toBe(401);

    // 3) Saldirgan yanlis X-Vault-Proof ile GET yapamaz
    const wrongGet = await getVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        headers: { "X-Vault-Proof": attackerProof, "x-forwarded-for": "198.51.100.12" },
      }),
    );
    expect(wrongGet.status).toBe(401);

    // 4) Saldirgan yanlis X-Vault-Proof ile POST atip kasayi ezemez
    const wrongPost = await postVault(
      new Request("http://localhost:3000/api/vault", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Vault-Proof": attackerProof,
          "x-forwarded-for": "198.51.100.13",
        },
        body: JSON.stringify({ deviceId: owner.deviceId, envelope: makeEnvelope(30), expectedVersion: 1 }),
      }),
    );
    expect(wrongPost.status).toBe(401);

    // 5) Sahibi dogru X-Vault-Proof ile okuyabilir
    const ownerGet = await getVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        headers: { "X-Vault-Proof": ownerProof, "x-forwarded-for": "198.51.100.14" },
      }),
    );
    expect(ownerGet.status).toBe(200);
  });

  it("512 KB uzerindeki POST /api/vault istegini HTTP 413 ile reddeder", async () => {
    const owner = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(41) });
    const hugeBody = "x".repeat(525_000);
    const res = await postVault(
      new Request("http://localhost:3000/api/vault", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Vault-Proof": deriveVaultAuthProof(owner.recoveryCode),
          "x-forwarded-for": "198.51.100.20",
        },
        body: hugeBody,
      }),
    );
    expect(res.status).toBe(413);
    const data = (await res.json()) as { error?: string };
    expect(data.error).toBe("PAYLOAD_TOO_LARGE");
  });

  it("ayni IP'den asiri GET /api/vault denemelerini HTTP 429 ile sinirlar", async () => {
    const owner = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(51) });
    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({ configured: false, provider: "neon-postgres" });

    let lastStatus = 0;
    for (let i = 0; i < 61; i += 1) {
      const res = await getVault(
        new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
          headers: { "x-forwarded-for": "198.51.100.99" },
        }),
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
