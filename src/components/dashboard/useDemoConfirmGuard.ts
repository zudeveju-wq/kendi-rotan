"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";

export const EXTERNAL_ADOPT_DEMO_CANCEL_MESSAGE =
  "Veriler başka bir sekmede güncellendi; işlem iptal edildi.";

export type PendingDemoCommit = (clearDemoFirst: boolean) => void;

export interface DemoConfirmGuardOptions {
  externalAdoptSeq: number;
  isDemoDataNow: () => boolean;
  clearDemoData: () => void;
  exitDemoMode: () => void;
  showToast: (message: string, tone?: ActionToastTone) => void;
}

/**
 * Ornek veri onay akisini sekmeler arasi dis kayit benimsemesine karsi korur.
 * Baska bir sekmeden gecerli kayit geldiginde bekleyen demo sorusunu iptal eder;
 * onay aninda durum artik demo degilse temizleme yapmaz.
 */
export function useDemoConfirmGuard(options: DemoConfirmGuardOptions) {
  const { externalAdoptSeq, isDemoDataNow, clearDemoData, exitDemoMode, showToast } = options;
  const [pendingDemoCommit, setPendingDemoCommitState] = useState<PendingDemoCommit | null>(null);
  const pendingCancelRef = useRef<(() => void) | null>(null);
  const lastAdoptSeqRef = useRef(externalAdoptSeq);
  const isDemoNowRef = useRef(isDemoDataNow);
  isDemoNowRef.current = isDemoDataNow;

  const dismissPendingCancel = useCallback(() => {
    const cancel = pendingCancelRef.current;
    pendingCancelRef.current = null;
    cancel?.();
  }, []);

  const setPendingDemoCommit = useCallback(
    (
      next: PendingDemoCommit | null | ((prev: PendingDemoCommit | null) => PendingDemoCommit | null),
      onCancel?: () => void,
    ) => {
      if (next === null) dismissPendingCancel();
      else pendingCancelRef.current = onCancel ?? null;
      setPendingDemoCommitState(next);
    },
    [dismissPendingCancel],
  );

  useEffect(() => {
    if (externalAdoptSeq !== lastAdoptSeqRef.current) {
      lastAdoptSeqRef.current = externalAdoptSeq;
      dismissPendingCancel();
      setPendingDemoCommitState(null);
    }
  }, [dismissPendingCancel, externalAdoptSeq]);

  const confirmCleanStart = useCallback(() => {
    const commit = pendingDemoCommit;
    const cancel = pendingCancelRef.current;
    pendingCancelRef.current = null;
    setPendingDemoCommitState(null);
    if (!commit) { cancel?.(); return; }
    const versionGate = evaluateVersionWriteGate();
    if (versionGate.blocked) {
      showToast(versionGate.message ?? VERSION_STALE_BLOCK_MESSAGE, "info");
      cancel?.();
      return;
    }
    if (!isDemoNowRef.current()) {
      showToast(EXTERNAL_ADOPT_DEMO_CANCEL_MESSAGE, "info");
      cancel?.();
      return;
    }
    try {
      commit(true);
    } catch (err) {
      cancel?.();
      showToast((err as Error).message, "warning");
    }
  }, [pendingDemoCommit, showToast]);

  const confirmKeepDemo = useCallback(() => {
    const commit = pendingDemoCommit;
    const cancel = pendingCancelRef.current;
    pendingCancelRef.current = null;
    setPendingDemoCommitState(null);
    if (!commit) { cancel?.(); return; }
    const versionGate = evaluateVersionWriteGate();
    if (versionGate.blocked) {
      showToast(versionGate.message ?? VERSION_STALE_BLOCK_MESSAGE, "info");
      cancel?.();
      return;
    }
    try {
      commit(false);
    } catch (err) {
      cancel?.();
      showToast((err as Error).message, "warning");
    }
  }, [pendingDemoCommit, showToast]);

  const cancelDemoConfirm = useCallback(() => {
    dismissPendingCancel();
    setPendingDemoCommitState(null);
  }, [dismissPendingCancel]);

  const prepareDemoChoice = useCallback(
    (clearDemoFirst: boolean): boolean => {
      if (clearDemoFirst) {
        if (!isDemoNowRef.current()) {
          showToast(EXTERNAL_ADOPT_DEMO_CANCEL_MESSAGE, "info");
          return false;
        }
        clearDemoData();
      } else if (isDemoNowRef.current()) {
        exitDemoMode();
      }
      return true;
    },
    [clearDemoData, exitDemoMode, showToast],
  );

  return {
    demoConfirmOpen: pendingDemoCommit !== null,
    setPendingDemoCommit,
    confirmCleanStart,
    confirmKeepDemo,
    cancelDemoConfirm,
    prepareDemoChoice,
  };
}
