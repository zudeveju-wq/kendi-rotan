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
        "kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
      }
    >
      {isPrivacyMode ? "Gizli (****)" : "Gizlilik"}
    </button>
  );
}
