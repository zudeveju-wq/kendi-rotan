"use client";

import React from "react";

export type VaultSyncBadgeStatus =
  | "drive_reauth"
  | "drive_syncing"
  | "drive_pending"
  | "drive_synced"
  | "conflict"
  | "syncing"
  | "offline_queued"
  | "queued"
  | "dirty"
  | "synced"
  | "local_only";

export interface DriveSyncBadgeState {
  active: boolean;
  isSyncing: boolean;
  hasDirtyChanges: boolean;
  sessionNeedsRefresh: boolean;
}

export interface VaultSyncBadgeStateInput {
  vaultVersion: number;
  isDirty: boolean;
  queuedCount: number;
  hasConflict: boolean;
  isSyncing: boolean;
  isOnline: boolean;
  driveSync?: DriveSyncBadgeState;
}

export interface ResolvedVaultSyncBadge {
  status: VaultSyncBadgeStatus;
  label: string;
  toneClass: string;
  ariaLabel: string;
}

export function resolveVaultSyncBadgeState(
  input: VaultSyncBadgeStateInput,
): ResolvedVaultSyncBadge {
  if (input.driveSync?.active) {
    if (input.driveSync.sessionNeedsRefresh) {
      return {
        status: "drive_reauth",
        label: "Drive · Yeniden Bağlan",
        toneClass: "kr-tone-negative",
        ariaLabel: "Google Drive senkron durumu: Yeniden bağlan gerekli. Yedekleme kartını aç.",
      };
    }
    if (input.driveSync.isSyncing) {
      return {
        status: "drive_syncing",
        label: "Drive · Kaydediliyor",
        toneClass: "kr-tone-accent",
        ariaLabel: "Google Drive senkron durumu: Kaydediliyor. Yedekleme kartını aç.",
      };
    }
    if (input.driveSync.hasDirtyChanges) {
      return {
        status: "drive_pending",
        label: "Drive · Bekliyor",
        toneClass: "kr-tone-gold",
        ariaLabel: "Google Drive senkron durumu: Bekleyen değişiklik var. Yedekleme kartını aç.",
      };
    }
    return {
      status: "drive_synced",
      label: "Drive · Güncel",
      toneClass: "kr-tone-positive",
      ariaLabel: "Google Drive senkron durumu: Güncel. Yedekleme kartını aç.",
    };
  }

  if (input.hasConflict) {
    return {
      status: "conflict",
      label: "Eşitleme Onayı Gerekli",
      toneClass: "kr-tone-negative",
      ariaLabel: "Bulut senkron durumu: Eşitleme onayı gerekli. Çözüm adımları için Kasa panelini aç.",
    };
  }
  if (input.isSyncing) {
    return {
      status: "syncing",
      label: "Senkronize Ediliyor...",
      toneClass: "kr-tone-accent",
      ariaLabel: "Bulut senkron durumu: Senkronize Ediliyor. Kasa panelini aç.",
    };
  }
  if (input.queuedCount > 0 && !input.isOnline) {
    return {
      status: "offline_queued",
      label: "Çevrimdışı · Kuyrukta",
      toneClass: "kr-tone-gold",
      ariaLabel: "Bulut senkron durumu: Çevrimdışı, kuyrukta bekleyen kasa var. Kasa panelini aç.",
    };
  }
  if (input.queuedCount > 0) {
    return {
      status: "queued",
      label: `Kuyrukta (${input.queuedCount})`,
      toneClass: "kr-tone-gold",
      ariaLabel: `Bulut senkron durumu: Kuyrukta ${input.queuedCount} bekleyen kasa var. Kasa panelini aç.`,
    };
  }
  if (input.vaultVersion > 0 && input.isDirty) {
    return {
      status: "dirty",
      label: "Senkron Bekliyor",
      toneClass: "kr-tone-gold",
      ariaLabel: "Bulut senkron durumu: Kaydedilmemiş yerel değişiklik var, senkron bekliyor. Kasa panelini aç.",
    };
  }
  if (input.vaultVersion > 0) {
    return {
      status: "synced",
      label: `Bulut Güncel · v${input.vaultVersion}`,
      toneClass: "kr-tone-positive",
      ariaLabel: `Bulut senkron durumu: Bulut Güncel sürüm ${input.vaultVersion}. Kasa panelini aç.`,
    };
  }
  return {
    status: "local_only",
    label: "Yalnızca Cihazda",
    toneClass: "kr-badge-neutral",
    ariaLabel: "Bulut senkron durumu: Yalnızca Cihazda. Kasa panelini aç.",
  };
}

export interface VaultSyncStatusBadgeProps extends VaultSyncBadgeStateInput {
  onClick: () => void;
}

export function VaultSyncStatusBadge({
  vaultVersion,
  isDirty,
  queuedCount,
  hasConflict,
  isSyncing,
  isOnline,
  driveSync,
  onClick,
}: VaultSyncStatusBadgeProps) {
  const resolved = resolveVaultSyncBadgeState({
    vaultVersion,
    isDirty,
    queuedCount,
    hasConflict,
    isSyncing,
    isOnline,
    driveSync,
  });

  const buttonToneClass =
    resolved.status === "local_only"
      ? "border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200"
      : resolved.toneClass;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="header-vault-sync-badge"
      data-sync-status={resolved.status}
      aria-label={resolved.ariaLabel}
      className={`kr-touch-target kr-tabular min-h-[48px] rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${buttonToneClass}`}
    >
      {resolved.status === "local_only" ? (
        <span className="kr-badge-neutral">{resolved.label}</span>
      ) : (
        <span>{resolved.label}</span>
      )}
    </button>
  );
}
