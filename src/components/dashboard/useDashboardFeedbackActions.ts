"use client";

import { useCallback, useMemo, useState } from "react";
import {
  isIncomeFlowType,
  type AssetHoldingInput,
  type CashflowEntryInput,
  type CorporateActionInput,
  type DebtInput,
  type NetWorthSnapshot,
  type RecurringCashflowTemplateInput,
  type TermDepositInput,
} from "@/core/finance";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import { tr } from "@/content/tr";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import { formatHistoricalFxRefreshToast } from "./historicalFxReprice";
import type { RenewTermDepositPayload } from "./termDepositWrites";
import { validateLinkedCashflowAndTemplatePreflight } from "./recurringCashflowCommit";
import { validateCashflowPreflight, validateRecurringTemplatePreflight } from "./tryAmountInput";
import type { StoredAppState, usePortfolioStore } from "./usePortfolioStore";
import type {
  CashflowEditPatch,
  HoldingEditPatch,
  PortfolioTradeEditPatch,
  PortfolioTradeSubmitInput,
  QuickEntryEditPatch,
  SnapshotEditPatch,
} from "./recordTypes";

type PortfolioStore = ReturnType<typeof usePortfolioStore>;
type PendingDemoCommit = (clearDemoFirst: boolean) => void;

/**
 * Temel kullanıcı aksiyonlarını merkezi onay bandına (ActionToastProvider)
 * ve örnek veri modunda temiz başlangıç onayına bağlayan ince sarmalayıcı.
 */
export function useDashboardFeedbackActions(
  store: PortfolioStore,
  showToast: (message: string, tone?: ActionToastTone) => void,
) {
  const [pendingDemoCommit, setPendingDemoCommit] = useState<PendingDemoCommit | null>(null);

  const confirmCleanStart = useCallback(() => {
    const commit = pendingDemoCommit;
    setPendingDemoCommit(null);
    try {
      commit?.(true);
    } catch (err) {
      showToast((err as Error).message, "warning");
    }
  }, [pendingDemoCommit, showToast]);

  const confirmKeepDemo = useCallback(() => {
    const commit = pendingDemoCommit;
    setPendingDemoCommit(null);
    try {
      commit?.(false);
    } catch (err) {
      showToast((err as Error).message, "warning");
    }
  }, [pendingDemoCommit, showToast]);

  const cancelDemoConfirm = useCallback(() => {
    setPendingDemoCommit(null);
  }, []);

  const clearDemoAndStart = useCallback(() => {
    setPendingDemoCommit(null);
    store.clearAllData();
    showToast(tr.demoMode.clearedToast, "info");
  }, [showToast, store]);

  const actions = useMemo(() => {
    const runOrAskDemo = (commit: PendingDemoCommit) => {
      if (store.isDemoData) {
        setPendingDemoCommit(() => commit);
        return true;
      }
      commit(false);
      return false;
    };

    const prepareDemoChoice = (clearDemoFirst: boolean) => {
      if (clearDemoFirst) {
        store.clearAllData();
      } else if (store.isDemoData) {
        store.exitDemoMode();
      }
    };

    return {
      addHolding: (input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => {
        runOrAskDemo((clearDemoFirst) => {
          prepareDemoChoice(clearDemoFirst);
          store.addHolding(input);
          showToast(`${input.symbol.trim().toUpperCase()} portföye eklendi.`, "success");
        });
      },
      addBulkAssets: (items: readonly BulkHoldingCommitInput[]) => {
        if (items.length === 0) return;
        runOrAskDemo((clearDemoFirst) => {
          prepareDemoChoice(clearDemoFirst);
          const result = store.addBulkAssets(items);
          const assetCount = result
            ? result.createdHoldings.length + result.updatedHoldings.length
            : items.length;
          const tradeCount = result?.importedTradeCount ?? items.length;
          const warningSuffix =
            result && result.warnings.length > 0 ? ` (${result.warnings.length} uyarı)` : "";
          if (items.length === 1 && assetCount <= 1) {
            showToast(`${items[0].symbol.trim().toUpperCase()} varlığı kaydedildi.${warningSuffix}`, "success");
          } else if (tradeCount > assetCount && assetCount > 0) {
            showToast(`${tradeCount} işlem ${assetCount} varlık altında kaydedildi.${warningSuffix}`, "success");
          } else {
            showToast(`${assetCount || items.length} varlık portföye kaydedildi.${warningSuffix}`, "success");
          }
        });
      },
      updateHolding: (id: string, patch: HoldingEditPatch) => {
        store.updateHolding(id, patch);
        showToast("Varlık bilgileri güncellendi.", "success");
      },
      removeHolding: (id: string) => {
        store.removeHolding(id);
        showToast("Varlık portföyden silindi.", "info");
      },
      recordTrade: (input: PortfolioTradeSubmitInput) => {
        const sym = input.symbol.trim().toUpperCase();
        const msg =
          input.side === "buy" ? `${sym} alış işlemi kaydedildi.` : `${sym} satış işlemi kaydedildi.`;
        if (store.isDemoData) {
          setPendingDemoCommit(() => (clearDemoFirst: boolean) => {
            store.recordTrade(input, { clearDemoFirst });
            showToast(msg, "success");
          });
          return undefined;
        }
        const result = store.recordTrade(input);
        showToast(msg, "success");
        return result;
      },
      updateTrade: (holdingId: string, tradeId: string, patch: PortfolioTradeEditPatch) => {
        const result = store.updateTrade(holdingId, tradeId, patch);
        showToast("İşlem kaydı güncellendi.", "success");
        return result;
      },
      deleteTrade: (holdingId: string, tradeId: string) => {
        store.deleteTrade(holdingId, tradeId);
        showToast("İşlem kaydı silindi.", "info");
      },
      refreshHistoricalFx: async (holdingId?: string) => {
        const summary = await store.refreshHistoricalFx(holdingId);
        const toast = formatHistoricalFxRefreshToast(
          summary,
          holdingId ? "holding" : "portfolio",
        );
        showToast(toast.message, toast.tone);
        return summary;
      },
      applyCorporateAction: (holdingId: string, input: CorporateActionInput) => {
        const holding = store.applyCorporateAction(holdingId, input);
        const label =
          input.kind === "bonus"
            ? "Bedelsiz sermaye artırımı"
            : input.kind === "split"
              ? "Hisse bölünmesi"
              : "Bedelli sermaye artırımı";
        showToast(`${holding.symbol}: ${label} uygulandı.`, "success");
        return holding;
      },
      createPortfolio: (name: string, portfolioType?: Parameters<typeof store.createPortfolio>[1]) => {
        const created = store.createPortfolio(name, portfolioType);
        showToast(`"${created.name}" portföyü oluşturuldu.`, "success");
        return created;
      },
      renamePortfolio: (portfolioId: string, nextName: string) => {
        store.renamePortfolio(portfolioId, nextName);
        showToast(`Portföy adı "${nextName.trim()}" olarak güncellendi.`, "success");
      },
      deletePortfolio: (
        portfolioId: string,
        targetPortfolioId?: string,
        options?: { deleteHoldings?: boolean },
      ) => {
        const res = store.deletePortfolio(portfolioId, targetPortfolioId, options);
        showToast(
          options?.deleteHoldings && res.removedCount > 0
            ? `Portföy ve içindeki ${res.removedCount} varlık silindi.`
            : "Portföy silindi.",
          "info",
        );
      },
      clearPortfolio: (portfolioId: string) => {
        const res = store.clearPortfolio(portfolioId);
        showToast(
          res.removedCount > 0
            ? `Portföydeki ${res.removedCount} varlık temizlendi.`
            : "Bu portföy zaten boş.",
          "info",
        );
      },
      moveHoldingPortfolio: (holdingId: string, targetPortfolioId: string) => {
        store.moveHoldingPortfolio(holdingId, targetPortfolioId);
        showToast("Varlık seçili portföye taşındı.", "success");
      },
      addCashflow: (input: Omit<CashflowEntryInput, "id">) => {
        const validated = validateCashflowPreflight(input);
        runOrAskDemo((clearDemoFirst) => {
          prepareDemoChoice(clearDemoFirst);
          store.addCashflow(validated);
          showToast(
            isIncomeFlowType(validated.flowType) ? "Gelir kaydı eklendi." : "Gider kaydı eklendi.",
            "success",
          );
        });
      },
      addCashflowWithRecurringTemplate: (
        cashflowInput: Omit<CashflowEntryInput, "id">,
        templateInput: Omit<RecurringCashflowTemplateInput, "id">,
      ) => {
        const validated = validateLinkedCashflowAndTemplatePreflight(cashflowInput, templateInput);
        const message = isIncomeFlowType(validated.cashflow.flowType)
          ? "Düzenli gelir kaydı ve şablonu eklendi."
          : "Düzenli gider kaydı ve şablonu eklendi.";
        if (store.isDemoData) {
          setPendingDemoCommit(() => (clearDemoFirst: boolean) => {
            store.addCashflowWithRecurringTemplate(validated.cashflow, validated.template, {
              clearDemoFirst,
            });
            showToast(message, "success");
          });
          return undefined;
        }
        const created = store.addCashflowWithRecurringTemplate(validated.cashflow, validated.template);
        showToast(message, "success");
        return created;
      },
      removeCashflow: (id: string) => {
        store.removeCashflow(id);
        showToast("Gelir/gider kaydı silindi.", "info");
      },
      updateCashflow: (id: string, patch: CashflowEditPatch) => {
        store.updateCashflow(id, patch);
        showToast("Gelir/gider kaydı güncellendi.", "success");
      },
      addRecurringTemplate: (input: Omit<RecurringCashflowTemplateInput, "id">) => {
        const validated = validateRecurringTemplatePreflight(input);
        if (store.isDemoData) {
          setPendingDemoCommit(() => (clearDemoFirst: boolean) => {
            prepareDemoChoice(clearDemoFirst);
            store.addRecurringTemplate(validated);
            showToast("Düzenli nakit akışı şablonu eklendi.", "success");
          });
          return undefined;
        }
        const created = store.addRecurringTemplate(validated);
        showToast("Düzenli nakit akışı şablonu eklendi.", "success");
        return created;
      },
      removeRecurringTemplate: (id: string) => {
        store.removeRecurringTemplate(id);
        showToast("Düzenli şablon silindi.", "info");
      },
      addQuickEntry: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => {
        runOrAskDemo((clearDemoFirst) => {
          prepareDemoChoice(clearDemoFirst);
          store.addQuickEntry(kind, amount, undefined, portfolioId);
          showToast(
            kind === "CASH_ADD" ? "Hızlı nakit girişi kaydedildi." : "Hızlı varlık girişi kaydedildi.",
            "success",
          );
        });
      },
      updateQuickEntry: (id: string, patch: QuickEntryEditPatch) => {
        store.updateQuickEntry(id, patch);
        showToast("Hızlı kayıt güncellendi.", "success");
      },
      deleteQuickEntry: (id: string) => {
        store.deleteQuickEntry(id);
        showToast("Hızlı kayıt silindi.", "info");
      },
      addNetWorthSnapshot: (snapshot: NetWorthSnapshot) => {
        if (store.isDemoData) {
          setPendingDemoCommit(() => (clearDemoFirst: boolean) => {
            prepareDemoChoice(clearDemoFirst);
            const res = store.addNetWorthSnapshot(snapshot);
            if (!res.skipped) {
              showToast("Aylık net varlık özeti kaydedildi.", "success");
            }
          });
          return { skipped: false };
        }
        const res = store.addNetWorthSnapshot(snapshot);
        if (!res.skipped) {
          showToast("Aylık net varlık özeti kaydedildi.", "success");
        }
        return res;
      },
      updateNetWorthSnapshot: (fingerprint: string, patch: SnapshotEditPatch) => {
        store.updateNetWorthSnapshot(fingerprint, patch);
        showToast("Aylık özet güncellendi.", "success");
      },
      deleteNetWorthSnapshot: (fingerprint: string) => {
        store.deleteNetWorthSnapshot(fingerprint);
        showToast("Aylık özet silindi.", "info");
      },
      addTermDeposit: (input: Omit<TermDepositInput, "id">) => {
        store.addTermDeposit(input);
        showToast("Vadeli mevduat eklendi.", "success");
      },
      updateTermDeposit: (id: string, patch: Partial<Omit<TermDepositInput, "id">>) => {
        store.updateTermDeposit(id, patch);
        showToast("Vadeli mevduat güncellendi.", "success");
      },
      closeTermDeposit: (id: string) => {
        store.closeTermDeposit(id);
        showToast("Vadeli mevduat kapatıldı.", "info");
      },
      deleteTermDeposit: (id: string) => {
        store.deleteTermDeposit(id);
        showToast("Vadeli mevduat silindi.", "info");
      },
      renewTermDeposit: (id: string, payload: RenewTermDepositPayload) => {
        store.renewTermDeposit(id, payload);
        showToast("Vadeli mevduat yenilendi.", "success");
      },
      addDebt: (input: Omit<DebtInput, "id">) => {
        store.addDebt(input);
        showToast("Borç / taksit kaydedildi.", "success");
      },
      updateDebt: (id: string, patch: Partial<Omit<DebtInput, "id">>) => {
        store.updateDebt(id, patch);
        showToast("Borç / taksit güncellendi.", "success");
      },
      payDebt: (
        id: string,
        options: { amount?: string; yearMonth: string; flowDate: string; postToCashflow?: boolean },
      ) => {
        const res = store.payDebt(id, options);
        showToast(res.paidOff ? "Borç tamamen kapandı." : "Taksit / ödeme işlendi.", "success");
      },
      closeDebtEarly: (id: string, reason: "early_closed" | "refunded") => {
        store.closeDebtEarly(id, reason);
        showToast(reason === "refunded" ? "Borç iade olarak kapatıldı." : "Borç erken kapatıldı.", "info");
      },
      deleteDebt: (id: string) => {
        store.deleteDebt(id);
        showToast("Borç / taksit silindi.", "info");
      },
      setIncludeDebtsInNetWorth: (enabled: boolean) => {
        store.setIncludeDebtsInNetWorth(enabled);
        showToast(
          enabled ? "Borçlar net varlıktan düşülüyor." : "Brüt varlık görünümü aktif.",
          "info",
        );
      },
      restoreState: (nextState: Partial<StoredAppState>): boolean => {
        setPendingDemoCommit(null);
        const persisted = store.restoreState(nextState);
        if (persisted === false) {
          showToast(
            "Tarayıcı depolama alanı dolu olduğu için yedek kaydedilemedi. Eski verileri temizleyip tekrar deneyin.",
            "warning",
          );
          return false;
        }
        showToast("Yedek verileri geri yüklendi.", "success");
        return true;
      },
    };
  }, [store, showToast]);

  return {
    ...actions,
    demoConfirmOpen: pendingDemoCommit !== null,
    confirmCleanStart,
    confirmKeepDemo,
    cancelDemoConfirm,
    clearDemoAndStart,
  };
}
