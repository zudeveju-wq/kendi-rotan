"use client";

import { useCallback, type MutableRefObject, type SetStateAction } from "react";
import type { TermDepositInput, TermDepositRecord } from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";
import {
  addTermDepositToState,
  closeTermDepositInState,
  deleteTermDepositFromState,
  renewTermDepositInState,
  updateTermDepositInState,
  type RenewTermDepositPayload,
} from "./termDepositWrites";

export function useTermDepositActions(
  latestStateRef: MutableRefObject<StoredAppState>,
  setUserState: (updater: SetStateAction<StoredAppState>) => void,
) {
  const addTermDeposit = useCallback(
    (input: Omit<TermDepositInput, "id"> & { id?: string }): TermDepositRecord => {
      const preview = addTermDepositToState(latestStateRef.current, input);
      latestStateRef.current = preview.state;
      setUserState((prev) => addTermDepositToState(prev, { ...input, id: preview.created.id }).state);
      return preview.created;
    },
    [latestStateRef, setUserState],
  );

  const updateTermDeposit = useCallback(
    (id: string, patch: Partial<Omit<TermDepositInput, "id">>) => {
      const nowIso = new Date().toISOString();
      latestStateRef.current = updateTermDepositInState(latestStateRef.current, id, patch, nowIso);
      setUserState((prev) => updateTermDepositInState(prev, id, patch, nowIso));
    },
    [latestStateRef, setUserState],
  );

  const closeTermDeposit = useCallback(
    (id: string) => {
      const nowIso = new Date().toISOString();
      latestStateRef.current = closeTermDepositInState(latestStateRef.current, id, nowIso);
      setUserState((prev) => closeTermDepositInState(prev, id, nowIso));
    },
    [latestStateRef, setUserState],
  );

  const deleteTermDeposit = useCallback(
    (id: string) => {
      const nowIso = new Date().toISOString();
      latestStateRef.current = deleteTermDepositFromState(latestStateRef.current, id, nowIso);
      setUserState((prev) => deleteTermDepositFromState(prev, id, nowIso));
    },
    [latestStateRef, setUserState],
  );

  const renewTermDeposit = useCallback(
    (id: string, payload: RenewTermDepositPayload): TermDepositRecord | null => {
      const nowIso = new Date().toISOString();
      const preview = renewTermDepositInState(latestStateRef.current, id, payload, nowIso);
      if (!preview.renewed) return null;
      latestStateRef.current = preview.state;
      setUserState((prev) => renewTermDepositInState(prev, id, payload, nowIso).state);
      return preview.renewed;
    },
    [latestStateRef, setUserState],
  );

  return {
    addTermDeposit,
    updateTermDeposit,
    closeTermDeposit,
    deleteTermDeposit,
    renewTermDeposit,
  };
}
