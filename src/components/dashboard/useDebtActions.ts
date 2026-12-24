"use client";

import { useCallback, useEffect, useRef, type MutableRefObject, type SetStateAction } from "react";
import type { DebtInput, DebtRecord } from "@/core/finance";
import { evaluateVersionWriteGate, subscribeVersionSignal } from "@/components/pwa/versionStaleSignal";
import { isBrowserOnline } from "@/components/backup/driveAutoSyncHelpers";
import { readDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import {
  DRIVE_STARTUP_GATE_TIMEOUT_MS,
  getDriveStartupGateSnapshot,
  subscribeDriveStartupGate,
} from "@/components/backup/driveStartupGateSignal";
import { isEmbeddedWebView, isGoogleDriveConfigured } from "@/lib/backup/googleDriveBackup";
import { getTodayIsoDate, type StoredAppState } from "./portfolioStoreDefaults";
import {
  addDebtToState,
  closeDebtEarlyInState,
  deleteDebtFromState,
  payDebtInState,
  processDueAutoPayDebts,
  updateDebtInState,
  type PayDebtOptions,
} from "./debtWrites";

export function useDebtActions(
  latestStateRef: MutableRefObject<StoredAppState>,
  setUserState: (updater: SetStateAction<StoredAppState>) => void,
  hydrated = false,
  setAutoPayState?: (updater: SetStateAction<StoredAppState>) => void,
) {
  const lastRunGenerationRef = useRef(-1);

  useEffect(() => {
    if (!hydrated) return;
    const applyState = setAutoPayState ?? setUserState;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const clearGateTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const runDueAutoPay = (generation: number) => {
      if (lastRunGenerationRef.current >= generation) return;
      const gate = evaluateVersionWriteGate();
      if (gate.blocked) return;
      lastRunGenerationRef.current = generation;
      const todayIso = getTodayIsoDate();
      const nowIso = new Date().toISOString();
      const preview = processDueAutoPayDebts(latestStateRef.current, todayIso, nowIso);
      if (preview.processedCount > 0 || preview.addedCashflowCount > 0) {
        latestStateRef.current = preview.state;
        applyState((prev) => processDueAutoPayDebts(prev, todayIso, nowIso).state);
      }
    };

    const shouldWaitForDrive =
      readDriveAutoSyncEnabled() &&
      isGoogleDriveConfigured() &&
      !isEmbeddedWebView() &&
      isBrowserOnline();

    const armGateTimer = () => {
      clearGateTimer();
      timerId = setTimeout(() => {
        timerId = null;
        if (getDriveStartupGateSnapshot().phase === "waiting") {
          runDueAutoPay(getDriveStartupGateSnapshot().generation);
        }
      }, DRIVE_STARTUP_GATE_TIMEOUT_MS);
    };

    const handleGateSnapshot = () => {
      const snap = getDriveStartupGateSnapshot();
      if (snap.phase === "prompt_open") {
        clearGateTimer();
        return;
      }
      if (snap.phase === "ready") {
        clearGateTimer();
        runDueAutoPay(snap.generation);
        return;
      }
      armGateTimer();
    };

    if (!shouldWaitForDrive) {
      runDueAutoPay(0);
    } else {
      handleGateSnapshot();
    }

    const unsubscribeGate = subscribeDriveStartupGate(() => handleGateSnapshot());
    const unsubscribeVersion = subscribeVersionSignal((snap) => {
      if (snap.status === "current") {
        if (!shouldWaitForDrive) runDueAutoPay(Math.max(0, getDriveStartupGateSnapshot().generation));
        else handleGateSnapshot();
      }
    });
    return () => {
      clearGateTimer();
      unsubscribeGate();
      unsubscribeVersion();
    };
  }, [hydrated, latestStateRef, setAutoPayState, setUserState]);

  const addDebt = useCallback(
    (input: Omit<DebtInput, "id"> & { id?: string }): DebtRecord => {
      const preview = addDebtToState(latestStateRef.current, input);
      latestStateRef.current = preview.state;
      setUserState((prev) => addDebtToState(prev, { ...input, id: preview.created.id }).state);
      return preview.created;
    },
    [latestStateRef, setUserState],
  );

  const updateDebt = useCallback(
    (id: string, patch: Partial<Omit<DebtInput, "id">>) => {
      const nowIso = new Date().toISOString();
      latestStateRef.current = updateDebtInState(latestStateRef.current, id, patch, nowIso);
      setUserState((prev) => updateDebtInState(prev, id, patch, nowIso));
    },
    [latestStateRef, setUserState],
  );

  const payDebt = useCallback(
    (id: string, options: PayDebtOptions) => {
      const nowIso = options.nowIso ?? new Date().toISOString();
      const preview = payDebtInState(latestStateRef.current, id, { ...options, nowIso });
      latestStateRef.current = preview.state;
      setUserState((prev) => payDebtInState(prev, id, { ...options, nowIso }).state);
      return { effectivePayment: preview.effectivePayment, paidOff: preview.paidOff };
    },
    [latestStateRef, setUserState],
  );

  const closeDebtEarly = useCallback(
    (id: string, reason: "early_closed" | "refunded") => {
      const nowIso = new Date().toISOString();
      latestStateRef.current = closeDebtEarlyInState(latestStateRef.current, id, reason, nowIso);
      setUserState((prev) => closeDebtEarlyInState(prev, id, reason, nowIso));
    },
    [latestStateRef, setUserState],
  );

  const deleteDebt = useCallback(
    (id: string) => {
      const nowIso = new Date().toISOString();
      latestStateRef.current = deleteDebtFromState(latestStateRef.current, id, nowIso);
      setUserState((prev) => deleteDebtFromState(prev, id, nowIso));
    },
    [latestStateRef, setUserState],
  );

  const setIncludeDebtsInNetWorth = useCallback(
    (enabled: boolean) => {
      latestStateRef.current = { ...latestStateRef.current, includeDebtsInNetWorth: enabled };
      setUserState((prev) => ({ ...prev, includeDebtsInNetWorth: enabled }));
    },
    [latestStateRef, setUserState],
  );

  return {
    addDebt,
    updateDebt,
    payDebt,
    closeDebtEarly,
    deleteDebt,
    setIncludeDebtsInNetWorth,
  };
}
