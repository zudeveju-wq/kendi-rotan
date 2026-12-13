import {
  applyCorporateAction,
  type CorporateActionInput,
  type CorporateActionRecord,
} from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { cloneRecord } from "./recordList";
import type { HoldingRecord, UndoEntry } from "./recordTypes";

export interface ApplyCorporateActionStateResult {
  state: StoredAppState;
  holding: HoldingRecord;
  action: CorporateActionRecord;
  undo: UndoEntry;
}

/**
 * Kurumsal işlemi (bedelsiz / bölünme / bedelli) state içindeki hedef varlığa uygular
 * ve tek tıkla geri alma (UndoEntry) kaydı üretir.
 */
export function applyCorporateActionInState(
  state: StoredAppState,
  holdingId: string,
  input: CorporateActionInput,
  options?: { actionId?: string; nowIso?: string },
): ApplyCorporateActionStateResult {
  const index = state.holdings.findIndex((item) => item.id === holdingId);
  if (index < 0) {
    throw new Error("Varlık kaydı bulunamadı.");
  }
  const previous = state.holdings[index];
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const actionId =
    options?.actionId ??
    `ca-${Date.now().toString(36)}-${(previous.corporateActions?.length ?? 0) + 1}`;

  const result = applyCorporateAction(previous, input, {
    actionId,
    nowIso,
    fallbackUsdTryRate: state.usdTryRate,
  });

  const holdings = state.holdings.slice();
  holdings[index] = result.holding;

  const undo: UndoEntry = {
    kind: "corporateAction",
    index,
    holdingId: previous.id,
    previousHolding: cloneRecord(previous),
    actionLabel:
      input.kind === "bonus"
        ? "Bedelsiz"
        : input.kind === "split"
          ? "Bölünme"
          : "Bedelli",
  };

  return {
    state: { ...state, isDemoData: false, holdings },
    holding: result.holding,
    action: result.action,
    undo,
  };
}
