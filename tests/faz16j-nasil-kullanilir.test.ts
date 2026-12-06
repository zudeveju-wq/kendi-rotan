// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const STEP_TITLES = [
  "Banka Şifresi Yok, Tam Kontrol",
  "Sıfır Bilgi (Zero-Knowledge) Güvenlik & Kurtarma Anahtarı",
  "Canlı Akış, Piyasa Durumları ve Gizlilik Modu",
  "Gerçek Maliyet Mührü ve FIRE Yolculuğu",
  "Telefona Uygulama Gibi Kurun (PWA)",
];

async function render(node: ReactNode): Promise<{ root: Root }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root };
}

async function clickTestId(testId: string) {
  const button = document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  if (!button) throw new Error(`${testId} bulunamadı`);
  await act(async () => {
    button.click();
  });
}

describe("Faz 16J — Nasıl Kullanılır rehberi", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  });

  it("açılır, beş adımı gösterir, Escape ve Kapat ile kapanır", async () => {
    const { root } = await render(createElement(HowToUseLauncher));
    const trigger = document.querySelector<HTMLButtonElement>('[data-testid="how-to-use-trigger"]');
    expect(trigger?.getAttribute("aria-label")).toBe("Nasıl Kullanılır?");
    expect(trigger?.className).toContain("kr-touch-target");
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).toBeNull();

    await clickTestId("how-to-use-trigger");
    const modal = document.querySelector('[data-testid="how-to-use-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.getAttribute("role")).toBe("dialog");
    expect(modal?.className).toContain("kr-tabular");
    expect(document.body.style.overflow).toBe("hidden");
    for (const [index, title] of STEP_TITLES.entries()) {
      const step = document.querySelector(`[data-testid="how-to-step-${index + 1}"]`);
      expect(step?.textContent).toContain(title);
    }
    expect(document.body.textContent).toContain("****");
    expect(document.activeElement).toBe(document.querySelector('[data-testid="how-to-use-close"]'));

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).toBeNull();
    expect(document.body.style.overflow).toBe("");

    await clickTestId("how-to-use-trigger");
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).not.toBeNull();
    await clickTestId("how-to-use-close");
    expect(document.querySelector('[data-testid="how-to-use-modal"]')).toBeNull();
    expect(document.body.style.overflow).toBe("");

    await act(async () => {
      root.unmount();
    });
  });
});
