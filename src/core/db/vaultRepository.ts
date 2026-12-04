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
  kdf_params_json: string;
  pq_kem_meta_json: string;
  updated_at: string;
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
              ciphertext, auth_tag, iv, salt, key_version,
              kdf_params_json, pq_kem_meta_json, updated_at
       FROM encrypted_vault_records
       WHERE device_id = $1::uuid AND record_type = $2
       ORDER BY updated_at DESC`,
      [deviceId, recordType],
    );
    return res.rows;
  }

  const res = await executor<EncryptedVaultRecordRow & Record<string, unknown>>(
    `SELECT id, device_id, record_type, envelope_version, alg, kdf, pq_kem,
            ciphertext, auth_tag, iv, salt, key_version,
            kdf_params_json, pq_kem_meta_json, updated_at
     FROM encrypted_vault_records
     WHERE device_id = $1::uuid
     ORDER BY updated_at DESC`,
    [deviceId],
  );
  return res.rows;
}
