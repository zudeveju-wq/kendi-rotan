"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import {
  createCustomPortfolio,
  deleteCustomPortfolio,
  moveHoldingToPortfolio,
  renameCustomPortfolio,
  sanitizeCustomPortfolios,
  type CustomPortfolio,
} from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";

function createPortfolioId(): string {
  const stamp = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 10000).toString(36);
  return `pf-${stamp}-${rand}`;
}

export function useCustomPortfolioActions(
  state: StoredAppState,
  setState: Dispatch<SetStateAction<StoredAppState>>,
) {
  const portfolios = sanitizeCustomPortfolios(state.portfolios);

  const createPortfolio = useCallback(
    (name: string): CustomPortfolio => {
      const id = createPortfolioId();
      const createdAt = new Date().toISOString();
      const result = createCustomPortfolio(portfolios, name, id, createdAt);
      setState((prev) => ({
        ...prev,
        portfolios: createCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          name,
          id,
          createdAt,
        ).portfolios,
      }));
      return result.created;
    },
    [portfolios, setState],
  );

  const renamePortfolio = useCallback(
    (portfolioId: string, nextName: string) => {
      renameCustomPortfolio(portfolios, portfolioId, nextName);
      setState((prev) => ({
        ...prev,
        portfolios: renameCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          portfolioId,
          nextName,
        ),
      }));
    },
    [portfolios, setState],
  );

  const deletePortfolio = useCallback(
    (portfolioId: string, targetPortfolioId?: string) => {
      deleteCustomPortfolio(portfolios, state.holdings, portfolioId, targetPortfolioId);
      setState((prev) => {
        const res = deleteCustomPortfolio(
          sanitizeCustomPortfolios(prev.portfolios),
          prev.holdings,
          portfolioId,
          targetPortfolioId,
        );
        return {
          ...prev,
          portfolios: res.portfolios,
          holdings: res.holdings,
        };
      });
    },
    [portfolios, setState, state.holdings],
  );

  const moveHoldingPortfolio = useCallback(
    (holdingId: string, targetPortfolioId: string) => {
      moveHoldingToPortfolio(state.holdings, portfolios, holdingId, targetPortfolioId);
      setState((prev) => ({
        ...prev,
        holdings: moveHoldingToPortfolio(
          prev.holdings,
          sanitizeCustomPortfolios(prev.portfolios),
          holdingId,
          targetPortfolioId,
        ),
      }));
    },
    [portfolios, setState, state.holdings],
  );

  return {
    portfolios,
    createPortfolio,
    renamePortfolio,
    deletePortfolio,
    moveHoldingPortfolio,
  };
}
