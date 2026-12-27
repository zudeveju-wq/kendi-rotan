"use client";

import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import type { PendingRestorePreview } from "./backupUiHelpers";
import { readRawPersistedAppState } from "./driveContinueHelpers";
import { buildRestoreSemanticSignature, captureRestoreGuardSnapshot } from "./driveRestoreGuards";
import { isDriveSessionUnlocked, subscribeDriveSessionLock } from "./driveSessionMemory";

function isPersistedRawConsistentWithLiveState(
  currentRaw: string | null,
  expectedSig: string,
): boolean {
  if (currentRaw === null) {
    return buildRestoreSemanticSignature(createDefaultState()) === expectedSig;
  }
  const parsed = parseStoredAppState(currentRaw, createDefaultState());
  if (!parsed) return false;
  return buildRestoreSemanticSignature(parsed) === expectedSig;
}

/**
 * D5 / L15 / C2: Onizleme acikken cihaz verisi degisirse yalniz depodaki kayit ekrandaki
 * durumla ayniysa yeni guard snapshot'i ile onizleme yenilenir.
 * Cocuk etkisi ebeveyn kasa yazimindan once calisabilecegi icin uyusmazlikta ayni commit
 * sonrasinda (microtask) bir kez daha denetlenir; baska sekmenin benimsenmemis kaydi asla
 * yeni taban yapilmaz.
 */
export function useLivePreviewRefresh(
  state: StoredAppState,
  preview: PendingRestorePreview | null,
  setPreview: Dispatch<SetStateAction<PendingRestorePreview | null>>,
): void {
  useEffect(() => {
    if (!preview) return;
    const nextSig = buildRestoreSemanticSignature(state);
    if (preview.capturedContentSignature === nextSig) return;
    let cancelled = false;
    const tryRefresh = (): boolean => {
      if (cancelled) return true;
      const currentRaw = readRawPersistedAppState();
      if (!isPersistedRawConsistentWithLiveState(currentRaw, nextSig)) {
        return false;
      }
      const snap = captureRestoreGuardSnapshot(state);
      if (snap.capturedExpectedRaw !== currentRaw) {
        return false;
      }
      setPreview((prev) => {
        if (!prev || prev.capturedContentSignature === snap.capturedContentSignature) {
          return prev;
        }
        return {
          ...prev,
          capturedAdoptionSeq: snap.startedAdoptionSeq,
          capturedChangeSeq: snap.startedChangeSeq,
          capturedExpectedRaw: snap.capturedExpectedRaw,
          capturedContentSignature: snap.capturedContentSignature,
        };
      });
      return true;
    };
    queueMicrotask(() => {
      tryRefresh();
    });
    return () => {
      cancelled = true;
    };
  }, [preview, setPreview, state]);
}

/**
 * L6 + L15: Remote onizleme acikken cihaz verisi degisince yeniler, E2EE oturumu
 * kilitlenince cozulmus icerigi ekrandan ve bellekten kaldirir.
 */
export function useRemotePreviewGuards(
  state: StoredAppState,
  pendingRemotePreview: PendingRestorePreview | null,
  pendingRemotePreviewRef: MutableRefObject<PendingRestorePreview | null>,
  setPendingRemotePreview: Dispatch<SetStateAction<PendingRestorePreview | null>>,
): void {
  useLivePreviewRefresh(state, pendingRemotePreview, setPendingRemotePreview);

  useEffect(() => {
    return subscribeDriveSessionLock(() => {
      if (isDriveSessionUnlocked()) return;
      if (pendingRemotePreviewRef.current?.source === "drive") {
        setPendingRemotePreview(null);
      }
    });
  }, [pendingRemotePreviewRef, setPendingRemotePreview]);
}
