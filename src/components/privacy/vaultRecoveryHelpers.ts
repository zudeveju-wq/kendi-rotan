"use client";

import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { VaultCryptoError } from "@/core/crypto";
import { mergeNetWorthSnapshot } from "@/core/finance";
import {
  deriveVaultDeviceId,
  isValidRecoveryCode,
  normalizeRecoveryCode,
} from "@/core/finance/anonymousSession";
import { VaultSyncConflictError } from "./vaultClient";

export const SESSION_VAULT_KEY_STORAGE = "kendi_rotan_session_vault_key";

/**
 * Gecerli kasa anahtari veya bagli cihaz kimliginden 4 karakterlik kisa Kasa Izi uretir (orn. "#A7F2").
 */
export function resolveVaultFingerprint(params: {
  recoveryCode?: string;
  syncedVaultDeviceId?: string;
}): string | null {
  const code = params.recoveryCode?.trim() ?? "";
  if (code && isValidRecoveryCode(code)) {
    return `#${deriveVaultDeviceId(code).slice(0, 4).toUpperCase()}`;
  }
  const syncedId = params.syncedVaultDeviceId?.trim() ?? "";
  if (syncedId.length >= 4) {
    return `#${syncedId.slice(0, 4).toUpperCase()}`;
  }
  return null;
}

export function readSessionVaultKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(SESSION_VAULT_KEY_STORAGE) ?? "";
  } catch {
    return "";
  }
}

export function writeSessionVaultKey(value: string): void {
  if (typeof window === "undefined") return;
  try {
    if (value.trim().length > 0) {
      window.sessionStorage.setItem(SESSION_VAULT_KEY_STORAGE, value);
    } else {
      window.sessionStorage.removeItem(SESSION_VAULT_KEY_STORAGE);
    }
  } catch {
    // Ozel gezinme modunda sessionStorage yazimi engellenebilir; sessizce yoksay.
  }
}

export function clearSessionVaultKey(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SESSION_VAULT_KEY_STORAGE);
  } catch {
    // Sessizce yoksay.
  }
}

export function triggerJsonDownload(json: string, filename: string): void {
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Kasa senkronizasyon ve kurtarma hatalarini Calm Fintech dilinde
 * sakin, anlasilir Turkce mesajlara donusturur.
 */
export function formatCalmVaultError(error: unknown, fallback: string): string {
  if (error instanceof VaultSyncConflictError) {
    return error.message;
  }

  if (error instanceof VaultCryptoError) {
    switch (error.code) {
      case "RECOVERY_CODE_MISMATCH":
        return "Kurtarma anahtarı bu yedek dosyasıyla eşleşmiyor. Mevcut kasa veriniz korunmuştur.";
      case "DECRYPTION_FAILED":
        return "Kurtarma anahtarı veya ek kasa parolası hatalı ya da şifreli dosya değiştirilmiş/bozulmuş. Mevcut kasa veriniz korunmuştur.";
      case "INVALID_BACKUP_FORMAT":
      case "UNSUPPORTED_SCHEMA":
      case "INVALID_ENVELOPE":
      case "INVALID_IV":
      case "INVALID_SALT":
        return "Seçilen dosya geçerli bir kendi-rotan/recovery/v1 şifreli yedeği değil. Mevcut kasa veriniz korunmuştur.";
      case "INVALID_PASSPHRASE":
        return "Kurtarma anahtarı XXXX-XXXX-XXXX-XXXX biçiminde olmalıdır.";
      default:
        return `${error.message} Mevcut kasa veriniz korunmuştur.`;
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/**
 * Cakisma aninda sunucudaki guncel kasa ile yerel degisiklikleri
 * kimlik/parmak izi bazli olarak kayipsiz birlestirir.
 */
export function mergeVaultStates(
  localState: StoredAppState,
  remoteState: StoredAppState,
): StoredAppState {
  const holdingsById = new Map(remoteState.holdings.map((item) => [item.id, item]));
  for (const item of localState.holdings) {
    holdingsById.set(item.id, item);
  }

  const cashflowsById = new Map(remoteState.cashflows.map((item) => [item.id, item]));
  for (const item of localState.cashflows) {
    cashflowsById.set(item.id, item);
  }

  let mergedSnapshots = [...remoteState.netWorthSnapshots];
  for (const snap of localState.netWorthSnapshots) {
    mergedSnapshots = mergeNetWorthSnapshot(mergedSnapshots, snap).snapshots;
  }

  const quickById = new Map((remoteState.quickEntries ?? []).map((item) => [item.id, item]));
  for (const item of localState.quickEntries ?? []) {
    quickById.set(item.id, item);
  }

  const templatesById = new Map((remoteState.recurringTemplates ?? []).map((item) => [item.id, item]));
  for (const item of localState.recurringTemplates ?? []) {
    templatesById.set(item.id, item);
  }

  const dividendsById = new Map((remoteState.dividends ?? []).map((item) => [item.id, item]));
  for (const item of localState.dividends ?? []) {
    dividendsById.set(item.id, item);
  }

  return {
    ...remoteState,
    ...localState,
    version: 1,
    deviceId: remoteState.deviceId || localState.deviceId,
    vaultVersion: Math.max(remoteState.vaultVersion ?? 0, localState.vaultVersion ?? 0),
    holdings: Array.from(holdingsById.values()),
    cashflows: Array.from(cashflowsById.values()),
    recurringTemplates: Array.from(templatesById.values()),
    dividends: Array.from(dividendsById.values()),
    besSettings: localState.besSettings ?? remoteState.besSettings,
    netWorthSnapshots: mergedSnapshots,
    quickEntries: Array.from(quickById.values()),
    fireSettings: {
      ...remoteState.fireSettings,
      ...localState.fireSettings,
    },
  };
}

interface PasswordCredentialConstructorLike {
  new (data: { id: string; password: string; name?: string }): Credential;
}

/**
 * Destekleyen tarayici ve mobil sistemlerde (Chrome/Android/PWA) yalnizca ek kasa parolasi
 * kullanildiginda yerel Sifre Yoneticisi'ne (Credential Management API) kaydetmeyi onerir.
 * Ek parola bosken ASLA kasa anahtarini password alanina yazmaz (parola zehirlenmesini onler).
 */
export async function saveVaultCredentialsToPasswordManager(params: {
  recoveryCode: string;
  passphrase?: string;
}): Promise<boolean> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  if (!isValidRecoveryCode(params.recoveryCode)) {
    return false;
  }
  const trimmedPass = params.passphrase?.trim() ?? "";
  if (!trimmedPass) {
    return false;
  }
  const win = window as Window & { PasswordCredential?: PasswordCredentialConstructorLike };
  const credApi = navigator.credentials;
  if (!win.PasswordCredential || !credApi || typeof credApi.store !== "function") {
    return false;
  }
  try {
    const formattedCode = normalizeRecoveryCode(params.recoveryCode).replace(/(.{4})(?=.)/g, "$1-");
    const credential = new win.PasswordCredential({
      id: formattedCode,
      password: trimmedPass,
      name: "Kendi Rotan Zero-Knowledge Kasa",
    });
    await credApi.store(credential);
    return true;
  } catch {
    return false;
  }
}
