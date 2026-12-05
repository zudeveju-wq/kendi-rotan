"use client";

import type { BesBasketTemplate } from "./portfolioStoreDefaults";

type Commit = (template: BesBasketTemplate) => void;

let current: BesBasketTemplate | null = null;
let commit: Commit | null = null;
const listeners = new Set<() => void>();

export function getBesBasketTemplate(): BesBasketTemplate | null {
  return current;
}

export function publishBesBasketTemplate(
  template: BesBasketTemplate | null | undefined,
  writer: Commit,
): void {
  current = template ?? null;
  commit = writer;
  listeners.forEach((listener) => listener());
}

export function clearBesBasketTemplateBridge(): void {
  current = null;
  commit = null;
  listeners.forEach((listener) => listener());
}

export function commitBesBasketTemplate(template: BesBasketTemplate): void {
  commit?.(template);
}

export function subscribeBesBasketTemplate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
