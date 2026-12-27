// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import Decimal from "decimal.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DashboardSyncBadge,
  resolveSyncBadgePresentation,
} from "@/components/dashboard/DashboardSyncBadge";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { formatAxisTry } from "@/components/fire/CashflowComboChartCard";
import { ManualCashflowSection } from "@/components/fire/ManualCashflowSection";
import { UndoDeleteBanner } from "@/components/records/recordUi";
import type { UndoEntry } from "@/components/dashboard/recordTypes";
import { createCashflowEntry, type CashflowEntry } from "@/core/finance";

const ROOT_DIR = path.resolve(__dirname, "..");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mountedRoots: Root[] = [];

function mountEl(el: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push(root);
  act(() => {
    root.render(el);
  });
  return host;
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function escapeCssSelectorClass(cls: string): string {
  return cls.replace(/\./g, "\\.");
}

afterEach(() => {
  while (mountedRoots.length > 0) {
    const root = mountedRoots.pop()!;
    act(() => root.unmount());
  }
  document.body.innerHTML = "";
});

describe("KR-GORSEL-01 · K3: src içindeki ondalıklı boşluk sınıfları globals.css'de tanımlıdır", () => {
  it("src/ genelinde kullanılan tüm *.5 boşluk/boyut sınıfları globals.css içinde yer alır", () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, "src/app/globals.css"), "utf8");
    const srcFiles = collectSourceFiles(path.join(ROOT_DIR, "src"));
    const fractionalPattern =
      /(?<![\w:-])((?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|space-x|space-y|w|h)-\d+\.5)(?![\w.-])/g;

    const usedClasses = new Set<string>();
    for (const filePath of srcFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      for (const match of content.matchAll(fractionalPattern)) {
        usedClasses.add(match[1]);
      }
    }

    expect(usedClasses.size).toBeGreaterThanOrEqual(20);
    const missing: string[] = [];
    for (const cls of Array.from(usedClasses).sort()) {
      const escaped = escapeCssSelectorClass(cls);
      const selectorRegex = new RegExp(`\\.${escaped.replace(/\\/g, "\\\\")}(?=[\\s{>,:])`);
      if (!selectorRegex.test(css)) {
        missing.push(cls);
      }
    }
    expect(missing, `globals.css içinde eksik ondalıklı sınıflar: ${missing.join(", ")}`).toEqual([]);
  });

  it("E2: src/ içindeki sm:/md:/lg: görünürlük sınıfları (bilinen kapsam dışı md:inline-flex hariç) globals.css'de tanımlıdır", () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, "src/app/globals.css"), "utf8");
    const srcFiles = collectSourceFiles(path.join(ROOT_DIR, "src"));
    const responsiveVisPattern =
      /(?<![\w:-])((?:sm|md|lg):(?:hidden|inline-flex|inline|block|flex|grid))(?![\w:-])/g;

    const usedClasses = new Set<string>();
    for (const filePath of srcFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      for (const match of content.matchAll(responsiveVisPattern)) {
        usedClasses.add(match[1]);
      }
    }

    // KR-GORSEL-01-EK1 E2: başka eksik (md:inline-flex) düzeltilmez, raporda listelenir.
    const KNOWN_OUT_OF_SCOPE = new Set(["md:inline-flex"]);
    const missing: string[] = [];
    for (const cls of Array.from(usedClasses).sort()) {
      if (KNOWN_OUT_OF_SCOPE.has(cls)) continue;
      const escaped = cls.replace(":", "\\:");
      const selectorRegex = new RegExp(`\\.${escaped.replace(/\\/g, "\\\\")}(?=[\\s{>,:])`);
      if (!selectorRegex.test(css)) {
        missing.push(cls);
      }
    }
    expect(usedClasses.has("sm:hidden")).toBe(true);
    expect(missing, `globals.css içinde eksik görünürlük sınıfları: ${missing.join(", ")}`).toEqual([]);
  });
});

describe("KR-GORSEL-01 · K4: formatAxisTry Türkçe bin/mn eksen biçimi", () => {
  it("pozitif, sıfır, negatif ve 999.999 sınır değerlerini doğru biçimlendirir", () => {
    const cases: Array<[string, string]> = [
      ["0", "0"],
      ["-0", "0"],
      ["999", "999"],
      ["-999", "-999"],
      ["1000", "1.000"],
      ["-1000", "-1.000"],
      ["1500", "1.500"],
      ["-1500", "-1.500"],
      ["9999", "9.999"],
      ["-9999", "-9.999"],
      ["10000", "10 bin"],
      ["-10000", "-10 bin"],
      ["25000", "25 bin"],
      ["-25000", "-25 bin"],
      ["999499", "999 bin"],
      ["999999", "1 mn"],
      ["-999999", "-1 mn"],
      ["1000000", "1 mn"],
      ["-1000000", "-1 mn"],
      ["1500000", "1,5 mn"],
      ["-1500000", "-1,5 mn"],
    ];

    for (const [input, expected] of cases) {
      const actual = formatAxisTry(new Decimal(input));
      expect(actual, `input=${input}`).toBe(expected);
      expect(actual).not.toContain("1.000 bin");
      expect(actual).not.toContain("1000 bin");
      expect(actual).not.toBe("1 bin");
      expect(actual).not.toMatch(/B$/);
    }
  });
});

describe("KR-GORSEL-01 · K2: Üç silme yerinde iki adımlı onay ve Geri Al", () => {
  it("gelir/gider (ManualCashflowSection): ilk basış silmez, Vazgeç korur, Evet siler ve Geri Al geri getirir", () => {
    const initialCashflow = createCashflowEntry({
      id: "cf-1",
      flowType: "VARIABLE_EXPENSE",
      amount: "1250",
      currency: "TRY",
      category: "FOOD",
      flowDate: "2026-12-10",
      note: "Market",
      isRecurring: false,
    });
    let items: CashflowEntry[] = [initialCashflow];
    let undo: UndoEntry | null = null;
    const onRemove = vi.fn((id: string) => {
      const removed = items.find((item) => item.id === id)!;
      items = items.filter((item) => item.id !== id);
      undo = { kind: "cashflow", index: 0, cashflow: removed };
    });

    const host = mountEl(
      createElement(ManualCashflowSection, {
        selectedMonth: "2026-12",
        allManualCashflows: items,
        selectedMonthEntries: items,
        customCategories: [],
        onAddCustomCategory: vi.fn(),
        onUpdateCashflow: vi.fn(),
        onRemoveCashflow: onRemove,
      }),
    );

    const firstBtn = host.querySelector<HTMLButtonElement>('[data-testid="cashflow-delete-cf-1"]')!;
    expect(firstBtn).toBeTruthy();
    expect(firstBtn.getAttribute("aria-label")).toContain("sil");

    act(() => firstBtn.click());
    expect(onRemove).not.toHaveBeenCalled();
    const cancelBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Vazgeç")!;
    const confirmBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Evet, sil")!;
    expect(confirmBtn).toBeTruthy();
    expect(cancelBtn).toBeTruthy();

    act(() => cancelBtn.click());
    expect(onRemove).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="cashflow-delete-cf-1"]')).toBeTruthy();

    act(() => host.querySelector<HTMLButtonElement>('[data-testid="cashflow-delete-cf-1"]')!.click());
    const confirmBtn2 = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Evet, sil")!;
    act(() => confirmBtn2.click());
    expect(onRemove).toHaveBeenCalledWith("cf-1");
    expect(items).toHaveLength(0);

    const undoHost = mountEl(
      createElement(UndoDeleteBanner, {
        undo,
        onUndo: () => {
          if (undo?.kind === "cashflow") {
            items = [createCashflowEntry(undo.cashflow)];
            undo = null;
          }
        },
        onDismiss: () => {
          undo = null;
        },
      }),
    );
    act(() => undoHost.querySelector<HTMLButtonElement>('[data-testid="undo-delete-button"]')!.click());
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("cf-1");
  });

  it("hızlı giriş ve anlık görüntü (QuickEntryPanel): ilk basış silmez, Vazgeç korur, Evet siler", () => {
    const onDeleteQuick = vi.fn();
    const onDeleteSnapshot = vi.fn();
    const host = mountEl(
      createElement(QuickEntryPanel, {
        snapshots: [
          {
            fingerprint: "snap-1",
            month: "2026-12",
            netWorth: "50000",
            currency: "TRY",
          },
        ],
        quickEntries: [
          {
            id: "qe-1",
            holdingId: "h-cash-1",
            kind: "CASH_ADD",
            amount: "2000",
            tradeDate: "2026-12-10",
            quantity: "2000",
            unitPrice: "1",
            fxAtTradeDate: "35",
            costTry: "2000",
            costUsdHistorical: "57.14",
          },
        ],
        onDeleteSnapshot,
        onDeleteQuickEntry: onDeleteQuick,
      }),
    );

    // Anlık görüntü
    const snapDel = host.querySelector<HTMLButtonElement>('[data-testid="snapshot-delete-snap-1"]')!;
    expect(snapDel.getAttribute("aria-label")).toBe("2026-12 anlık görüntüsünü sil");
    act(() => snapDel.click());
    expect(onDeleteSnapshot).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="snapshot-delete-snap-1-cancel"]')!.click());
    expect(onDeleteSnapshot).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="snapshot-delete-snap-1"]')!.click());
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="snapshot-delete-snap-1-confirm"]')!.click());
    expect(onDeleteSnapshot).toHaveBeenCalledWith("snap-1");

    // Hızlı giriş
    const quickDel = host.querySelector<HTMLButtonElement>('[data-testid="quick-delete-qe-1"]')!;
    expect(quickDel.getAttribute("aria-label")).toBe("Hızlı giriş kaydını sil");
    act(() => quickDel.click());
    expect(onDeleteQuick).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="quick-delete-qe-1-cancel"]')!.click());
    expect(onDeleteQuick).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="quick-delete-qe-1"]')!.click());
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="quick-delete-qe-1-confirm"]')!.click());
    expect(onDeleteQuick).toHaveBeenCalledWith("qe-1");
  });
});

describe("KR-GORSEL-01 · G1: DashboardSyncBadge uyarıları yalnız renkle anlatmaz", () => {
  it("tüm uyarı/hata durumlarında renk dışı simge göstergesi, aria-label ve masaüstü etiketi korunur", () => {
    const attentionCases = [
      { name: "conflict", props: { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, hasConflict: true } },
      { name: "newer_remote", props: { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, hasNewerRemote: true } },
      { name: "refresh", props: { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, sessionNeedsRefresh: true } },
      { name: "failed", props: { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, lastSyncErrorAt: "2026-12-27T10:00:00.000Z" } },
      { name: "pending", props: { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: "2026-12-27T10:00:00.000Z" } },
      { name: "locked", props: { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, e2eeSyncPaused: true } },
      { name: "syncing", props: { autoSyncEnabled: true, isAutoSyncing: true, dirtyAt: null } },
    ] as const;

    for (const item of attentionCases) {
      const pres = resolveSyncBadgePresentation(item.props);
      const host = mountEl(createElement(DashboardSyncBadge, { ...item.props, onClick: vi.fn() }));
      const btn = host.querySelector<HTMLButtonElement>('[data-testid="header-backup-status-button"]')!;
      expect(btn.getAttribute("aria-label")).toBe(pres.ariaLabel);
      expect(btn.querySelector("span.hidden.sm\\:inline")?.textContent).toBe(pres.desktopLabel);
      const indicator = btn.querySelector("[data-sync-indicator]");
      expect(indicator, `${item.name} renk dışı gösterge eksik`).toBeTruthy();
      expect(indicator?.className).toContain("sm:hidden");
      expect(indicator?.textContent?.trim()).toBe("");
      expect(btn.className).toContain("min-h-[48px]");
      expect(btn.className).toContain("min-w-[48px]");
    }
  });
});
