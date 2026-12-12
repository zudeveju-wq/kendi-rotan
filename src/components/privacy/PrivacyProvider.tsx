"use client";

import { tr } from "@/content/tr";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export const PRIVACY_STORAGE_KEY = "kendi_rotan_privacy";

export interface PrivacyContextValue {
  isPrivacyMode: boolean;
  /** Otomatik gizlilik kilidi veya manuel maskeleme açıkken true döner. */
  isPrivacyMasked: boolean;
  togglePrivacyMode: () => void;
  setPrivacyMode: (next: boolean) => void;
}

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

export interface PrivacyProviderProps {
  children?: ReactNode;
  defaultPrivate?: boolean;
}

function syncDocumentPrivacy(enabled: boolean): void {
  if (typeof document !== "undefined") {
    if (enabled) {
      document.documentElement.setAttribute("data-privacy", "1");
    } else {
      document.documentElement.removeAttribute("data-privacy");
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PRIVACY_STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // Depolama kisitli gizli sekmelerde sessizce devam et
    }
  }
}

/**
 * Uygulama genelinde Gizlilik Modu (****) durumunu ve localStorage kaliciligini saglar.
 */
export function PrivacyProvider({
  children,
  defaultPrivate = false,
}: PrivacyProviderProps) {
  const [isPrivacyMode, setIsPrivacyMode] = useState<boolean>(defaultPrivate);

  useEffect(() => {
    if (defaultPrivate || typeof window === "undefined") {
      return;
    }
    try {
      const saved = window.localStorage.getItem(PRIVACY_STORAGE_KEY);
      if (saved === "1") {
        setIsPrivacyMode(true);
        document.documentElement.setAttribute("data-privacy", "1");
      }
    } catch {
      // Depolama erisimi yoksa varsayilan ile devam et
    }
  }, [defaultPrivate]);

  const togglePrivacyMode = useCallback(() => {
    setIsPrivacyMode((prev) => {
      const next = !prev;
      syncDocumentPrivacy(next);
      return next;
    });
  }, []);

  const setPrivacyMode = useCallback((next: boolean) => {
    const normalized = Boolean(next);
    setIsPrivacyMode(normalized);
    syncDocumentPrivacy(normalized);
  }, []);

  const value = useMemo<PrivacyContextValue>(
    () => ({
      isPrivacyMode,
      isPrivacyMasked: isPrivacyMode,
      togglePrivacyMode,
      setPrivacyMode,
    }),
    [isPrivacyMode, setPrivacyMode, togglePrivacyMode],
  );

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

/**
 * Gizlilik Modu baglamina erisim saglar. Provider disinda guvenli varsayilan doner.
 */
export function usePrivacy(): PrivacyContextValue {
  const ctx = useContext(PrivacyContext);
  if (!ctx) {
    return {
      isPrivacyMode: false,
      isPrivacyMasked: false,
      togglePrivacyMode: () => {},
      setPrivacyMode: () => {},
    };
  }
  return ctx;
}

export interface PrivacyToggleButtonProps {
  className?: string;
}

/**
 * Tek dokunusla tum parasal tutarlari maskeleyen erisilebilir dugme.
 */
export function PrivacyToggleButton({ className }: PrivacyToggleButtonProps) {
  const { isPrivacyMode, togglePrivacyMode } = usePrivacy();

  return (
    <button
      type="button"
      onClick={togglePrivacyMode}
      aria-pressed={isPrivacyMode}
      aria-label={isPrivacyMode ? tr.privacy.disableAria : tr.privacy.enableAria}
      data-testid="privacy-toggle-button"
      className={
        className ??
        "kr-touch-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-md border border-slate-300 px-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
      }
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        {isPrivacyMode ? (
          <>
            <path d="M3 3l18 18" />
            <path d="M10.6 10.6A2 2 0 0 0 12 15a2 2 0 0 0 1.4-.6" />
            <path d="M9.9 5.1A10.8 10.8 0 0 1 12 5c5 0 9.3 3.1 11 7-.6 1.4-1.6 2.7-2.8 3.8" />
            <path d="M6.1 6.1C4.2 7.4 2.7 9.1 1 12c1.7 3.9 6 7 11 7 1.5 0 2.9-.3 4.2-.8" />
          </>
        ) : (
          <>
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </svg>
      <span className="hidden sm:inline">{isPrivacyMode ? "Gizli (****)" : "Gizle"}</span>
    </button>
  );
}
