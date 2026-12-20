"use client";

import { useEffect, useRef } from "react";
import type { VersionStatus } from "./versionStaleSignal";

/**
 * Hidrasyon sonrası bir kez çalışması gereken otomatik yazma işlerini (BES eşitlemesi vb.)
 * sürüm "checking" iken erteler; "current" olunca bir kez çalıştırır, "stale" olursa çalıştırmaz (İ2, BES-1).
 */
export function useDeferredOnCurrentVersion(
  hydrated: boolean,
  status: VersionStatus,
  runOnce: () => void,
): void {
  const ranRef = useRef(false);
  const runOnceRef = useRef(runOnce);
  runOnceRef.current = runOnce;

  useEffect(() => {
    if (!hydrated || ranRef.current) return;
    if (status !== "current") return;
    ranRef.current = true;
    runOnceRef.current();
  }, [hydrated, status]);
}
