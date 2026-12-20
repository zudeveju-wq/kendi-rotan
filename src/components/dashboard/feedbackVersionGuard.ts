import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import {
  VERSION_STALE_BLOCK_MESSAGE,
  evaluateVersionWriteGate,
} from "@/components/pwa/versionStaleSignal";

/**
 * Tüm kullanıcı finansal mutasyonlarını tek merkezî kapıdan geçirir:
 * Sekme eski veya denetleniyor durumundaysa mutasyon çalışmaz, başarı bildirimi bastırılır
 * ve yerine sakin ret bilgisi gösterilir (Davranış 6, V4, V24).
 */
export function guardFeedbackActions<T extends Record<string, (...args: never[]) => unknown>>(
  rawActions: T,
  showToast: (message: string, tone?: ActionToastTone) => void,
): T {
  const guarded: Record<string, (...args: unknown[]) => unknown> = {};
  for (const key of Object.keys(rawActions)) {
    const fn = rawActions[key];
    guarded[key] = (...args: unknown[]) => {
      const gate = evaluateVersionWriteGate();
      if (gate.blocked) {
        showToast(gate.message ?? VERSION_STALE_BLOCK_MESSAGE, "info");
        if (key === "restoreState" || key === "reviseRecurringTemplate") return false;
        if (key === "addBulkAssets") return "rejected";
        if (key === "addNetWorthSnapshot") return { skipped: true };
        return undefined;
      }
      return (fn as (...callArgs: unknown[]) => unknown)(...args);
    };
  }
  return guarded as unknown as T;
}
