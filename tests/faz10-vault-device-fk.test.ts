import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as postVault } from "@/app/api/vault/route";
import { bytesToBase64 } from "@/core/crypto";
import * as dbModule from "@/core/db";
import {
  VaultVersionConflictError,
  insertEncryptedVaultRecord,
  syncEncryptedVaultRecord,
  type SqlExecutor,
  type SqlParam,
} from "@/core/db";

const DEVICE_SYNC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DEVICE_INSERT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VALID_PROOF = "a".repeat(64);
const LEAK_SENTINEL = "postgres://leak-user:leak-pass@db.internal/vault";

function opaque(length: number, fill: number): string {
  return bytesToBase64(new Uint8Array(length).fill(fill));
}

function envelope(recordType: "full_vault" | "portfolio", fill: number) {
  return {
    v: 2 as const,
    alg: "AES-256-GCM" as const,
    kdf: "Argon2id" as const,
    kdfParams: {
      memoryKiB: 16_384,
      iterations: 2,
      parallelism: 1,
      hashLength: 32,
    },
    pqKem: "ML-KEM-768-ready" as const,
    pqKemMeta: { standard: "FIPS-203" as const, encapsulatedKey: null, keyId: null },
    keyVersion: 1,
    recordType,
    iv: opaque(12, fill),
    salt: opaque(16, fill + 1),
    ciphertext: opaque(8, fill + 2),
    authTag: opaque(16, fill + 3),
  };
}

function fkError(): Error & { code: string } {
  const error = new Error(LEAK_SENTINEL) as Error & { code: string };
  error.code = "23503";
  return error;
}

function createFkExecutor() {
  const devices = new Set<string>();
  const versions = new Map<string, number>();
  const calls: Array<{ sql: string; params: ReadonlyArray<SqlParam> }> = [];

  const executor: SqlExecutor = async <T extends Record<string, unknown>>(
    sql: string,
    params: ReadonlyArray<SqlParam> = [],
  ) => {
    calls.push({ sql, params });
    if (/INSERT\s+INTO\s+devices\b/i.test(sql)) {
      devices.add(String(params[0]));
      return { rows: [] as T[], rowCount: 1 };
    }
    if (/SELECT\s+COALESCE\(MAX\(vault_version\)/i.test(sql)) {
      const key = `${String(params[0])}:${String(params[1])}`;
      return {
        rows: [{ current_version: versions.get(key) ?? 0 } as unknown as T],
        rowCount: 1,
      };
    }
    if (/INSERT\s+INTO\s+encrypted_vault_records/i.test(sql)) {
      const deviceId = String(params[0]);
      if (!devices.has(deviceId)) {
        throw fkError();
      }
      const key = `${deviceId}:${String(params[1])}`;
      const next = /vault_version/i.test(sql) ? Number(params[11]) : (versions.get(key) ?? 0) + 1;
      versions.set(key, next);
      return { rows: [] as T[], rowCount: 1 };
    }
    throw new Error("beklenmeyen sorgu");
  };

  return { executor, devices, calls };
}

function assertDevicePlaceholder(
  calls: Array<{ sql: string; params: ReadonlyArray<SqlParam> }>,
  deviceId: string,
): void {
  const deviceCalls = calls.filter((call) => /INSERT\s+INTO\s+devices\b/i.test(call.sql));
  expect(deviceCalls.length).toBeGreaterThan(0);
  for (const call of deviceCalls) {
    expect(call.sql).not.toMatch(/\bWITH\b/i);
    expect(call.sql).not.toMatch(/encrypted_vault_records/i);
    expect(call.sql).toMatch(/ON CONFLICT \(id\) DO UPDATE SET last_seen_at = NOW\(\)/);
    expect(call.params).toEqual([deviceId, `zk-device:${deviceId}`]);
  }
  const serialized = JSON.stringify(calls.map((call) => call.params));
  expect(serialized).not.toContain(LEAK_SENTINEL);
  expect(serialized).not.toContain("DATABASE_URL");
  expect(serialized).not.toContain("gizli-parola");
  expect(serialized).not.toContain("ABCD-EFGH-IJKL-MNOP");
}

describe("Faz 10 — encrypted_vault_records.device_id FK (23503)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ilk sync ve insert, cihaz satiri acilmadan FK'ya carpmadan gecer ve yalnizca zk-device yer tutucusu yazar", async () => {
    const syncDb = createFkExecutor();
    const syncEnvelope = envelope("full_vault", 11);

    await expect(
      syncEncryptedVaultRecord(syncDb.executor, {
        deviceId: DEVICE_SYNC,
        envelope: syncEnvelope,
        expectedVersion: 7,
      }),
    ).rejects.toBeInstanceOf(VaultVersionConflictError);
    expect(syncDb.devices.has(DEVICE_SYNC)).toBe(false);
    expect(syncDb.calls.some((call) => /INSERT\s+INTO\s+devices\b/i.test(call.sql))).toBe(false);

    const synced = await syncEncryptedVaultRecord(syncDb.executor, {
      deviceId: DEVICE_SYNC,
      envelope: syncEnvelope,
      expectedVersion: 0,
    });
    expect(synced).toMatchObject({ stored: true, deviceId: DEVICE_SYNC, vaultVersion: 1 });
    expect(syncDb.devices.has(DEVICE_SYNC)).toBe(true);
    assertDevicePlaceholder(syncDb.calls, DEVICE_SYNC);

    const again = await syncEncryptedVaultRecord(syncDb.executor, {
      deviceId: DEVICE_SYNC,
      envelope: envelope("full_vault", 21),
      expectedVersion: 1,
    });
    expect(again.vaultVersion).toBe(2);

    const insertDb = createFkExecutor();
    const inserted = await insertEncryptedVaultRecord(insertDb.executor, {
      deviceId: DEVICE_INSERT,
      envelope: envelope("portfolio", 31),
    });
    expect(inserted).toMatchObject({ stored: true, deviceId: DEVICE_INSERT, recordType: "portfolio" });
    expect(insertDb.devices.has(DEVICE_INSERT)).toBe(true);
    assertDevicePlaceholder(insertDb.calls, DEVICE_INSERT);
    expect(insertDb.calls[0]?.sql).toMatch(/INSERT\s+INTO\s+devices\b/i);
    expect(insertDb.calls[1]?.sql).toMatch(/INSERT\s+INTO\s+encrypted_vault_records/i);
  });

  it("500 yaniti sakin JSON kalir; log yalnizca hata adi ve kodunu tasir", async () => {
    const vaultEnvelope = envelope("full_vault", 41);
    vi.spyOn(dbModule, "getDatabaseStatus").mockReturnValue({
      configured: true,
      provider: "neon-postgres",
    });
    const failing: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      if (/SELECT\s+recovery_code_hash\s+FROM\s+devices/i.test(sql)) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (/SELECT\s+COALESCE\(MAX\(vault_version\)/i.test(sql)) {
        return { rows: [{ current_version: 0 } as unknown as T], rowCount: 1 };
      }
      throw fkError();
    };
    vi.spyOn(dbModule, "createNeonHttpExecutor").mockReturnValue(failing);
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await postVault(
      new Request("http://localhost:3000/api/vault", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Vault-Proof": VALID_PROOF,
        },
        body: JSON.stringify({
          deviceId: DEVICE_SYNC,
          envelope: vaultEnvelope,
          expectedVersion: 0,
        }),
      }),
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: "VAULT_PERSISTENCE_FAILED",
      message: "Sifreli kasa kaydi veritabanina yazilamadi.",
    });
    const logged = logSpy.mock.calls.flat().map((part) => String(part)).join(" ");
    expect(logged).toContain("VAULT_PERSISTENCE_FAILED");
    expect(logged).toContain("23503");
    expect(logged).not.toContain(LEAK_SENTINEL);
    expect(logged).not.toContain(vaultEnvelope.ciphertext);
    expect(logged).not.toContain("DATABASE_URL");
  });
});
