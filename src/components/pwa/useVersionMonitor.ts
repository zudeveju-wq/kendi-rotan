"use client";

import { useEffect, useRef, useState } from "react";
import { hasOpenDraftUiInDom } from "./openUiDetector";
import { createVersionMonitor } from "./versionMonitor";
import {
  getVersionSignalSnapshot,
  subscribeVersionSignal,
  type VersionSignalSnapshot,
} from "./versionStaleSignal";

export interface UseVersionMonitorOptions {
  hasOpenUi: boolean;
  isBackupInFlight: boolean;
}

/**
 * Sürüm izleyiciyi React yaşam döngüsüne bağlar ve güncel sinyal durumunu döner.
 */
export function useVersionMonitor({
  hasOpenUi,
  isBackupInFlight,
}: UseVersionMonitorOptions): VersionSignalSnapshot {
  const [snapshot, setSnapshot] = useState<VersionSignalSnapshot>(() => getVersionSignalSnapshot());
  const hasOpenUiRef = useRef(hasOpenUi);
  hasOpenUiRef.current = hasOpenUi;
  const isBackupInFlightRef = useRef(isBackupInFlight);
  isBackupInFlightRef.current = isBackupInFlight;

  useEffect(() => {
    setSnapshot(getVersionSignalSnapshot());
    const unsubscribe = subscribeVersionSignal((next) => {
      setSnapshot(next);
    });
    const monitor = createVersionMonitor({
      hasOpenUi: () => hasOpenUiRef.current || hasOpenDraftUiInDom(),
      isBackupInFlight: () => isBackupInFlightRef.current,
    });
    const detach = monitor.attachListeners();
    return () => {
      detach();
      unsubscribe();
    };
  }, []);

  return snapshot;
}
