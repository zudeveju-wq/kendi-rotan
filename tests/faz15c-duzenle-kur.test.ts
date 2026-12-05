// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HoldingEditPatch, HoldingRecord } from "@/components/dashboard/recordTypes";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { FX_KEEP_NOTE, FX_LOADING_LABEL, UNIT_COST_GAP_NOTE } from "@/components/records/holdingEditFx";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function holding(partial: Partial<HoldingRecord> = {}): HoldingRecord {
  return {
    id: "h-15c",
    symbol: "ALTIN",
    name: "Gram Altın",
    assetClass: "COMMODITY",
    currency: "TRY",
    quantity: "1",
    marketValueTry: "2.47",
    costTry: "2.47",
    unitPrice: "2.47",
    tradeDate: "2026-01-15",
    fxAtTradeDate: "41.25",
    ...partial,
  };
}

function byTestId<T extends HTMLElement>(testId: string): T {
  const found = document.querySelector(`[data-testid="${testId}"]`);
  if (!(found instanceof HTMLElement)) {
    throw new Error(`${testId} bulunamadı`);
  }
  return found as T;
}

function setNativeValue(element: HTMLInputElement, value: string) {
  const prototype = Object.getPrototypeOf(element) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

async function mount(node: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return async () => {
    await act(async () => {
      root.unmount();
    });
    host.remove();
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Faz 15C — düzenle ekranında tarihsel kur", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      if (cleanup) {
        await cleanup();
      }
    }
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("ilk açılışta mühürlü kuru korur; tarih değişince fx-rate çeker", async () => {
    const calls: string[] = [];
    let release: ((response: Response) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      }),
    );

    cleanups.push(
      await mount(
        createElement(HoldingEditSheet, {
          holding: holding(),
          usdTryRate: "36.00",
          onClose: () => {},
          onSave: () => {},
        }),
      ),
    );

    expect(calls).toEqual([]);
    expect(byTestId<HTMLInputElement>("holding-edit-fx").value).toBe("41.25");

    await act(async () => {
      setNativeValue(byTestId("holding-edit-date"), "2024-06-03");
    });

    expect(calls).toEqual(["/api/market-prices/fx-rate?date=2024-06-03"]);
    expect(document.body.textContent).toContain(FX_LOADING_LABEL);
    expect(byTestId<HTMLInputElement>("holding-edit-fx").value).toBe("41.25");

    await act(async () => {
      release?.(jsonResponse({ found: true, usdTry: "32.50", isFallback: false, source: "tcmb_historical" }));
    });
    await settle();

    expect(byTestId<HTMLInputElement>("holding-edit-fx").value).toBe("32.5");
    expect(byTestId<HTMLInputElement>("holding-edit-date").value).toBe("2024-06-03");
    expect(document.body.textContent).not.toContain(FX_LOADING_LABEL);
  });

  it("fallback ve ağ hatasında kayıtlı kuru bozmaz, Tarihten Getir başarılı kuru yazar", async () => {
    const calls: string[] = [];
    const responses: unknown[] = [
      { found: true, usdTry: "99.00", isFallback: true, source: "latest_fallback" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        const next = responses.shift();
        if (next instanceof Error) {
          throw next;
        }
        return jsonResponse(next ?? { found: true, usdTry: "33.125", isFallback: false });
      }),
    );

    cleanups.push(
      await mount(
        createElement(HoldingEditSheet, {
          holding: holding(),
          usdTryRate: "36.00",
          onClose: () => {},
          onSave: () => {},
        }),
      ),
    );

    await act(async () => {
      setNativeValue(byTestId("holding-edit-date"), "2024-01-02");
    });
    await settle();

    expect(calls[0]).toBe("/api/market-prices/fx-rate?date=2024-01-02");
    expect(byTestId<HTMLInputElement>("holding-edit-fx").value).toBe("41.25");
    expect(document.body.textContent).toContain(FX_KEEP_NOTE);

    responses.push(new Error("çevrimdışı"));
    await act(async () => {
      byTestId("holding-edit-fx-refresh").click();
    });
    await settle();
    expect(byTestId<HTMLInputElement>("holding-edit-fx").value).toBe("41.25");
    expect(document.body.textContent).toContain(FX_KEEP_NOTE);

    await act(async () => {
      byTestId("holding-edit-fx-refresh").click();
    });
    await settle();
    expect(calls.at(-1)).toBe("/api/market-prices/fx-rate?date=2024-01-02");
    expect(byTestId<HTMLInputElement>("holding-edit-fx").value).toBe("33.125");
    expect(document.body.textContent).not.toContain(FX_KEEP_NOTE);
  });

  it("10x sapma uyarısını gösterir ve kaydı engellemez", async () => {
    const saved: HoldingEditPatch[] = [];
    cleanups.push(
      await mount(
        createElement(HoldingEditSheet, {
          holding: holding(),
          usdTryRate: "36.00",
          onClose: () => {},
          onSave: (patch: HoldingEditPatch) => {
            saved.push(patch);
          },
        }),
      ),
    );

    expect(document.body.textContent).not.toContain(UNIT_COST_GAP_NOTE);

    await act(async () => {
      setNativeValue(byTestId("holding-edit-price"), "224");
    });

    expect(document.body.textContent).toContain(UNIT_COST_GAP_NOTE);
    expect(byTestId("holding-edit-unit-gap").className).toContain("border-amber-300");
    expect(byTestId("holding-edit-unit-gap").className).not.toContain("kr-alert-error");

    await act(async () => {
      byTestId("holding-edit-save").click();
    });

    expect(saved).toHaveLength(1);
    expect(saved[0]?.unitPrice).toBe("224");
  });
});
