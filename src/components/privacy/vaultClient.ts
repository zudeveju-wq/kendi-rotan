"use client";

import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import {
  VaultCryptoError,
  base64ToBytes,
  decryptVaultRecord,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  inspectPlaintextLeakage,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import {
  createAnonymousSession,
  deriveVaultAuthProof,
  deriveVaultDeviceId,
  isValidDeviceId,
  isValidRecoveryCode,
  normalizeRecoveryCode,
} from "@/core/finance/anonymousSession";

import {
  clearVaultOutbox,
  enqueueVaultSyncItem,
  markVaultClean,
  recordVaultConflict,
} from "./vaultOfflineQueue";
import { getDeviceVaultKey, isAutoSyncEnabled, syncDeviceKeyFromEnvelopeIfEnabled } from "./vaultDeviceKeyStore";
import { parseServerVaultEnvelope, type VaultRecordRowResponse } from "./vaultRemoteEnvelope";

const OFFLINE_QUEUED_MESSAGE =
  "Bağlantı yok. Kasanız cihazınızda şifrelenip çevrimdışı kuyruğa alındı; internet gelince otomatik gönderilecek.";

export interface VaultSyncResult {
  synced: boolean;
  queued?: boolean;
  dbConfigured: boolean;
  vaultVersion: number;
  vaultDeviceId: string;
  migratedFromVersion?: number;
  envelope: EncryptedEnvelopeV2;
  resolvedState?: StoredAppState;
  resolution?: "direct" | "auto_pulled" | "auto_merged";
  message: string;
}

export class VaultSyncConflictError extends Error {
  public readonly code = "VAULT_VERSION_CONFLICT" as const;
  public readonly currentVersion: number;
  public readonly expectedVersion: number;

  constructor(params: { currentVersion: number; expectedVersion: number; message?: string }) {
    super(
      params.message ||
        "Kasa başka bir cihazda güncellenmiş. Mevcut verileri ezmemek için önce sunucudaki güncel kasayı yenileyin veya birleştirin.",
    );
    this.name = "VaultSyncConflictError";
    this.currentVersion = params.currentVersion;
    this.expectedVersion = params.expectedVersion;
  }
}

/**
 * Tarayici WebCrypto entropisiyle XXXX-XXXX-XXXX-XXXX biciminde kurtarma anahtari uretir.
 */
export function generateClientRecoveryCode(): string {
  if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") {
    throw new Error("WebCrypto entropi kaynagi kullanilamiyor.");
  }
  return createAnonymousSession({
    nextBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
  }).recoveryCode;
}

function buildVaultKdfSecret(recoveryCode: string, passphrase?: string): string {
  const normalized = normalizeRecoveryCode(recoveryCode);
  if (passphrase && passphrase.length > 0) {
    return `kendi-rotan/recovery/v1|${normalized}|${passphrase}`;
  }
  return `kendi-rotan/recovery/v1|${normalized}`;
}

function validateVaultCredentials(deviceId: string, recoveryCode: string): void {
  if (!isValidDeviceId(deviceId)) {
    throw new Error("Geçerli UUID cihaz kimliği bulunamadı.");
  }
  if (!isValidRecoveryCode(recoveryCode)) {
    throw new Error("Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.");
  }
}

interface VaultPostResponseData {
  stored?: boolean;
  zeroKnowledgeVerified?: boolean;
  vaultVersion?: number;
  currentVersion?: number;
  expectedVersion?: number;
  error?: string;
  message?: string;
}

async function postVaultEnvelope(params: {
  deviceId: string;
  envelope: EncryptedEnvelopeV2;
  expectedVersion: number;
  authProof?: string;
}): Promise<{ response: Response; data: VaultPostResponseData }> {
  const requestBody = {
    deviceId: params.deviceId,
    envelope: params.envelope,
    expectedVersion: params.expectedVersion,
  };
  const leakage = inspectPlaintextLeakage(requestBody);
  if (!leakage.clean) {
    throw new Error(
      `Zero-Knowledge ihlali engellendi: ${[...leakage.financialFields, ...leakage.secretFields].join(", ")}`,
    );
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  if (params.authProof) {
    headers["X-Vault-Proof"] = params.authProof;
  }
  const response = await fetch("/api/vault", {
    method: "POST",
    cache: "no-store",
    headers,
    body: JSON.stringify(requestBody),
  });
  const data = (await response.json().catch(() => ({}))) as VaultPostResponseData;
  return { response, data };
}

/**
 * Portfoy, aylik net varlik snapshotlari, nakit akisi ve FIRE durumunu istemcide
 * Argon2id + AES-256-GCM zarfina sifreler, iyimser surum kilidiyle POST /api/vault ucuna gonderir.
 * Yeni kasa anahtarina geciste (ornek: yerel v8 -> yeni anahtar sunucu v0) cakisma kilidini
 * yalnizca hedef kasa sunucuda 0 surumundeyse guvenle v0'dan baslatarak cozer.
 */
export async function encryptAndSyncVault(params: {
  state: StoredAppState;
  recoveryCode: string;
  passphrase?: string;
  expectedVersion?: number;
  deviceIdOverride?: string;
}): Promise<VaultSyncResult> {
  const { state, recoveryCode, passphrase } = params;
  if (!isValidRecoveryCode(recoveryCode)) {
    throw new Error("Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.");
  }
  const targetDeviceId =
    params.deviceIdOverride?.trim().toLowerCase() || deriveVaultDeviceId(recoveryCode);
  validateVaultCredentials(targetDeviceId, recoveryCode);

  const localVersion = state.vaultVersion ?? 0;
  const knownVaultId = state.syncedVaultDeviceId?.trim().toLowerCase();
  const isKnownKeyMigration =
    params.expectedVersion === undefined &&
    localVersion > 0 &&
    Boolean(knownVaultId) &&
    knownVaultId !== targetDeviceId;
  const initialExpectedVersion =
    params.expectedVersion ?? (isKnownKeyMigration ? 0 : localVersion);

  const existingKey = isAutoSyncEnabled() ? await getDeviceVaultKey(targetDeviceId) : null;
  const { backup } = await exportEncryptedVaultBackup<StoredAppState>({
    deviceId: targetDeviceId,
    recoveryCode,
    passphrase: passphrase?.trim() || undefined,
    payload: state,
    salt: existingKey ? base64ToBytes(existingKey.kdfSalt) : undefined,
  });

  const authProof = deriveVaultAuthProof(recoveryCode);
  const queueOffline = (expectedVersion: number): VaultSyncResult => {
    enqueueVaultSyncItem({ deviceId: targetDeviceId, envelope: backup.envelope, expectedVersion });
    return {
      synced: false, queued: true, dbConfigured: true, vaultVersion: expectedVersion,
      vaultDeviceId: targetDeviceId, envelope: backup.envelope, message: OFFLINE_QUEUED_MESSAGE,
    };
  };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return queueOffline(initialExpectedVersion);
  let usedExpectedVersion = initialExpectedVersion;
  let migratedFromVersion = isKnownKeyMigration ? localVersion : undefined;
  let response: Response;
  let data: VaultPostResponseData;
  try {
    ({ response, data } = await postVaultEnvelope({ deviceId: targetDeviceId, envelope: backup.envelope, expectedVersion: usedExpectedVersion, authProof }));
    if (
      (response.status === 409 || data.error === "VAULT_VERSION_CONFLICT") &&
      params.expectedVersion === undefined &&
      data.currentVersion === 0 &&
      usedExpectedVersion > 0
    ) {
      migratedFromVersion = usedExpectedVersion;
      usedExpectedVersion = 0;
      ({ response, data } = await postVaultEnvelope({ deviceId: targetDeviceId, envelope: backup.envelope, expectedVersion: 0, authProof }));
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Zero-Knowledge ihlali")) throw err;
    return queueOffline(usedExpectedVersion);
  }
  if (response.status === 409 || data.error === "VAULT_VERSION_CONFLICT") {
    if (params.expectedVersion === undefined && data.currentVersion !== 0) {
      try {
        let remoteSalt: string | undefined;
        const remote = await fetchAndDecryptVault({ deviceId: targetDeviceId, recoveryCode, passphrase, onRemoteSalt: (s) => { remoteSalt = s; } });
        const merged = mergeVaultStatesDeterministically(state, remote, { isLocalDirty: true });
        if (merged.strategy === "remote_adopted") {
          clearVaultOutbox(targetDeviceId);
          markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true });
          return {
            synced: true, queued: false, dbConfigured: true, vaultVersion: remote.vaultVersion,
            vaultDeviceId: targetDeviceId, envelope: backup.envelope, resolvedState: merged.state, resolution: "auto_pulled",
            message: `Buluttaki güncel kasa (v${remote.vaultVersion}) otomatik alındı ve yerel sürüm eşitlendi.`,
          };
        }
        const { backup: mergedBackup } = await exportEncryptedVaultBackup<StoredAppState>({
          deviceId: targetDeviceId, recoveryCode, passphrase: passphrase?.trim() || undefined,
          payload: merged.state, salt: (remoteSalt ?? existingKey?.kdfSalt) ? base64ToBytes((remoteSalt ?? existingKey?.kdfSalt)!) : undefined,
        });
        const retry = await postVaultEnvelope({
          deviceId: targetDeviceId, envelope: mergedBackup.envelope, expectedVersion: remote.vaultVersion, authProof,
        });
        if (retry.response.ok) {
          const nextVer = typeof retry.data.vaultVersion === "number" ? retry.data.vaultVersion : remote.vaultVersion + 1;
          clearVaultOutbox(targetDeviceId);
          markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true });
          await syncDeviceKeyFromEnvelopeIfEnabled({ vaultId: targetDeviceId, recoveryCode, passphrase, envelope: mergedBackup.envelope });
          return {
            synced: true, queued: false, dbConfigured: true, vaultVersion: nextVer,
            vaultDeviceId: targetDeviceId, envelope: mergedBackup.envelope,
            resolvedState: { ...merged.state, vaultVersion: nextVer, syncedVaultDeviceId: targetDeviceId },
            resolution: "auto_merged",
            message: `Sunucudaki v${remote.vaultVersion} sürümüyle yerel değişiklikler otomatik birleştirildi (Sürüm v${nextVer}).`,
          };
        }
      } catch {
        // Otomatik cekme/birlestirme basarisizsa cakisma akisina dus
      }
    }
    const conflictErr = new VaultSyncConflictError({
      currentVersion: typeof data.currentVersion === "number" ? data.currentVersion : usedExpectedVersion + 1,
      expectedVersion: typeof data.expectedVersion === "number" ? data.expectedVersion : usedExpectedVersion,
      message: data.message,
    });
    clearVaultOutbox(targetDeviceId);
    recordVaultConflict({ currentVersion: conflictErr.currentVersion, expectedVersion: conflictErr.expectedVersion, message: conflictErr.message });
    throw conflictErr;
  }

  if (response.ok) {
    const nextVersion = typeof data.vaultVersion === "number" ? data.vaultVersion : usedExpectedVersion + 1;
    clearVaultOutbox(targetDeviceId);
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true });
    await syncDeviceKeyFromEnvelopeIfEnabled({ vaultId: targetDeviceId, recoveryCode, passphrase, envelope: backup.envelope });
    const message = migratedFromVersion !== undefined
      ? `Yeni kasa anahtarına geçiş tamamlandı (v${migratedFromVersion} → v${nextVersion}). Şifreli kasa Zero-Knowledge olarak sunucuya senkronize edildi.`
      : `Şifreli kasa zarfı Zero-Knowledge olarak sunucuya senkronize edildi (Sürüm v${nextVersion}).`;
    return {
      synced: true, queued: false, dbConfigured: true, vaultVersion: nextVersion, vaultDeviceId: targetDeviceId,
      ...(migratedFromVersion !== undefined ? { migratedFromVersion } : {}),
      envelope: backup.envelope, resolution: "direct", message,
    };
  }

  if (response.status === 503 && data.zeroKnowledgeVerified) {
    return {
      synced: false, dbConfigured: false, vaultVersion: usedExpectedVersion, vaultDeviceId: targetDeviceId,
      envelope: backup.envelope,
      message: "E2EE zarf sunucu bekçisi tarafından doğrulandı (veritabanı bağlı olmadığından şifreli JSON yedeğini indirebilirsiniz).",
    };
  }

  throw new Error(data.message || "Şifreli kasa senkronizasyonu başarısız oldu.");
}

/**
 * Tek tikla indirilebilir kendi-rotan/recovery/v1 sifreli JSON yedek olusturur.
 */
export async function createEncryptedBackupDownload(params: {
  state: StoredAppState;
  recoveryCode: string;
  passphrase?: string;
  deviceIdOverride?: string;
}): Promise<string> {
  if (!isValidRecoveryCode(params.recoveryCode)) {
    throw new Error("Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.");
  }
  const targetDeviceId =
    params.deviceIdOverride?.trim().toLowerCase() || deriveVaultDeviceId(params.recoveryCode);
  validateVaultCredentials(targetDeviceId, params.recoveryCode);
  const { json } = await exportEncryptedVaultBackup<StoredAppState>({
    deviceId: targetDeviceId,
    recoveryCode: params.recoveryCode,
    passphrase: params.passphrase?.trim() || undefined,
    payload: params.state,
  });
  return json;
}

/**
 * GET /api/vault uzerinden sifreli zarfi ceker ve yalnizca istemcide cozer.
 */
export async function fetchAndDecryptVault(params: {
  deviceId?: string;
  recoveryCode: string;
  passphrase?: string;
  onRemoteSalt?: (kdfSalt: string) => void;
}): Promise<StoredAppState> {
  if (!isValidRecoveryCode(params.recoveryCode)) {
    throw new Error("Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.");
  }
  const normalizedDeviceId = params.deviceId?.trim().toLowerCase() || "";
  const targetDeviceId = normalizedDeviceId || deriveVaultDeviceId(params.recoveryCode);
  validateVaultCredentials(targetDeviceId, params.recoveryCode);

  const vaultTag = `#${targetDeviceId.slice(0, 4).toUpperCase()}`;
  const authProof = deriveVaultAuthProof(params.recoveryCode);
  const response = await fetch(
    `/api/vault?deviceId=${encodeURIComponent(targetDeviceId)}&t=${Date.now()}`,
    { cache: "no-store", headers: { "X-Vault-Proof": authProof } },
  );
  const data = (await response.json().catch(() => ({}))) as {
    records?: VaultRecordRowResponse[];
    message?: string;
  };

  if (!response.ok) {
    throw new Error(data.message || "Şifreli kasa kaydı sunucudan okunamadı.");
  }

  const latest = data.records?.[0];
  if (!latest) {
    throw new Error(
      `Kasa ${vaultTag} için sunucuda henüz kayıt yok. Önce diğer cihazda bu anahtarla 'Kasayı Şifrele & Senkronize Et' düğmesine basın.`,
    );
  }

  const envelope = parseServerVaultEnvelope(latest);
  if (!envelope) {
    throw new Error("Sunucudan gelen şifreli zarf ayrıştırılamadı.");
  }

  const remoteVersion =
    typeof latest.vault_version === "number" && Number.isInteger(latest.vault_version)
      ? latest.vault_version
      : 1;
  const kdfSecret = buildVaultKdfSecret(params.recoveryCode, params.passphrase?.trim() || undefined);
  let decrypted: StoredAppState;
  try {
    decrypted = await decryptVaultRecord<StoredAppState>(envelope, kdfSecret);
  } catch (error) {
    if (error instanceof VaultCryptoError && error.code === "DECRYPTION_FAILED") {
      throw new Error(
        `Kasa ${vaultTag} bulundu (v${remoteVersion}) ancak açılamadı. Ek Kasa Parolası diğer cihazdakiyle birebir aynı olmalıdır (diğer cihazda ek parola koymadıysanız bu alanı tamamen boş bırakın).`,
      );
    }
    throw error;
  }

  const serverVersion =
    typeof latest.vault_version === "number" && Number.isInteger(latest.vault_version)
      ? latest.vault_version
      : decrypted.vaultVersion ?? 1;

  params.onRemoteSalt?.(envelope.salt);
  await syncDeviceKeyFromEnvelopeIfEnabled({ vaultId: targetDeviceId, recoveryCode: params.recoveryCode, passphrase: params.passphrase, envelope });
  return {
    ...decrypted,
    vaultVersion: serverVersion,
    syncedVaultDeviceId: targetDeviceId,
    netWorthSnapshots: Array.isArray(decrypted.netWorthSnapshots) ? decrypted.netWorthSnapshots : [],
  };
}

/**
 * Disa aktarilmis sifreli JSON yedek dosyasini istemcide dogrulayip cozer.
 */
export async function decryptUploadedBackup(params: {
  jsonText: string;
  recoveryCode: string;
  passphrase?: string;
}): Promise<StoredAppState> {
  if (!isValidRecoveryCode(params.recoveryCode)) {
    throw new Error("Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.");
  }
  const result = await importEncryptedVaultBackup<StoredAppState>(params.jsonText, params.recoveryCode, {
    passphrase: params.passphrase?.trim() || undefined,
  });
  return {
    ...result.payload,
    deviceId: result.deviceId,
    netWorthSnapshots: Array.isArray(result.payload.netWorthSnapshots) ? result.payload.netWorthSnapshots : [],
  };
}
