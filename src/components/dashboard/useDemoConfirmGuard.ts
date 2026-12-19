"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";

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
  const [pendingDemoCommit, setPendingDemoCommit] = useState<PendingDemoCommit | null>(null);
  const lastAdoptSeqRef = useRef(externalAdoptSeq);
  const isDemoNowRef = useRef(isDemoDataNow);
  isDemoNowRef.current = isDemoDataNow;

  useEffect(() => {
    if (externalAdoptSeq !== lastAdoptSeqRef.current) {
      lastAdoptSeqRef.current = externalAdoptSeq;
      setPendingDemoCommit(null);
    }
  }, [externalAdoptSeq]);

  const confirmCleanStart = useCallback(() => {
    const commit = pendingDemoCommit;
    setPendingDemoCommit(null);
    if (!commit) return;
    if (!isDemoNowRef.current()) {
      showToast(EXTERNAL_ADOPT_DEMO_CANCEL_MESSAGE, "info");
      return;
    }
    try {
      commit(true);
    } catch (err) {
      showToast((err as Error).message, "warning");
    }
  }, [pendingDemoCommit, showToast]);

  const confirmKeepDemo = useCallback(() => {
    const commit = pendingDemoCommit;
    setPendingDemoCommit(null);
    try {
      commit?.(false);
    } catch (err) {
      showToast((err as Error).message, "warning");
    }
  }, [pendingDemoCommit, showToast]);

  const cancelDemoConfirm = useCallback(() => {
    setPendingDemoCommit(null);
  }, []);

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
