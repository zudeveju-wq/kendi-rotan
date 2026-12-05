"use client";

import { useEffect, useRef, useSyncExternalStore, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  commitBesBasketTemplate,
  getBesBasketTemplate,
  subscribeBesBasketTemplate,
} from "@/components/dashboard/besBasketTemplateBridge";
import type { BesBasketTemplate } from "@/components/dashboard/portfolioStoreDefaults";
import { sameBesBasketTemplate } from "@/components/dashboard/recordSanitizers";
import {
  besTemplateFromDrafts,
  isBlankBesDraft,
  seedBesFundDrafts,
  type BesFundDraft,
} from "./besBasketDraft";

function subscribeBridge(listener: () => void): () => void {
  return subscribeBesBasketTemplate(listener);
}

export function useBesBasketMemory(params: {
  initialFundCount: number;
  savedTemplate?: BesBasketTemplate | null;
  onSaveTemplate?: (template: BesBasketTemplate) => void;
  userEditedRef: MutableRefObject<boolean>;
  funds: readonly BesFundDraft[];
  setFunds: Dispatch<SetStateAction<BesFundDraft[]>>;
  setKeySeed: Dispatch<SetStateAction<number>>;
  includeState: boolean;
  setIncludeState: Dispatch<SetStateAction<boolean>>;
  stateSymbol: string;
  setStateSymbol: Dispatch<SetStateAction<string>>;
  setStatePrice: Dispatch<SetStateAction<string>>;
}): void {
  const bridged = useSyncExternalStore(subscribeBridge, getBesBasketTemplate, () => null);
  const saved = params.savedTemplate !== undefined ? params.savedTemplate : bridged;
  const persist = params.onSaveTemplate ?? commitBesBasketTemplate;
  const hydratedRef = useRef(false);
  const skipPersistRef = useRef(true);
  const {
    initialFundCount,
    userEditedRef,
    funds,
    setFunds,
    setKeySeed,
    includeState,
    setIncludeState,
    stateSymbol,
    setStateSymbol,
    setStatePrice,
  } = params;

  useEffect(() => {
    if (userEditedRef.current || initialFundCount > 0 || !saved?.funds.length) return;
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    if (!isBlankBesDraft(funds)) return;
    setFunds(seedBesFundDrafts(saved.funds.map((row) => ({ symbol: row.symbol, weightPercent: row.weightPercent }))));
    setKeySeed(saved.funds.length + 1);
    setIncludeState(saved.includeStateContribution);
    setStateSymbol(saved.stateSymbol);
    setStatePrice("");
  }, [
    funds,
    initialFundCount,
    saved,
    setFunds,
    setIncludeState,
    setKeySeed,
    setStatePrice,
    setStateSymbol,
    userEditedRef,
  ]);

  useEffect(() => {
    if (skipPersistRef.current) {
      skipPersistRef.current = false;
      return;
    }
    const next = besTemplateFromDrafts(funds, includeState, stateSymbol);
    if (!next || sameBesBasketTemplate(saved, next)) return;
    persist(next);
  }, [funds, includeState, persist, saved, stateSymbol]);
}
