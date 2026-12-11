import { timingSafeEqual } from "node:crypto";
import {
  assertZeroKnowledgeVaultPayload,
  type PqKemMode,
  type VaultRecordType,
} from "@/core/crypto";
import {
  hashVaultAuthProof,
  isValidVaultAuthProof,
} from "@/core/finance/anonymousSession";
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

export class VaultUnauthorizedError extends Error {
  public readonly code = "UNAUTHORIZED_VAULT_ACCESS" as const;

  constructor(message = "Bu kasaya erişim kanıtı eksik veya geçersiz.") {
    super(message);
    this.name = "VaultUnauthorizedError";
  }
}

export interface SyncVaultRecordResult {
  stored: true;
  deviceId: string;
  recordType: VaultRecordType;
  keyVersion: number;
  vaultVersion: number;
}

export interface DeleteVaultResult {
  deleted: true;
  deviceId: string;
  deletedRecords: number;
}

function anonymousDevicePlaceholder(deviceId: string): string {
  return `zk-device:${deviceId}`;
}

function buildStoredProofValue(vaultProof?: string): string | null {
  if (!vaultProof || !isValidVaultAuthProof(vaultProof)) {
    return null;
  }
  return `proof-v1:${hashVaultAuthProof(vaultProof)}`;
}

const PROOF_HASH_HEX_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Sunucu tarafinda Node.js crypto.timingSafeEqual ile sabit-zamanli erisim kaniti dogrulamasi.
 */
function timingSafeVerifyVaultAuthProof(vaultProof: unknown, stored: string): boolean {
  if (!isValidVaultAuthProof(vaultProof)) {
    return false;
  }
  const prefix = "proof-v1:";
  const expectedHex = stored.startsWith(prefix) ? stored.slice(prefix.length) : stored;
  if (!PROOF_HASH_HEX_PATTERN.test(expectedHex)) {
    return false;
  }
  const computedHex = hashVaultAuthProof(vaultProof);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const computedBuf = Buffer.from(computedHex, "hex");
  if (expectedBuf.length !== computedBuf.length) {
    return false;
  }
  return timingSafeEqual(computedBuf, expectedBuf);
}

/**
 * Cihazin kayitli sahiplik kanitini (proof-v1:<hash>) sabit-zamanli (timingSafeEqual) dogrular.
 * Kanit baglanmis bir cihaza yanlis veya bos kanitla erisilmesini engeller.
 */
export async function assertDeviceVaultAccess(
  executor: SqlExecutor,
  deviceId: string,
  vaultProof?: string,
): Promise<void> {
  const res = await executor<{ recovery_code_hash: string } & Record<string, unknown>>(
    `SELECT recovery_code_hash FROM devices WHERE id = $1::uuid LIMIT 1`,
    [deviceId],
  );
  const stored = res.rows[0]?.recovery_code_hash;
  if (typeof stored !== "string") {
    return;
  }
  if (stored.startsWith("proof-v1:")) {
    if (!timingSafeVerifyVaultAuthProof(vaultProof, stored)) {
      throw new VaultUnauthorizedError();
    }
  }
}

/**
 * Canli Neon FK (encrypted_vault_records.device_id -> devices.id) icin
 * anonim cihaz satirini ayri, idempotent bir sorguyla garanti eder.
 * CTE icinde parent+child yazmak Postgres'te FK gorunurluk hatasina yol acar.
 * Gecerli vaultProof verilirse yalnizca sahiplik kaniti hash'i baglanir.
 */
async function ensureAnonymousDevice(
  executor: SqlExecutor,
  deviceId: string,
  vaultProof?: string,
): Promise<void> {
  const proofHash = buildStoredProofValue(vaultProof);
  if (proofHash) {
    await executor(
      `INSERT INTO devices (id, recovery_code_hash, last_seen_at)
       VALUES ($1::uuid, $2, NOW())
       ON CONFLICT (id) DO UPDATE
       SET recovery_code_hash = CASE
             WHEN devices.recovery_code_hash LIKE 'zk-device:%' THEN EXCLUDED.recovery_code_hash
             ELSE devices.recovery_code_hash
           END,
           last_seen_at = NOW()`,
      [deviceId, proofHash],
    );
    return;
  }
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
  options?: { vaultProof?: string; enforceAccessCheck?: boolean },
): Promise<SyncVaultRecordResult> {
  const verified = assertZeroKnowledgeVaultPayload(rawPayload);
  const { deviceId, envelope, expectedVersion } = verified;

  if (options?.enforceAccessCheck) {
    if (!buildStoredProofValue(options.vaultProof)) {
      throw new VaultUnauthorizedError();
    }
    await assertDeviceVaultAccess(executor, deviceId, options.vaultProof);
  } else if (options?.vaultProof !== undefined) {
    await assertDeviceVaultAccess(executor, deviceId, options.vaultProof);
  }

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

  await ensureAnonymousDevice(executor, deviceId, options?.vaultProof);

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

/**
 * Cihaza ait tum sifreli kasa kayitlarini ve cihaz satirini kalici olarak siler.
 * Yetkisiz veya kanitsiz silme istekleri fail-closed olarak VaultUnauthorizedError ile reddedilir.
 */
export async function deleteEncryptedVaultByDevice(
  executor: SqlExecutor,
  deviceId: string,
  vaultProof?: string,
): Promise<DeleteVaultResult> {
  if (!vaultProof || !isValidVaultAuthProof(vaultProof)) {
    throw new VaultUnauthorizedError();
  }
  await assertDeviceVaultAccess(executor, deviceId, vaultProof);

  const deletedRes = await executor(
    `DELETE FROM encrypted_vault_records WHERE device_id = $1::uuid`,
    [deviceId],
  );
  await executor(
    `DELETE FROM devices WHERE id = $1::uuid`,
    [deviceId],
  );

  const deletedRecords =
    typeof deletedRes.rowCount === "number" && Number.isFinite(deletedRes.rowCount) && deletedRes.rowCount > 0
      ? Math.trunc(deletedRes.rowCount)
      : 0;

  return {
    deleted: true,
    deviceId,
    deletedRecords,
  };
}
