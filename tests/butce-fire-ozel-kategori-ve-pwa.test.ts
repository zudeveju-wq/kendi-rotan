// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { cashflowCategoryLabel, expenseCategoryColor, incomeCategoryColor } from "@/components/fire/cashflowLabels";
import {
  createCustomCashflowCategory,
  mergeCustomCashflowCategories,
  pickNextCustomCategoryColor,
  sanitizeCustomCashflowCategories,
  type CustomCashflowCategory,
} from "@/components/fire/customCashflowCategories";
import { CreatePortfolioSheet } from "@/components/portfolio/CreatePortfolioSheet";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  attemptOneTimeSwUpdateReload,
  registerAndMonitorServiceWorker,
  requestWaitingWorkerSkipWaiting,
  SW_UPDATE_RELOAD_FLAG_KEY,
} from "@/components/pwa/swLifecycle";
import {
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountEl(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => {
    root.render(createElement(PrivacyProvider, { defaultPrivate: false }, element));
  });
  return { host, root };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("Paket 8 — Özel Kategori, Hedef Pill, PWA Otomatik Güncelleme ve 3 Tutarsızlık Cilası", () => {
  it("özel kategoriler benzersiz OKLCH renk üretir, mükerrer ismi engeller ve silindiğinde eski kayıt bozulmaz", () => {
    const first = createCustomCashflowCategory("Evcil Hayvan", "EXPENSE", [], {
      id: "cat_pet",
      createdAt: "2026-12-10T10:00:00.000Z",
    });
    const second = createCustomCashflowCategory("Spor Salonu", "EXPENSE", [first], {
      id: "cat_gym",
      createdAt: "2026-12-10T10:05:00.000Z",
    });
    expect(first.color).toMatch(/^oklch\(/);
    expect(second.color).toMatch(/^oklch\(/);
    expect(first.color).not.toBe(second.color);
    expect(pickNextCustomCategoryColor([first, second])).not.toBe(first.color);
    expect(pickNextCustomCategoryColor([first, second])).not.toBe(second.color);

    expect(() => createCustomCashflowCategory("evcil hayvan", "EXPENSE", [first])).toThrow(/mevcut/i);

    const sameNameIncome = createCustomCashflowCategory("Prim", "INCOME", [first], {
      id: "cat_bonus",
      createdAt: "2026-12-10T10:10:00.000Z",
    });
    expect(cashflowCategoryLabel("cat_pet", [first, second])).toBe("Evcil Hayvan");
    expect(expenseCategoryColor("cat_pet", [first, second])).toBe(first.color);
    expect(incomeCategoryColor("cat_bonus", [sameNameIncome])).toBe(sameNameIncome.color);

    // Kategori silindiğinde geçmiş kayıt etiketi ham ID sızdırmadan okunabilir ada düşer
    expect(cashflowCategoryLabel("cat_pet", [])).toBe("Pet");

    const sanitized = sanitizeCustomCashflowCategories([
      first,
      { ...first, id: "cat_dup_name", name: "  EVCİL   HAYVAN " },
      { id: "", name: "Bos", flow: "EXPENSE", color: "red", createdAt: "" },
    ]);
    expect(sanitized).toHaveLength(1);
    expect(sanitized[0]?.id).toBe("cat_pet");
  });

  it("CashflowAddSheet + Yeni satır-içi formu ile özel kategori oluşturur ve anında seçili yapar", () => {
    const categories: CustomCashflowCategory[] = [];
    const onAddCustomCategory = vi.fn((name: string, flow: "INCOME" | "EXPENSE") => {
      const created = createCustomCashflowCategory(name, flow, categories, {
        id: "cat_kahve",
        createdAt: "2026-12-12T10:00:00.000Z",
      });
      categories.push(created);
      return created;
    });
    const onAddCashflow = vi.fn();

    mountEl(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-12",
        initialFlowType: "VARIABLE_EXPENSE",
        customCategories: categories,
        onAddCustomCategory,
        onClose: vi.fn(),
        onAddCashflow,
      }),
    );

    const addChip = document.querySelector<HTMLButtonElement>('[data-testid="add-custom-category-chip"]')!;
    expect(addChip).not.toBeNull();
    act(() => addChip.click());

    const nameInput = document.querySelector<HTMLInputElement>('[data-testid="custom-category-name-input"]')!;
    const saveBtn = document.querySelector<HTMLButtonElement>('[data-testid="custom-category-save-btn"]')!;
    act(() => setInputValue(nameInput, "Kahve"));
    act(() => saveBtn.click());

    expect(onAddCustomCategory).toHaveBeenCalledWith("Kahve", "EXPENSE");

    const amountInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const submitBtn = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;
    act(() => setInputValue(amountInput, "180"));
    act(() => submitBtn.click());

    expect(onAddCashflow).toHaveBeenCalledWith(
      expect.objectContaining({ category: "cat_kahve", amount: "180", flowType: "VARIABLE_EXPENSE" }),
    );
  });

  it("özel kategoriler backupEnvelope round-trip ve vaultConflictMerge içinde kayıpsız taşınır", async () => {
    const localCat = createCustomCashflowCategory("Kitap", "EXPENSE", [], {
      id: "cat_local",
      createdAt: "2026-12-11T09:00:00.000Z",
    });
    const remoteCat = createCustomCashflowCategory("Danışmanlık", "INCOME", [], {
      id: "cat_remote",
      createdAt: "2026-12-11T10:00:00.000Z",
    });

    const localState = { ...createDefaultState(), isDemoData: false, customCashflowCategories: [localCat] };
    const remoteState = { ...createDefaultState(), isDemoData: false, customCashflowCategories: [remoteCat] };

    const envelope = await createBackupEnvelope(localState);
    const parsed = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(envelope));
    expect(parsed.payload.customCashflowCategories).toEqual([localCat]);

    // Eski yedek (customCashflowCategories yok) geriye dönük uyumlu olmalı
    const legacyState = createDefaultState();
    delete legacyState.customCashflowCategories;
    const legacyEnv = await createBackupEnvelope(legacyState);
    const legacyParsed = await parseAndValidateBackupEnvelope(serializeBackupEnvelope(legacyEnv));
    expect(legacyParsed.payload.customCashflowCategories).toBeUndefined();

    const merged = mergeVaultStatesDeterministically(localState, remoteState);
    expect(merged.state.customCashflowCategories?.map((c) => c.id).sort()).toEqual(["cat_local", "cat_remote"]);
    expect(mergeCustomCashflowCategories([localCat], [remoteCat])).toHaveLength(2);
  });

  it("CreatePortfolioSheet 'Hedef' pill'i ve öneri pill'leri dikey/yatay hizalıdır", () => {
    mountEl(
      createElement(CreatePortfolioSheet, {
        onClose: vi.fn(),
        onCreatePortfolio: vi.fn(),
      }),
    );

    const hedefBtn = document.querySelector<HTMLButtonElement>('[data-testid="portfolio-type-chip-hedef"]')!;
    expect(hedefBtn).not.toBeNull();
    expect(hedefBtn.className).toContain("inline-flex");
    expect(hedefBtn.className).toContain("items-center");
    expect(hedefBtn.className).toContain("justify-center");
    expect(hedefBtn.className).toContain("whitespace-nowrap");
    expect(hedefBtn.className).toContain("min-h-[48px]");
  });

  it("PWA otomatik güncelleme: SKIP_WAITING, HTML no-store ve tek-seferlik controllerchange kilidi çalışır", async () => {
    const sw = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(sw).toContain('type === "SKIP_WAITING"');
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).toContain("self.clients.claim()");
    expect(sw).toContain('cache: "no-store"');

    const rules = await nextConfig.headers!();
    const bySource = new Map(rules.map((r) => [r.source, r.headers]));
    for (const route of ["/", "/ayarlar", "/sw.js", "/manifest.webmanifest"]) {
      const cc = bySource.get(route)?.find((h) => h.key.toLowerCase() === "cache-control");
      expect(cc?.value, `${route} Cache-Control`).toBe("no-cache, no-store, must-revalidate");
    }

    const postMessage = vi.fn();
    expect(requestWaitingWorkerSkipWaiting({ waiting: { postMessage } as unknown as ServiceWorker }, false)).toBe(false);
    expect(requestWaitingWorkerSkipWaiting({ waiting: { postMessage } as unknown as ServiceWorker }, true)).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });

    const mem = makeMemoryStorage();
    const reload = vi.fn();
    mem.setItem(SW_UPDATE_RELOAD_FLAG_KEY, "1");
    expect(attemptOneTimeSwUpdateReload(mem, reload, "abc123")).toBe(true);
    expect(mem.getItem(SW_UPDATE_RELOAD_FLAG_KEY)).toBe("abc123");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(attemptOneTimeSwUpdateReload(mem, reload, "abc123")).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(attemptOneTimeSwUpdateReload(mem, reload, "def456")).toBe(true);
    expect(mem.getItem(SW_UPDATE_RELOAD_FLAG_KEY)).toBe("def456");
    expect(reload).toHaveBeenCalledTimes(2);

    // İlk kurulumda (controller yokken) controllerchange gereksiz yenileme yapmamalı
    const listeners = new Map<string, Set<EventListener>>();
    const mockSw = {
      controller: null,
      register: vi.fn(async () => ({
        waiting: null,
        installing: null,
        update: vi.fn(async () => undefined),
        addEventListener: vi.fn(),
      })),
      addEventListener: (type: string, cb: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      },
    };
    const origSw = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
    Object.defineProperty(navigator, "serviceWorker", { value: mockSw, configurable: true });
    const cleanup = registerAndMonitorServiceWorker("abc123");
    listeners.get("controllerchange")?.forEach((fn) => fn(new Event("controllerchange")));
    expect(window.sessionStorage.getItem(SW_UPDATE_RELOAD_FLAG_KEY)).toBeNull();
    cleanup();
    if (origSw) Object.defineProperty(navigator, "serviceWorker", origSw);
  });

  it("3 tutarsızlık cilası: PortfolioManagerCard içinde çift MarketRefreshBadge yoktur ve yüzdeler TR virgüllüdür", () => {
    const pmcSrc = readFileSync(resolve(process.cwd(), "src/components/portfolio/PortfolioManagerCard.tsx"), "utf8");
    expect(pmcSrc).not.toContain("<MarketRefreshBadge");

    const { host } = mountEl(
      createElement(PortfolioCategoryGroup, {
        group: {
          assetClass: "BIST",
          label: "BIST Hisseleri",
          holdingCount: 1,
          totalValueTry: "43040.00",
          totalCostTry: "103936.00",
          pnlTry: "-60896.00",
          pnlPct: "-58.59",
          allocationPct: "43.04",
          holdings: [],
        },
        onToggle: vi.fn(),
        onSelectDetail: vi.fn(),
      }),
    );

    expect(host.textContent).toContain("Pay %43,04");
    expect(host.textContent).not.toContain("%43.04");
    expect(host.textContent).not.toContain("-58.59");

    const pmcHost = mountEl(
      createElement(PortfolioManagerCard, {
        holdings: [
          {
            id: "bes-gov-1",
            symbol: "AGK",
            name: "BES Devlet Katkısı",
            assetClass: "FUND",
            subType: "EMEKLILIK",
            currency: "TRY",
            quantity: "100",
            marketValueTry: "100000.00",
            costTry: "80000.00",
            isBesStateContribution: true,
          },
          {
            id: "bist-1",
            symbol: "THYAO.IS",
            name: "THYAO",
            assetClass: "BIST",
            currency: "TRY",
            quantity: "10",
            marketValueTry: "200000.00",
            costTry: "150000.00",
          },
        ],
        usdTryRate: "36.00",
        besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "312060.00" },
        onRemoveHolding: vi.fn(),
        onUpdateHolding: vi.fn(),
        onRefreshMarketPrices: vi.fn(),
      }),
    ).host;

    expect(pmcHost.querySelector('[aria-label="Fiyatları Yenile"]')).toBeNull();
    expect(pmcHost.querySelector('[data-testid="portfolio-selector-total"]')?.textContent).toContain("Net");
    expect(pmcHost.querySelector('[data-testid="portfolio-gross-bes-note"]')).not.toBeNull();
  });
});
