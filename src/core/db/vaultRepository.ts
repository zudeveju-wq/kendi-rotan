import {
  assertZeroKnowledgeVaultPayload,
  type PqKemMode,
  type VaultRecordType,
} from "@/core/crypto";
import type { SqlExecutor } from "./index";

export interface EncryptedVaultRecordRow {
  id: string;
  device_id: string;
  record_type: VaultRecordType;
  envelope_version: number;
  alg: "AES-256-GCM";
  kdf: "Argon2id";
  pq_kem: PqKemMode;
  ciphertext: string;
  auth_tag: string;
  iv: string;
  salt: string;
  key_version: number;
  vault_version: number;
  kdf_params_json: string;
  pq_kem_meta_json: string;
  updated_at: string;
}

export class VaultVersionConflictError extends Error {
  public readonly code = "VAULT_VERSION_CONFLICT" as const;
  public readonly deviceId: string;
  public readonly recordType: VaultRecordType;
  public readonly currentVersion: number;
  public readonly expectedVersion: number;

  constructor(params: {
    deviceId: string;
    recordType: VaultRecordType;
    currentVersion: number;
    expectedVersion: number;
  }) {
    super(
      `Kasa surum cakismasi: sunucuda surum ${params.currentVersion} mevcut, istemci surum ${params.expectedVersion} ile yazmaya calisti.`,
    );
    this.name = "VaultVersionConflictError";
    this.deviceId = params.deviceId;
    this.recordType = params.recordType;
    this.currentVersion = params.currentVersion;
    this.expectedVersion = params.expectedVersion;
  }
}

export interface SyncVaultRecordResult {
  stored: true;
  deviceId: string;
  recordType: VaultRecordType;
  keyVersion: number;
  vaultVersion: number;
}

function anonymousDevicePlaceholder(deviceId: string): string {
  return `zk-device:${deviceId}`;
}

/**
 * Canli Neon FK (encrypted_vault_records.device_id -> devices.id) icin
 * anonim cihaz satirini ayri, idempotent bir sorguyla garanti eder.
 * CTE icinde parent+child yazmak Postgres'te FK gorunurluk hatasina yol acar.
 * recovery_code_hash yalnizca zk-device:<uuid> yer tutucusudur; kurtarma kodu yoktur.
 */
async function ensureAnonymousDevice(executor: SqlExecutor, deviceId: string): Promise<void> {
  await executor(
    `INSERT INTO devices (id, recovery_code_hash, last_seen_at) VALUES ($1::uuid, $2, NOW()) ON CONFLICT (id) DO UPDATE SET last_seen_at = NOW()`,
    [deviceId, anonymousDevicePlaceholder(deviceId)],
  );
}

/**
 * Zero-Knowledge sifreli kasa kaydini Neon Postgres'e parametreli SQL ile yazar.
 * Yazma oncesi Poka-Yoke bekcisiyle duz metin finansal alan olmadigini garanti eder.
 */
export async function insertEncryptedVaultRecord(
  executor: SqlExecutor,
  rawPayload: unknown,
): Promise<{ stored: true; deviceId: string; recordType: VaultRecordType; keyVersion: number }> {
  const verified = assertZeroKnowledgeVaultPayload(rawPayload);
  const { deviceId, envelope } = verified;

  await ensureAnonymousDevice(executor, deviceId);

  await executor(
    `INSERT INTO encrypted_vault_records (
       device_id, record_type, envelope_version, alg, kdf, pq_kem,
       ciphertext, auth_tag, iv, salt, key_version,
       kdf_params_json, pq_kem_meta_json, updated_at
     )
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())`,
    [
      deviceId,
      envelope.recordType,
      envelope.v,
      envelope.alg,
      envelope.kdf,
      envelope.pqKem,
      envelope.ciphertext,
      envelope.authTag,
      envelope.iv,
      envelope.salt,
      envelope.keyVersion,
      JSON.stringify(envelope.kdfParams),
      JSON.stringify(envelope.pqKemMeta),
    ],
  );

  return {
    stored: true,
    deviceId,
    recordType: envelope.recordType,
    keyVersion: envelope.keyVersion,
  };
}

/**
 * Iyimser kilitleme (optimistic concurrency) ile sifreli kasa kaydini senkronize eder.
 * Eski surumle gelen yazma istegi guncel kasayi ezmez; VaultVersionConflictError firlatir.
 */
export async function syncEncryptedVaultRecord(
  executor: SqlExecutor,
  rawPayload: unknown,
): Promise<SyncVaultRecordResult> {
  const verified = assertZeroKnowledgeVaultPayload(rawPayload);
  const { deviceId, envelope, expectedVersion } = verified;

  const latestRes = await executor<{ current_version: number | string | null } & Record<string, unknown>>(
    `SELECT COALESCE(MAX(vault_version), 0) AS current_version
     FROM encrypted_vault_records
     WHERE device_id = $1::uuid AND record_type = $2`,
    [deviceId, envelope.recordType],
  );

  const rawCurrent = latestRes.rows[0]?.current_version ?? 0;
  const currentVersion = Number.isFinite(Number(rawCurrent)) ? Math.max(0, Math.trunc(Number(rawCurrent))) : 0;

  if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
    throw new VaultVersionConflictError({
      deviceId,
      recordType: envelope.recordType,
      currentVersion,
      expectedVersion,
    });
  }

  const nextVersion = currentVersion + 1;

  await ensureAnonymousDevice(executor, deviceId);

  await executor(
    `INSERT INTO encrypted_vault_records (
       device_id, record_type, envelope_version, alg, kdf, pq_kem,
       ciphertext, auth_tag, iv, salt, key_version, vault_version,
       kdf_params_json, pq_kem_meta_json, updated_at
     )
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())`,
    [
      deviceId,
      envelope.recordType,
      envelope.v,
      envelope.alg,
      envelope.kdf,
      envelope.pqKem,
      envelope.ciphertext,
      envelope.authTag,
      envelope.iv,
      envelope.salt,
      envelope.keyVersion,
      nextVersion,
      JSON.stringify(envelope.kdfParams),
      JSON.stringify(envelope.pqKemMeta),
    ],
  );

  return {
    stored: true,
    deviceId,
    recordType: envelope.recordType,
    keyVersion: envelope.keyVersion,
    vaultVersion: nextVersion,
  };
}

/**
 * Cihaza ait sifreli kasa kayitlarini (yalnizca ciphertext ve zarf ust verisi) getirir.
 */
export async function listEncryptedVaultRecords(
  executor: SqlExecutor,
  deviceId: string,
  recordType?: VaultRecordType,
): Promise<EncryptedVaultRecordRow[]> {
  if (recordType) {
    const res = await executor<EncryptedVaultRecordRow & Record<string, unknown>>(
      `SELECT id, device_id, record_type, envelope_version, alg, kdf, pq_kem,
              ciphertext, auth_tag, iv, salt, key_version, vault_version,
              kdf_params_json, pq_kem_meta_json, updated_at
       FROM encrypted_vault_records
       WHERE device_id = $1::uuid AND record_type = $2
       ORDER BY vault_version DESC, updated_at DESC
       LIMIT 1`,
      [deviceId, recordType],
    );
    return res.rows;
  }

  const res = await executor<EncryptedVaultRecordRow & Record<string, unknown>>(
    `SELECT id, device_id, record_type, envelope_version, alg, kdf, pq_kem,
            ciphertext, auth_tag, iv, salt, key_version, vault_version,
            kdf_params_json, pq_kem_meta_json, updated_at
     FROM encrypted_vault_records
     WHERE device_id = $1::uuid
     ORDER BY vault_version DESC, updated_at DESC`,
    [deviceId],
  );
  return res.rows;
}
