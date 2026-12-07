import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getDailyChanges } from "@/app/api/market-prices/daily-changes/route";
import { GET as getFxRate } from "@/app/api/market-prices/fx-rate/route";
import { GET as getHistory } from "@/app/api/market-prices/history/route";
import { GET as getLookup } from "@/app/api/market-prices/lookup/route";
import { GET as getMarketPrices } from "@/app/api/market-prices/route";
import { GET as getSearch } from "@/app/api/market-prices/search/route";
import { DELETE as deleteVault, POST as postVault } from "@/app/api/vault/route";
import {
  clearDeviceVaultKey,
  provisionDeviceVaultKeyFromCredentials,
} from "@/components/privacy/vaultDeviceKeyStore";
import {
  VAULT_OUTBOX_STORAGE_KEY,
  enqueueVaultSyncItem,
  flushQueuedVaultSync,
  readVaultOutbox,
  type StorageLike,
} from "@/components/privacy/vaultOfflineQueue";
import { bytesToBase64, type Argon2idParams } from "@/core/crypto";
import * as dbModule from "@/core/db";
import type { SqlExecutor, SqlParam } from "@/core/db";
import {
  createAnonymousSession,
  deriveVaultAuthProof,
  deriveVaultDeviceId,
  hashVaultAuthProof,
} from "@/core/finance/anonymousSession";
import { extractClientIp, resetRateLimitBucketsForTests } from "@/core/security/rateLimit";

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const opaque = (len: number, fill: number) => bytesToBase64(new Uint8Array(len).fill(fill));

function makeEnvelope(fill: number) {
  return {
    v: 2 as const,
    alg: "AES-256-GCM" as const,
    kdf: "Argon2id" as const,
    kdfParams: FAST_KDF,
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

function createVaultDbMock() {
  const devices = new Map<string, string>();
  const records = new Map<string, number>();
  const executor: SqlExecutor = async <T extends Record<string, unknown>>(
    sql: string,
    params: ReadonlyArray<SqlParam> = [],
  ) => {
    const id = String(params[0] ?? "");
    if (/SELECT\s+recovery_code_hash\s+FROM\s+devices/i.test(sql)) {
      const hash = devices.get(id);
      return { rows: hash ? ([{ recovery_code_hash: hash }] as unknown as T[]) : ([] as T[]), rowCount: hash ? 1 : 0 };
    }
    if (/INSERT\s+INTO\s+devices\b/i.test(sql)) {
      const existing = devices.get(id);
      if (!existing || existing.startsWith("zk-device:")) devices.set(id, String(params[1]));
      return { rows: [] as T[], rowCount: 1 };
    }
    if (/SELECT\s+COALESCE\(MAX\(vault_version\)/i.test(sql)) {
      return { rows: [{ current_version: records.get(id) ?? 0 } as unknown as T], rowCount: 1 };
    }
    if (/INSERT\s+INTO\s+encrypted_vault_records/i.test(sql)) {
      records.set(id, (records.get(id) ?? 0) + 1);
      return { rows: [] as T[], rowCount: 1 };
    }
    if (/DELETE\s+FROM\s+encrypted_vault_records/i.test(sql)) {
      const count = records.get(id) ?? 0;
      records.delete(id);
      return { rows: [] as T[], rowCount: count };
    }
    if (/DELETE\s+FROM\s+devices/i.test(sql)) {
      return { rows: [] as T[], rowCount: devices.delete(id) ? 1 : 0 };
    }
    throw new Error(`Beklenmeyen SQL: ${sql}`);
  };
  return { executor, devices, records };
}

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
}

describe("1 & 2) DELETE /api/vault ve POST /api/vault Zorunlu X-Vault-Proof", () => {
  beforeEach(() => resetRateLimitBucketsForTests());
  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitBucketsForTests();
    await clearDeviceVaultKey();
  });

  it("POST /api/vault kanitsiz veya gecersiz X-Vault-Proof ile fail-closed 401 doner ve zk-device kaydi acmaz", async () => {
    const owner = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(13) });
    const db = createVaultDbMock();
    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({ configured: true, provider: "neon-postgres" });
    vi.spyOn(dbModule, "createNeonHttpExecutor").mockReturnValue(db.executor);

    const noProofRes = await postVault(
      new Request("http://localhost:3000/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.1" },
        body: JSON.stringify({ deviceId: owner.deviceId, envelope: makeEnvelope(3), expectedVersion: 0 }),
      }),
    );
    expect(noProofRes.status).toBe(401);
    expect((await noProofRes.json()).error).toBe("UNAUTHORIZED_VAULT_ACCESS");
    expect(db.devices.size).toBe(0);

    const badProofRes = await postVault(
      new Request("http://localhost:3000/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Vault-Proof": "bad-hex", "x-forwarded-for": "198.51.100.2" },
        body: JSON.stringify({ deviceId: owner.deviceId, envelope: makeEnvelope(4), expectedVersion: 0 }),
      }),
    );
    expect(badProofRes.status).toBe(401);
    expect(db.devices.size).toBe(0);
  });

  it("DELETE /api/vault: 400 gecersiz UUID, 401 kanitsiz/yanlis kanit, 200 yetkili + idempotent 0 kayit, 429 hiz siniri", async () => {
    const owner = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(21) });
    const other = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(22) });
    const ownerProof = deriveVaultAuthProof(owner.recoveryCode);
    const otherProof = deriveVaultAuthProof(other.recoveryCode);

    const db = createVaultDbMock();
    db.devices.set(owner.deviceId, `proof-v1:${hashVaultAuthProof(ownerProof)}`);
    db.records.set(owner.deviceId, 2);
    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({ configured: true, provider: "neon-postgres" });
    vi.spyOn(dbModule, "createNeonHttpExecutor").mockReturnValue(db.executor);

    const badUuid = await deleteVault(
      new Request("http://localhost:3000/api/vault?deviceId=invalid-id", {
        method: "DELETE",
        headers: { "X-Vault-Proof": ownerProof, "x-forwarded-for": "198.51.100.30" },
      }),
    );
    expect(badUuid.status).toBe(400);
    expect((await badUuid.json()).error).toBe("INVALID_DEVICE_ID");

    const noProof = await deleteVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        method: "DELETE",
        headers: { "x-forwarded-for": "198.51.100.31" },
      }),
    );
    expect(noProof.status).toBe(401);
    expect(db.records.get(owner.deviceId)).toBe(2);

    const wrongProof = await deleteVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        method: "DELETE",
        headers: { "X-Vault-Proof": otherProof, "x-forwarded-for": "198.51.100.32" },
      }),
    );
    expect(wrongProof.status).toBe(401);
    expect(db.records.get(owner.deviceId)).toBe(2);

    const okDel = await deleteVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        method: "DELETE",
        headers: { "X-Vault-Proof": ownerProof, "x-forwarded-for": "198.51.100.33" },
      }),
    );
    expect(okDel.status).toBe(200);
    expect(okDel.headers.get("cache-control")).toContain("no-store");
    expect(await okDel.json()).toEqual({ deleted: true, deviceId: owner.deviceId, deletedRecords: 2 });
    expect(db.devices.has(owner.deviceId)).toBe(false);

    const idemDel = await deleteVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        method: "DELETE",
        headers: { "X-Vault-Proof": ownerProof, "x-forwarded-for": "198.51.100.34" },
      }),
    );
    expect(idemDel.status).toBe(200);
    expect(await idemDel.json()).toEqual({ deleted: true, deviceId: owner.deviceId, deletedRecords: 0 });

    let rateRes: Response | null = null;
    for (let i = 0; i < 61; i += 1) {
      rateRes = await deleteVault(
        new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
          method: "DELETE",
          headers: { "X-Vault-Proof": ownerProof, "x-forwarded-for": "198.51.100.99" },
        }),
      );
    }
    expect(rateRes?.status).toBe(429);
    expect(Number(rateRes?.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(rateRes?.headers.get("cache-control")).toContain("no-store");

    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({ configured: false, provider: "neon-postgres" });
    const noDbDel = await deleteVault(
      new Request(`http://localhost:3000/api/vault?deviceId=${owner.deviceId}`, {
        method: "DELETE",
        headers: { "X-Vault-Proof": ownerProof, "x-forwarded-for": "198.51.100.35" },
      }),
    );
    expect(noDbDel.status).toBe(503);
    expect(noDbDel.headers.get("cache-control")).toContain("no-store");
  });
});

describe("3) extractClientIp Onceligi ve Piyasa Uclari Hiz Siniri (429 + Retry-After)", () => {
  beforeEach(() => resetRateLimitBucketsForTests());
  afterEach(() => {
    vi.restoreAllMocks();
    resetRateLimitBucketsForTests();
  });

  it("extractClientIp x-vercel-forwarded-for > cf-connecting-ip > x-real-ip > x-forwarded-for onceligini uygular", () => {
    expect(
      extractClientIp(
        new Request("https://kendirotan.app/api/market-prices", {
          headers: {
            "x-forwarded-for": "198.51.100.250",
            "x-real-ip": "198.51.100.200",
            "cf-connecting-ip": "198.51.100.150",
            "x-vercel-forwarded-for": "203.0.113.42, 10.0.0.1",
          },
        }),
      ),
    ).toBe("203.0.113.42");

    expect(
      extractClientIp(
        new Request("https://kendirotan.app/api/market-prices", {
          headers: { "x-forwarded-for": "198.51.100.250", "cf-connecting-ip": "203.0.113.77" },
        }),
      ),
    ).toBe("203.0.113.77");

    expect(
      extractClientIp(
        new Request("https://kendirotan.app/api/market-prices", {
          headers: { "x-forwarded-for": "198.51.100.250", "x-real-ip": "203.0.113.88" },
        }),
      ),
    ).toBe("203.0.113.88");

    expect(
      extractClientIp(
        new Request("https://kendirotan.app/api/market-prices", {
          headers: { "x-vercel-forwarded-for": "spoofed-text", "x-forwarded-for": "invalid, 203.0.113.99" },
        }),
      ),
    ).toBe("203.0.113.99");
  });

  it("tum 6 piyasa API ucunda hiz siniri asiminda HTTP 429, Retry-After ve no-store doner", async () => {
    const cases: Array<{ name: string; limit: number; call: () => Promise<Response> }> = [
      {
        name: "market-prices lookup",
        limit: 30,
        call: () => getMarketPrices(new Request("http://localhost/api/market-prices?symbol=BAD!&market=INVALID", { headers: { "x-vercel-forwarded-for": "203.0.113.10" } })),
      },
      {
        name: "market-prices catalog",
        limit: 60,
        call: () => getMarketPrices(new Request("http://localhost/api/market-prices", { headers: { "x-vercel-forwarded-for": "203.0.113.11" } })),
      },
      {
        name: "market-prices/lookup",
        limit: 30,
        call: () => getLookup(new Request("http://localhost/api/market-prices/lookup?symbol=BAD!&market=INVALID", { headers: { "x-vercel-forwarded-for": "203.0.113.12" } })),
      },
      {
        name: "market-prices/daily-changes",
        limit: 20,
        call: () => getDailyChanges(new Request("http://localhost/api/market-prices/daily-changes", { headers: { "x-vercel-forwarded-for": "203.0.113.13" } })),
      },
      {
        name: "market-prices/search",
        limit: 60,
        call: () => getSearch(new Request("http://localhost/api/market-prices/search?q=", { headers: { "x-vercel-forwarded-for": "203.0.113.14" } })),
      },
      {
        name: "market-prices/history",
        limit: 30,
        call: () => getHistory(new Request("http://localhost/api/market-prices/history?symbol=BTC&market=INVALID", { headers: { "x-vercel-forwarded-for": "203.0.113.15" } })),
      },
      {
        name: "market-prices/fx-rate",
        limit: 30,
        call: () => getFxRate(new Request("http://localhost/api/market-prices/fx-rate?date=invalid", { headers: { "x-vercel-forwarded-for": "203.0.113.16" } })),
      },
    ];

    for (const c of cases) {
      let lastRes: Response | null = null;
      for (let i = 0; i <= c.limit; i += 1) {
        lastRes = await c.call();
      }
      expect(lastRes?.status, c.name).toBe(429);
      expect(Number(lastRes?.headers.get("retry-after")), c.name).toBeGreaterThanOrEqual(1);
      expect(lastRes?.headers.get("cache-control"), c.name).toContain("no-store");
    }
  });
});

describe("4) vaultOfflineQueue localStorage'a authProof Yazmaz ve Eski Kaydi Temizler", () => {
  afterEach(async () => {
    await clearDeviceVaultKey();
  });

  it("enqueueVaultSyncItem authProof'u localStorage'a yazmaz; flushQueuedVaultSync kaniti IndexedDB/cagirandan alir", async () => {
    const mem = createMemoryStorage();
    const session = createAnonymousSession({ nextBytes: (n) => new Uint8Array(n).fill(33) });
    const vaultId = deriveVaultDeviceId(session.recoveryCode);
    const proof = deriveVaultAuthProof(session.recoveryCode);
    const env = makeEnvelope(5);

    enqueueVaultSyncItem({ deviceId: vaultId, envelope: env, expectedVersion: 1, authProof: proof }, mem);
    const raw = mem.getItem(VAULT_OUTBOX_STORAGE_KEY) ?? "";
    expect(raw).not.toContain("authProof");
    expect(raw).not.toContain(proof);

    // Eski surumden kalan authProof alanli kayit okunurken temizlenir
    mem.setItem(VAULT_OUTBOX_STORAGE_KEY, JSON.stringify([{ ...readVaultOutbox(mem)[0]!, authProof: proof }]));
    const cleaned = readVaultOutbox(mem);
    expect(cleaned).toHaveLength(1);
    expect("authProof" in cleaned[0]!).toBe(false);
    expect(mem.getItem(VAULT_OUTBOX_STORAGE_KEY) ?? "").not.toContain(proof);

    await provisionDeviceVaultKeyFromCredentials({
      vaultId,
      recoveryCode: session.recoveryCode,
      kdfParams: FAST_KDF,
    });

    let sentProof: string | null = null;
    const res = await flushQueuedVaultSync({
      storage: mem,
      isOnline: true,
      fetchImpl: (async (_url, init) => {
        sentProof = new Headers(init?.headers).get("x-vault-proof");
        return new Response(JSON.stringify({ stored: true, vaultVersion: 2 }), { status: 201 });
      }) as typeof fetch,
    });
    expect(res.status).toBe("synced");
    expect(sentProof).toBe(proof);
  });
});
