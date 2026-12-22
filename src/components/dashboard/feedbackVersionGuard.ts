import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import {
  VERSION_STALE_BLOCK_MESSAGE,
  evaluateVersionWriteGate,
} from "@/components/pwa/versionStaleSignal";
import { getExternalAdoptionSeq } from "./externalAdoptionSignal";

export type FeedbackToastFn = (message: string, tone?: ActionToastTone) => void;

const PASSTHROUGH_ADOPTION_KEYS = new Set(["refreshHistoricalFx", "restoreState"]);

function blockedActionReturnValue(key: string): unknown {
  if (key === "restoreState" || key === "reviseRecurringTemplate") {
    return false;
  }
  if (key === "addBulkAssets") {
    return "rejected";
  }
  if (key === "addNetWorthSnapshot") {
    return { skipped: true };
  }
  return undefined;
}

/**
 * Tüm kullanıcı finansal mutasyonlarını tek merkezî kapıdan geçirir:
 * - Sekme eski veya denetleniyor durumundaysa mutasyon çalışmaz, başarı bildirimi bastırılır
 *   ve yerine sakin ret bilgisi gösterilir (Davranış 6, V4, V24).
 * - Senkron mutasyon sırasında başka sekmeden veri benimsenirse (`externalAdoptionSeq` artarsa)
 *   sarmalayıcının sonraki tostları bastırılır ve ret dönüşü kullanılır (KR-DEMO-KALDIR-01-EK2 F1).
 */
export function guardFeedbackActions<T extends Record<string, (...args: never[]) => unknown>>(
  rawActionsOrFactory: T | ((emitToast: FeedbackToastFn) => T),
  showToast: FeedbackToastFn,
): T {
  let activeAdoptionStartSeq: number | null = null;
  const emitToast: FeedbackToastFn = (message, tone) => {
    if (activeAdoptionStartSeq !== null && getExternalAdoptionSeq() !== activeAdoptionStartSeq) {
      return;
    }
    showToast(message, tone);
  };
  const rawActions =
    typeof rawActionsOrFactory === "function" ? rawActionsOrFactory(emitToast) : rawActionsOrFactory;
  const guarded: Record<string, (...args: unknown[]) => unknown> = {};

  for (const key of Object.keys(rawActions)) {
    const fn = rawActions[key] as (...callArgs: unknown[]) => unknown;
    const trackAdoption = !PASSTHROUGH_ADOPTION_KEYS.has(key);
    guarded[key] = (...args: unknown[]) => {
      const gate = evaluateVersionWriteGate();
      if (gate.blocked) {
        showToast(gate.message ?? VERSION_STALE_BLOCK_MESSAGE, "info");
        return blockedActionReturnValue(key);
      }
      if (!trackAdoption) {
        return fn(...args);
      }
      const prevStartSeq = activeAdoptionStartSeq;
      const startSeq = getExternalAdoptionSeq();
      activeAdoptionStartSeq = startSeq;
      try {
        const result = fn(...args);
        if (getExternalAdoptionSeq() !== startSeq) {
          return blockedActionReturnValue(key);
        }
        return result;
      } finally {
        activeAdoptionStartSeq = prevStartSeq;
      }
    };
  }
  return guarded as unknown as T;
}
