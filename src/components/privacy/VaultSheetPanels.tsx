"use client";

import React from "react";
import {
  VaultCredentialsForm,
  type VaultCredentialsFormProps,
} from "@/components/privacy/VaultCredentialsForm";
import {
  VaultRestoreSection,
  type VaultRestoreSectionProps,
} from "@/components/privacy/VaultRestoreSection";
import {
  EMPTY_SYNC_WARNING_TEXT,
  VAULT_RESTORE_LEAD,
  type VaultSheetTab,
} from "@/components/privacy/vaultSheetUi";

export interface VaultEmptySyncWarningProps {
  busy: boolean;
  onGoRestore: () => void;
  onConfirmSync: () => void;
}

export function VaultEmptySyncWarning({ busy, onGoRestore, onConfirmSync }: VaultEmptySyncWarningProps) {
  return (
    <div role="status" data-testid="vault-empty-sync-warning" className="kr-alert-info space-y-2">
      <p>{EMPTY_SYNC_WARNING_TEXT}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="vault-empty-sync-go-restore"
          onClick={onGoRestore}
          className="kr-btn-primary kr-tabular min-h-[48px]"
        >
          Kasayı Aç & Geri Yükle
        </button>
        <button
          type="button"
          data-testid="vault-empty-sync-confirm"
          onClick={onConfirmSync}
          disabled={busy}
          className="kr-touch-btn kr-tabular min-h-[48px] rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
        >
          Yine de senkronize et
        </button>
      </div>
    </div>
  );
}

function tabClass(selected: boolean): string {
  return `kr-touch-btn kr-tabular min-h-[48px] h-auto w-full whitespace-normal px-2 text-center text-xs font-semibold leading-tight ${
    selected ? "kr-chip-active" : "rounded-md border border-slate-300 text-slate-800 hover:bg-slate-100"
  }`;
}

export interface VaultSheetPanelsProps {
  activeTab: VaultSheetTab;
  onTabChange: (tab: VaultSheetTab) => void;
  credentials: VaultCredentialsFormProps;
  showEmptyWarning: boolean;
  onGoRestore: () => void;
  onConfirmSync: () => void;
  busy: boolean;
  restoreSection: VaultRestoreSectionProps;
}

export function VaultSheetPanels({
  activeTab,
  onTabChange,
  credentials,
  showEmptyWarning,
  onGoRestore,
  onConfirmSync,
  busy,
  restoreSection,
}: VaultSheetPanelsProps) {
  return (
    <div className="min-w-0 space-y-3">
      <div role="tablist" aria-label="Kasa işlemleri" data-testid="vault-mode-tabs" className="grid grid-cols-2 gap-2">
        <button
          type="button"
          role="tab"
          id="vault-tab-sync"
          data-testid="vault-tab-sync"
          aria-selected={activeTab === "sync"}
          aria-controls={activeTab === "sync" ? "vault-panel-sync" : undefined}
          onClick={() => onTabChange("sync")}
          className={tabClass(activeTab === "sync")}
        >
          Yedekle & Senkronize Et
        </button>
        <button
          type="button"
          role="tab"
          id="vault-tab-restore"
          data-testid="vault-tab-restore"
          aria-selected={activeTab === "restore"}
          aria-controls={activeTab === "restore" ? "vault-panel-restore" : undefined}
          onClick={() => onTabChange("restore")}
          className={tabClass(activeTab === "restore")}
        >
          Kasayı Aç & Geri Yükle
        </button>
      </div>

      {activeTab === "sync" ? (
        <div
          role="tabpanel"
          id="vault-panel-sync"
          aria-labelledby="vault-tab-sync"
          data-testid="vault-panel-sync"
          className="min-w-0 space-y-3"
        >
          <VaultCredentialsForm {...credentials} showGenerateButton showSyncActions />
          {showEmptyWarning ? (
            <VaultEmptySyncWarning busy={busy} onGoRestore={onGoRestore} onConfirmSync={onConfirmSync} />
          ) : null}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="vault-panel-restore"
          aria-labelledby="vault-tab-restore"
          data-testid="vault-panel-restore"
          className="min-w-0 space-y-3"
        >
          <p data-testid="vault-restore-lead" className="text-xs text-slate-600">
            {VAULT_RESTORE_LEAD}
          </p>
          <VaultCredentialsForm
            {...credentials}
            showGenerateButton={false}
            showSyncActions={false}
            onSubmitSync={(event) => event.preventDefault()}
          />
          <VaultRestoreSection {...restoreSection} />
        </div>
      )}
    </div>
  );
}
