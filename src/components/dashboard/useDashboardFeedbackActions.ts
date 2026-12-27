"use client";

import { useMemo } from "react";
import {
  isIncomeFlowType, type AssetHoldingInput, type CashflowEntryInput, type CorporateActionInput,
  type DebtInput, type DecimalInput, type NetWorthSnapshot, type RecurringCashflowTemplateInput, type TermDepositInput,
} from "@/core/finance";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import type { BulkCommitOptions, BulkCommitStatus } from "@/components/entry/csvCommitOutcome";
import type { CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { DRIVE_CLEAR_STORAGE_ERROR_MESSAGE } from "@/components/backup/driveClearHold";
import type { DriveRestoreOptions } from "@/components/backup/driveContinueExecution";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import { formatHistoricalFxRefreshToast } from "./historicalFxReprice";
import type { RenewTermDepositPayload } from "./termDepositWrites";
import { validateLinkedCashflowAndTemplatePreflight } from "./recurringCashflowCommit";
import { validateCashflowPreflight, validateRecurringTemplatePreflight } from "./tryAmountInput";
import type { StoredAppState, usePortfolioStore } from "./usePortfolioStore";
import { guardFeedbackActions } from "./feedbackVersionGuard";
import { evaluateVersionWriteGate, VERSION_STALE_BLOCK_MESSAGE } from "@/components/pwa/versionStaleSignal";
import type {
  CashflowEditPatch, HoldingEditPatch, PortfolioTradeEditPatch,
  PortfolioTradeSubmitInput, QuickEntryEditPatch, SnapshotEditPatch,
} from "./recordTypes";

type PortfolioStore = ReturnType<typeof usePortfolioStore>;

/**
 * Temel kullanıcı aksiyonlarını merkezi onay bandına (ActionToastProvider) bağlayan ince sarmalayıcı.
 */
export function useDashboardFeedbackActions(
  store: PortfolioStore,
  showToast: (message: string, tone?: ActionToastTone) => void,
) {
  return useMemo(() => {
    return guardFeedbackActions((emitToast) => ({
      addHolding: (input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => {
        store.addHolding(input);
        emitToast(`${input.symbol.trim().toUpperCase()} portföye eklendi.`, "success");
      },
      addBulkAssets: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions): BulkCommitStatus => {
        if (items.length === 0) return "rejected";
        const result = store.addBulkAssets(items);
        if (!result) {
          options?.onCancelled?.();
          return "rejected";
        }
        const assetCount = result.createdHoldings.length + result.updatedHoldings.length;
        const tradeCount = result.importedTradeCount ?? items.length;
        const warn = result.warnings.length > 0 ? ` (${result.warnings.length} uyarı)` : "";
        const msg = items.length === 1 && assetCount <= 1
          ? `${items[0].symbol.trim().toUpperCase()} varlığı kaydedildi.${warn}`
          : tradeCount > assetCount && assetCount > 0
            ? `${tradeCount} işlem ${assetCount} varlık altında kaydedildi.${warn}`
            : `${assetCount || items.length} varlık portföye kaydedildi.${warn}`;
        if (!options?.silentSuccess) emitToast(msg, "success");
        options?.onCommitted?.();
        return "written";
      },
      updateHolding: (id: string, patch: HoldingEditPatch) => {
        store.updateHolding(id, patch);
        emitToast("Varlık bilgileri güncellendi.", "success");
      },
      removeHolding: (id: string) => {
        store.removeHolding(id);
        emitToast("Varlık portföyden silindi.", "info");
      },
      recordTrade: (input: PortfolioTradeSubmitInput) => {
        const sym = input.symbol.trim().toUpperCase();
        const msg =
          input.side === "buy" ? `${sym} alış işlemi kaydedildi.` : `${sym} satış işlemi kaydedildi.`;
        const result = store.recordTrade(input);
        emitToast(msg, "success");
        return result;
      },
      updateTrade: (holdingId: string, tradeId: string, patch: PortfolioTradeEditPatch) => {
        const result = store.updateTrade(holdingId, tradeId, patch);
        emitToast("İşlem kaydı güncellendi.", "success");
        return result;
      },
      deleteTrade: (holdingId: string, tradeId: string) => {
        store.deleteTrade(holdingId, tradeId);
        emitToast("İşlem kaydı silindi.", "info");
      },
      refreshHistoricalFx: async (holdingId?: string) => {
        const summary = await store.refreshHistoricalFx(holdingId);
        const postGate = evaluateVersionWriteGate();
        if (postGate.blocked) {
          emitToast(postGate.message ?? VERSION_STALE_BLOCK_MESSAGE, "info");
          return summary;
        }
        const toast = formatHistoricalFxRefreshToast(summary, holdingId ? "holding" : "portfolio");
        emitToast(toast.message, toast.tone);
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
        emitToast(`${holding.symbol}: ${label} uygulandı.`, "success");
        return holding;
      },
      createPortfolio: (name: string, portfolioType?: Parameters<typeof store.createPortfolio>[1]) => {
        const created = store.createPortfolio(name, portfolioType);
        emitToast(`"${created.name}" portföyü oluşturuldu.`, "success");
        return created;
      },
      renamePortfolio: (portfolioId: string, nextName: string) => {
        store.renamePortfolio(portfolioId, nextName);
        emitToast(`Portföy adı "${nextName.trim()}" olarak güncellendi.`, "success");
      },
      deletePortfolio: (
        portfolioId: string,
        targetPortfolioId?: string,
        options?: { deleteHoldings?: boolean },
      ) => {
        const res = store.deletePortfolio(portfolioId, targetPortfolioId, options);
        emitToast(
          options?.deleteHoldings && res.removedCount > 0
            ? `Portföy ve içindeki ${res.removedCount} varlık silindi.`
            : "Portföy silindi.",
          "info",
        );
      },
      clearPortfolio: (portfolioId: string) => {
        const res = store.clearPortfolio(portfolioId);
        emitToast(
          res.removedCount > 0
            ? `Portföydeki ${res.removedCount} varlık temizlendi.`
            : "Bu portföy zaten boş.",
          "info",
        );
      },
      moveHoldingPortfolio: (holdingId: string, targetPortfolioId: string) => {
        store.moveHoldingPortfolio(holdingId, targetPortfolioId);
        emitToast("Varlık seçili portföye taşındı.", "success");
      },
      addCashflow: (input: Omit<CashflowEntryInput, "id">) => {
        const validated = validateCashflowPreflight(input);
        store.addCashflow(validated);
        emitToast(
          isIncomeFlowType(validated.flowType) ? "Gelir kaydı eklendi." : "Gider kaydı eklendi.",
          "success",
        );
      },
      addCashflowWithRecurringTemplate: (
        cashflowInput: Omit<CashflowEntryInput, "id">,
        templateInput: Omit<RecurringCashflowTemplateInput, "id">,
      ) => {
        const validated = validateLinkedCashflowAndTemplatePreflight(cashflowInput, templateInput);
        const message = isIncomeFlowType(validated.cashflow.flowType)
          ? "Düzenli gelir kaydı ve şablonu eklendi."
          : "Düzenli gider kaydı ve şablonu eklendi.";
        try {
          const created = store.addCashflowWithRecurringTemplate(validated.cashflow, validated.template);
          emitToast(message, "success");
          return created;
        } catch (err) {
          emitToast(
            err instanceof Error ? err.message : "Kayıt cihaz depolamasına yazılamadı.",
            "warning",
          );
          return undefined;
        }
      },
      removeCashflow: (id: string) => {
        store.removeCashflow(id);
        emitToast("Gelir/gider kaydı silindi.", "info");
      },
      updateCashflow: (id: string, patch: CashflowEditPatch) => {
        store.updateCashflow(id, patch);
        emitToast("Gelir/gider kaydı güncellendi.", "success");
      },
      addRecurringTemplate: (input: Omit<RecurringCashflowTemplateInput, "id">) => {
        const validated = validateRecurringTemplatePreflight(input);
        const created = store.addRecurringTemplate(validated);
        emitToast("Düzenli nakit akışı şablonu eklendi.", "success");
        return created;
      },
      removeRecurringTemplate: (id: string) => {
        store.removeRecurringTemplate(id);
        emitToast("Düzenli şablon silindi.", "info");
      },
      reviseRecurringTemplate: (templateId: string, effectiveFromMonth: string, newAmount: DecimalInput): boolean => {
        store.reviseRecurringTemplate(templateId, effectiveFromMonth, newAmount);
        emitToast("Düzenli şablon tutarı güncellendi.", "success");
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
      clearAllData: () => {
        const cleared = store.clearAllData();
        if (!cleared) {
          emitToast(DRIVE_CLEAR_STORAGE_ERROR_MESSAGE, "warning");
        }
        return cleared;
      },
      undoLastDelete: () => {
        store.undoLastDelete();
      },
      addQuickEntry: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => {
        store.addQuickEntry(kind, amount, undefined, portfolioId);
        emitToast(
          kind === "CASH_ADD" ? "Hızlı nakit girişi kaydedildi." : "Hızlı varlık girişi kaydedildi.",
          "success",
        );
      },
      updateQuickEntry: (id: string, patch: QuickEntryEditPatch) => {
        store.updateQuickEntry(id, patch);
        emitToast("Hızlı kayıt güncellendi.", "success");
      },
      deleteQuickEntry: (id: string) => {
        store.deleteQuickEntry(id);
        emitToast("Hızlı kayıt silindi.", "info");
      },
      addNetWorthSnapshot: (snapshot: NetWorthSnapshot) => {
        const res = store.addNetWorthSnapshot(snapshot);
        if (!res.skipped) {
          emitToast("Aylık net varlık özeti kaydedildi.", "success");
        }
        return res;
      },
      updateNetWorthSnapshot: (fingerprint: string, patch: SnapshotEditPatch) => {
        store.updateNetWorthSnapshot(fingerprint, patch);
        emitToast("Aylık özet güncellendi.", "success");
      },
      deleteNetWorthSnapshot: (fingerprint: string) => {
        store.deleteNetWorthSnapshot(fingerprint);
        emitToast("Aylık özet silindi.", "info");
      },
      addTermDeposit: (input: Omit<TermDepositInput, "id">) => {
        store.addTermDeposit(input);
        emitToast("Vadeli mevduat eklendi.", "success");
      },
      updateTermDeposit: (id: string, patch: Partial<Omit<TermDepositInput, "id">>) => {
        store.updateTermDeposit(id, patch);
        emitToast("Vadeli mevduat güncellendi.", "success");
      },
      closeTermDeposit: (id: string) => {
        store.closeTermDeposit(id);
        emitToast("Vadeli mevduat kapatıldı.", "info");
      },
      deleteTermDeposit: (id: string) => {
        store.deleteTermDeposit(id);
        emitToast("Vadeli mevduat silindi.", "info");
      },
      renewTermDeposit: (id: string, payload: RenewTermDepositPayload) => {
        store.renewTermDeposit(id, payload);
        emitToast("Vadeli mevduat yenilendi.", "success");
      },
      addDebt: (input: Omit<DebtInput, "id">) => {
        store.addDebt(input);
        emitToast("Borç / taksit kaydedildi.", "success");
      },
      updateDebt: (id: string, patch: Partial<Omit<DebtInput, "id">>) => {
        store.updateDebt(id, patch);
        emitToast("Borç / taksit güncellendi.", "success");
      },
      payDebt: (
        id: string,
        options: { amount?: string; yearMonth: string; flowDate: string; postToCashflow?: boolean },
      ) => {
        const res = store.payDebt(id, options);
        emitToast(res.paidOff ? "Borç tamamen kapandı." : "Taksit / ödeme işlendi.", "success");
      },
      closeDebtEarly: (id: string, reason: "early_closed" | "refunded") => {
        store.closeDebtEarly(id, reason);
        emitToast(reason === "refunded" ? "Borç iade olarak kapatıldı." : "Borç erken kapatıldı.", "info");
      },
      deleteDebt: (id: string) => {
        store.deleteDebt(id);
        emitToast("Borç / taksit silindi.", "info");
      },
      setIncludeDebtsInNetWorth: (enabled: boolean) => {
        store.setIncludeDebtsInNetWorth(enabled);
        emitToast(
          enabled ? "Borçlar net varlıktan düşülüyor." : "Brüt varlık görünümü aktif.",
          "info",
        );
      },
      restoreState: (nextState: Partial<StoredAppState>, restoreOptions?: DriveRestoreOptions): boolean => {
        const persisted = store.restoreState(nextState, restoreOptions);
        if (persisted === false) {
          emitToast(
            store.getLastRestoreError() ??
              "Yedek verisi doğrulanamadığı veya depolamaya yazılamadığı için geri yüklenemedi. Mevcut verileriniz korundu.",
            "warning",
          );
          return false;
        }
        if (!restoreOptions?.skipEmergencySnapshot) {
          emitToast("Yedek verileri geri yüklendi.", "success");
        }
        return true;
      },
    }), showToast);
  }, [store, showToast]);
}
