"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  createCustomPortfolio,
  deleteCustomPortfolio,
  moveHoldingToPortfolio,
  renameCustomPortfolio,
  sanitizeCustomPortfolios,
  type CustomPortfolio,
} from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";
import type { HoldingRecord } from "./recordTypes";

function createPortfolioId(): string {
  const stamp = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 10000).toString(36);
  return `pf-${stamp}-${rand}`;
}

function stampMovedHoldings(
  previous: readonly HoldingRecord[],
  next: readonly HoldingRecord[],
  updatedAt: string,
): HoldingRecord[] {
  const prevById = new Map(previous.map((item) => [item.id, item.portfolioId]));
  return next.map((item) =>
    prevById.get(item.id) !== item.portfolioId ? { ...item, updatedAt } : item,
  );
}

export function useCustomPortfolioActions(
  stateRef: MutableRefObject<StoredAppState>,
  setState: Dispatch<SetStateAction<StoredAppState>>,
  renderedPortfolios?: readonly CustomPortfolio[],
) {
  const portfolios = sanitizeCustomPortfolios(renderedPortfolios ?? stateRef.current.portfolios);

  const createPortfolio = useCallback(
    (name: string): CustomPortfolio => {
      const id = createPortfolioId();
      const nowIso = new Date().toISOString();
      const apply = (prev: StoredAppState) => {
        const res = createCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          name,
          id,
          nowIso,
          nowIso,
        );
        return { state: { ...prev, portfolios: res.portfolios }, created: res.created };
      };
      const preview = apply(stateRef.current);
      stateRef.current = preview.state;
      setState((prev) => {
        try {
          return apply(prev).state;
        } catch {
          return prev;
        }
      });
      return preview.created;
    },
    [setState, stateRef],
  );

  const renamePortfolio = useCallback(
    (portfolioId: string, nextName: string) => {
      const updatedAt = new Date().toISOString();
      const apply = (prev: StoredAppState): StoredAppState => ({
        ...prev,
        portfolios: renameCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          portfolioId,
          nextName,
          updatedAt,
        ),
      });
      stateRef.current = apply(stateRef.current);
      setState((prev) => {
        try {
          return apply(prev);
        } catch {
          return prev;
        }
      });
    },
    [setState, stateRef],
  );

  const deletePortfolio = useCallback(
    (portfolioId: string, targetPortfolioId?: string) => {
      const updatedAt = new Date().toISOString();
      const apply = (prev: StoredAppState): StoredAppState => {
        const res = deleteCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          prev.holdings,
          portfolioId,
          targetPortfolioId,
        );
        return {
          ...prev,
          portfolios: res.portfolios,
          holdings: stampMovedHoldings(prev.holdings, res.holdings, updatedAt),
        };
      };
      stateRef.current = apply(stateRef.current);
      setState((prev) => {
        try {
          return apply(prev);
        } catch {
          return prev;
        }
      });
    },
    [setState, stateRef],
  );

  const moveHoldingPortfolio = useCallback(
    (holdingId: string, targetPortfolioId: string) => {
      const updatedAt = new Date().toISOString();
      const apply = (prev: StoredAppState): StoredAppState => {
        const moved = moveHoldingToPortfolio(
          prev.holdings,
          sanitizeCustomPortfolios(prev.portfolios),
          holdingId,
          targetPortfolioId,
        );
        return {
          ...prev,
          holdings: stampMovedHoldings(prev.holdings, moved, updatedAt),
        };
      };
      stateRef.current = apply(stateRef.current);
      setState((prev) => {
        try {
          return apply(prev);
        } catch {
          return prev;
        }
      });
    },
    [setState, stateRef],
  );

  return {
    portfolios,
    createPortfolio,
    renamePortfolio,
    deletePortfolio,
    moveHoldingPortfolio,
  };
}
