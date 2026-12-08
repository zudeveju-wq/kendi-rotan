"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ActionToastTone = "success" | "info" | "warning";

export interface ActionToastItem {
  id: string;
  message: string;
  tone: ActionToastTone;
  durationMs: number;
}

export interface ActionToastContextValue {
  toast: ActionToastItem | null;
  showToast: (message: string, tone?: ActionToastTone, durationMs?: number) => void;
  dismissToast: () => void;
}

const DEFAULT_TOAST_DURATION_MS = 3800;

const ActionToastContext = createContext<ActionToastContextValue | null>(null);

export interface ActionToastBannerProps {
  toast: ActionToastItem | null;
  onDismiss: () => void;
}

/**
 * Mobil görünümde sabit alt bar ve (+) düğmesinin üstünde, masaüstünde sağ altta
 * görünen sakin (Calm Fintech) erişilebilir bildirim/onay bandı.
 */
export function ActionToastBanner({ toast, onDismiss }: ActionToastBannerProps) {
  if (!toast) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="action-toast-banner"
      data-toast-tone={toast.tone}
      className={`kr-action-toast kr-action-toast--${toast.tone}`}
    >
      <span className="min-w-0 flex-1 text-xs font-medium sm:text-sm" data-testid="action-toast-message">
        {toast.message}
      </span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Bildirimi kapat"
        data-testid="action-toast-dismiss"
        className="kr-touch-btn kr-action-toast-close shrink-0 rounded-md border px-2.5 text-xs font-semibold"
      >
        Kapat
      </button>
    </div>
  );
}

export interface ActionToastProviderProps {
  children?: ReactNode;
}

export function ActionToastProvider({ children }: ActionToastProviderProps) {
  const [toast, setToast] = useState<ActionToastItem | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const showToast = useCallback(
    (message: string, tone: ActionToastTone = "success", durationMs = DEFAULT_TOAST_DURATION_MS) => {
      const clean = message.trim();
      if (!clean) return;
      clearTimer();
      seqRef.current += 1;
      const item: ActionToastItem = {
        id: `toast-${seqRef.current}`,
        message: clean,
        tone,
        durationMs,
      };
      setToast(item);
      if (durationMs > 0) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setToast((current) => (current?.id === item.id ? null : current));
        }, durationMs);
      }
    },
    [clearTimer],
  );

  useEffect(() => () => clearTimer(), [clearTimer]);

  const value = useMemo<ActionToastContextValue>(
    () => ({ toast, showToast, dismissToast }),
    [toast, showToast, dismissToast],
  );

  return (
    <ActionToastContext.Provider value={value}>
      {children}
      <ActionToastBanner toast={toast} onDismiss={dismissToast} />
    </ActionToastContext.Provider>
  );
}

/**
 * Merkezi onay/bilgi bandı bağlamına güvenli erişim sağlar.
 */
export function useActionToast(): ActionToastContextValue {
  const ctx = useContext(ActionToastContext);
  if (!ctx) {
    return {
      toast: null,
      showToast: () => {},
      dismissToast: () => {},
    };
  }
  return ctx;
}
