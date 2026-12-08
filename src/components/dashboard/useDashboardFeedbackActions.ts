"use client";

import { useMemo } from "react";
import { isIncomeFlowType, type AssetHoldingInput, type CashflowEntryInput, type NetWorthSnapshot, type RecurringCashflowTemplateInput } from "@/core/finance";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { StoredAppState, usePortfolioStore } from "./usePortfolioStore";
import type {
  CashflowEditPatch,
  HoldingEditPatch,
  PortfolioTradeSubmitInput,
  QuickEntryEditPatch,
  SnapshotEditPatch,
} from "./recordTypes";

type PortfolioStore = ReturnType<typeof usePortfolioStore>;

/**
 * Temel kullanıcı aksiyonlarını merkezi onay bandına (ActionToastProvider) bağlayan ince sarmalayıcı.
 */
export function useDashboardFeedbackActions(
  store: PortfolioStore,
  showToast: (message: string, tone?: ActionToastTone) => void,
) {
  return useMemo(
    () => ({
      addHolding: (input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => {
        store.addHolding(input);
        showToast(`${input.symbol.trim().toUpperCase()} portföye eklendi.`, "success");
      },
      addBulkAssets: (items: readonly BulkHoldingCommitInput[]) => {
        if (items.length === 0) return;
        store.addBulkAssets(items);
        showToast(
          items.length === 1
            ? `${items[0].symbol.trim().toUpperCase()} varlığı kaydedildi.`
            : `${items.length} varlık portföye kaydedildi.`,
          "success",
        );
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
        const result = store.recordTrade(input);
        const sym = input.symbol.trim().toUpperCase();
        showToast(
          input.side === "buy" ? `${sym} alış işlemi kaydedildi.` : `${sym} satış işlemi kaydedildi.`,
          "success",
        );
        return result;
      },
      deleteTrade: (holdingId: string, tradeId: string) => {
        store.deleteTrade(holdingId, tradeId);
        showToast("İşlem kaydı silindi.", "info");
      },
      createPortfolio: (name: string) => {
        const created = store.createPortfolio(name);
        showToast(`"${created.name}" portföyü oluşturuldu.`, "success");
        return created;
      },
      renamePortfolio: (portfolioId: string, nextName: string) => {
        store.renamePortfolio(portfolioId, nextName);
        showToast(`Portföy adı "${nextName.trim()}" olarak güncellendi.`, "success");
      },
      deletePortfolio: (portfolioId: string, targetPortfolioId?: string) => {
        store.deletePortfolio(portfolioId, targetPortfolioId);
        showToast("Portföy silindi.", "info");
      },
      moveHoldingPortfolio: (holdingId: string, targetPortfolioId: string) => {
        store.moveHoldingPortfolio(holdingId, targetPortfolioId);
        showToast("Varlık seçili portföye taşındı.", "success");
      },
      addCashflow: (input: Omit<CashflowEntryInput, "id">) => {
        store.addCashflow(input);
        showToast(
          isIncomeFlowType(input.flowType) ? "Gelir kaydı eklendi." : "Gider kaydı eklendi.",
          "success",
        );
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
        const created = store.addRecurringTemplate(input);
        showToast("Düzenli nakit akışı şablonu eklendi.", "success");
        return created;
      },
      removeRecurringTemplate: (id: string) => {
        store.removeRecurringTemplate(id);
        showToast("Düzenli şablon silindi.", "info");
      },
      addQuickEntry: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => {
        store.addQuickEntry(kind, amount, undefined, portfolioId);
        showToast(
          kind === "CASH_ADD" ? "Hızlı nakit girişi kaydedildi." : "Hızlı varlık girişi kaydedildi.",
          "success",
        );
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
      restoreState: (nextState: Partial<StoredAppState>) => {
        store.restoreState(nextState);
        showToast("Yedek verileri geri yüklendi.", "success");
      },
    }),
    [store, showToast],
  );
}
