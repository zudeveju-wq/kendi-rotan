"use client";

import { useEffect } from "react";

type OpenUiListener = (hasOpenUi: boolean) => void;

const activeTokens = new Set<symbol>();
const listeners = new Set<OpenUiListener>();

function emit(): void {
  const open = activeTokens.size > 0;
  for (const listener of Array.from(listeners)) {
    listener(open);
  }
}

export function hasActiveOpenUi(): boolean {
  return activeTokens.size > 0;
}

export function subscribeOpenUiGuard(listener: OpenUiListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRegisterOpenUi(active: boolean): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    const token = Symbol("open-ui");
    activeTokens.add(token);
    if (activeTokens.size === 1) {
      emit();
    }
    return () => {
      activeTokens.delete(token);
      if (activeTokens.size === 0) {
        emit();
      }
    };
  }, [active]);
}

export function resetOpenUiGuardForTests(): void {
  activeTokens.clear();
}
