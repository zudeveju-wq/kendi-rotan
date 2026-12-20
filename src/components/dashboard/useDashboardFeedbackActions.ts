"use client";

import { useCallback, useMemo } from "react";
import {
  isIncomeFlowType, type AssetHoldingInput, type CashflowEntryInput, type CorporateActionInput,
  type DebtInput, type DecimalInput, type NetWorthSnapshot, type RecurringCashflowTemplateInput, type TermDepositInput,
} from "@/core/finance";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import type { BulkCommitOptions, BulkCommitStatus } from "@/components/entry/csvCommitOutcome";
import type { CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { tr } from "@/content/tr";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import { formatHistoricalFxRefreshToast } from "./historicalFxReprice";
import type { RenewTermDepositPayload } from "./termDepositWrites";
import { validateLinkedCashflowAndTemplatePreflight } from "./recurringCashflowCommit";
import { validateCashflowPreflight, validateRecurringTemplatePreflight } from "./tryAmountInput";
import type { StoredAppState, usePortfolioStore } from "./usePortfolioStore";
import { useDemoConfirmGuard, type PendingDemoCommit } from "./useDemoConfirmGuard";
import { guardFeedbackActions } from "./feedbackVersionGuard";
import { evaluateVersionWriteGate, VERSION_STALE_BLOCK_MESSAGE } from "@/components/pwa/versionStaleSignal";
import type {
  CashflowEditPatch, HoldingEditPatch, PortfolioTradeEditPatch,
  PortfolioTradeSubmitInput, QuickEntryEditPatch, SnapshotEditPatch,
} from "./recordTypes";

type PortfolioStore = ReturnType<typeof usePortfolioStore>;

/**
 * Temel kullanıcı aksiyonlarını merkezi onay bandına (ActionToastProvider)
 * ve örnek veri modunda temiz başlangıç onayına bağlayan ince sarmalayıcı.
 */
export function useDashboardFeedbackActions(
  store: PortfolioStore,
  showToast: (message: string, tone?: ActionToastTone) => void,
) {
  const {
    demoConfirmOpen,
    setPendingDemoCommit,
    confirmCleanStart,
    confirmKeepDemo,
    cancelDemoConfirm,
    prepareDemoChoice,
  } = useDemoConfirmGuard({
    externalAdoptSeq: store.externalAdoptSeq,
    isDemoDataNow: store.isDemoDataNow,
    clearDemoData: store.clearDemoData,
    exitDemoMode: store.exitDemoMode,
    showToast,
  });

  const clearDemoAndStart = useCallback(() => {
    const gate = evaluateVersionWriteGate();
    if (gate.blocked) {
      showToast(gate.message ?? VERSION_STALE_BLOCK_MESSAGE, "info");
      return;
    }
    setPendingDemoCommit(null);
    store.clearDemoData();
    showToast(tr.demoMode.clearedToast, "info");
  }, [setPendingDemoCommit, showToast, store]);

  const actions = useMemo(() => {
    const runOrAskDemo = (commit: PendingDemoCommit) => {
      if (store.isDemoData) {
        setPendingDemoCommit(() => commit);
        return true;
      }
      commit(false);
      return false;
    };

    return guardFeedbackActions({
      addHolding: (input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => {
        runOrAskDemo((clearDemoFirst) => {
          if (!prepareDemoChoice(clearDemoFirst)) return;
          store.addHolding(input);
          showToast(`${input.symbol.trim().toUpperCase()} portföye eklendi.`, "success");
        });
      },
      addBulkAssets: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions): BulkCommitStatus => {
        if (items.length === 0) return "rejected";
        const commitItems = (clearDemoFirst: boolean): boolean => {
          if (!prepareDemoChoice(clearDemoFirst)) return false;
          const result = store.addBulkAssets(items);
          if (!result) return false;
          const assetCount = result.createdHoldings.length + result.updatedHoldings.length;
          const tradeCount = result.importedTradeCount ?? items.length;
          const warn = result.warnings.length > 0 ? ` (${result.warnings.length} uyarı)` : "";
          const msg = items.length === 1 && assetCount <= 1
            ? `${items[0].symbol.trim().toUpperCase()} varlığı kaydedildi.${warn}`
            : tradeCount > assetCount && assetCount > 0
              ? `${tradeCount} işlem ${assetCount} varlık altında kaydedildi.${warn}`
              : `${assetCount || items.length} varlık portföye kaydedildi.${warn}`;
          if (!options?.silentSuccess) showToast(msg, "success");
          options?.onCommitted?.();
          return true;
        };
        if (store.isDemoData) {
          setPendingDemoCommit(() => (clearDemoFirst: boolean) => { if (!commitItems(clearDemoFirst)) options?.onCancelled?.(); }, options?.onCancelled);
          return "pending_confirmation";
        }
        return commitItems(false) ? "written" : "rejected";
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
        const postGate = evaluateVersionWriteGate();
        if (postGate.blocked) {
          showToast(postGate.message ?? VERSION_STALE_BLOCK_MESSAGE, "info");
          return summary;
        }
        const toast = formatHistoricalFxRefreshToast(summary, holdingId ? "holding" : "portfolio");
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
          if (!prepareDemoChoice(clearDemoFirst)) return;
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
            if (!prepareDemoChoice(clearDemoFirst)) return;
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
      reviseRecurringTemplate: (templateId: string, effectiveFromMonth: string, newAmount: DecimalInput): boolean => {
        store.reviseRecurringTemplate(templateId, effectiveFromMonth, newAmount);
        showToast("Düzenli şablon tutarı güncellendi.", "success");
        return true;
      },
      toggleRecurringTemplate: (templateId: string) => {
        store.toggleRecurringTemplate(templateId);
      },
      addCustomCashflowCategory: (name: string, flow: CustomCategoryFlow) =>
        store.addCustomCashflowCategory(name, flow),
      updateFireSettings: (patch: Partial<StoredAppState["fireSettings"]>) => {
        store.updateFireSettings(patch);
      },
      resetToDemo: () => {
        setPendingDemoCommit(null);
        store.resetToDemo();
      },
      clearAllData: () => {
        setPendingDemoCommit(null);
        store.clearAllData();
      },
      undoLastDelete: () => {
        store.undoLastDelete();
      },
      addQuickEntry: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => {
        runOrAskDemo((clearDemoFirst) => {
          if (!prepareDemoChoice(clearDemoFirst)) return;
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
            if (!prepareDemoChoice(clearDemoFirst)) return;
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
            store.getLastRestoreError() ??
              "Yedek verisi doğrulanamadığı veya depolamaya yazılamadığı için geri yüklenemedi. Mevcut verileriniz korundu.",
            "warning",
          );
          return false;
        }
        showToast("Yedek verileri geri yüklendi.", "success");
        return true;
      },
    }, showToast);
  }, [prepareDemoChoice, setPendingDemoCommit, store, showToast]);

  return {
    ...actions,
    demoConfirmOpen,
    confirmCleanStart,
    confirmKeepDemo,
    cancelDemoConfirm,
    clearDemoAndStart,
  };
}
