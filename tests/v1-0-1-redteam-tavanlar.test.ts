// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { DRIVE_LAST_BACKUP_STORAGE_KEY } from "@/components/backup/backupUiHelpers";
import { normalizeAppTab, parseWidgetNavigationIntent } from "@/components/dashboard/dashboardTab";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { MAX_LOCAL_IMPORT_VAULT_RECORDS, sealVaultImportPlan } from "@/components/entry/localImportVault";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { tr } from "@/content/tr";
import {
  MAX_CSV_BYTES,
  MAX_IMPORT_ROWS,
  MAX_NUMERIC_CELL_LENGTH,
  buildImportFileFingerprint,
  importTransactionsFromCsv,
  parseCsvToImportRows,
} from "@/core/finance";
import { parseBulkAssetPaste } from "@/core/finance/bulkAssetPaste";
import { normalizeImportNumber } from "@/core/finance/csvParser";
import { resolveAppVersion } from "@/core/observability/blackBox";
import {
  BackupError,
  MAX_BACKUP_ARRAY_ITEMS,
  MAX_BACKUP_BYTES,
  MAX_JSON_DEPTH,
  canonicalStringify,
  createBackupEnvelope,
  serializeBackupEnvelope,
  validateBackupPayload,
} from "@/lib/backup/backupEnvelope";
import { GoogleDriveError } from "@/lib/backup/googleDriveAuth";
import {
  downloadBackupFromDrive,
  isRemoteDriveBackupEncrypted,
} from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mount(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => {
    root.render(element);
  });
  return host;
}

const waitMs = (ms = 25) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

function makeUserState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    isDemoData: false,
    holdings: [
      {
        ...base.holdings[0]!,
        id: "h-redteam-1",
        symbol: "THYAO.IS",
        marketValueTry: "100000",
        costTry: "80000",
      },
    ],
    ...overrides,
  };
}

afterEach(() => {
  while (mounted.length > 0) {
    const item = mounted.pop()!;
    act(() => {
      item.root.unmount();
    });
    item.host.remove();
  }
  localStorage.clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("1. CSV & Toplu Yapıştırma Üst Sınırları (DoS Koruması)", () => {
  it("2 MB üstü ve 2.000+ satırlı CSV ile toplu yapıştırmayı kontrollü reddeder", () => {
    const hugeCsv = `Sembol;Adet;Birim Fiyat\n${"THYAO;10;300\n".repeat(180_000)}`;
    expect(hugeCsv.length).toBeGreaterThan(MAX_CSV_BYTES);
    const csvSizeRes = importTransactionsFromCsv(hugeCsv);
    expect(csvSizeRes.imported).toHaveLength(0);
    expect(csvSizeRes.summary.invalidCount).toBe(1);
    expect(csvSizeRes.invalidRows[0]?.errors[0]).toContain("2 MB");
    expect(() => parseCsvToImportRows(hugeCsv)).toThrow(/2 MB/);

    const manyRowsCsv = `Sembol;Adet;Birim Fiyat\n${Array.from(
      { length: MAX_IMPORT_ROWS + 5 },
      (_, idx) => `SYM${idx};1;10`,
    ).join("\n")}`;
    const csvRowsRes = importTransactionsFromCsv(manyRowsCsv);
    expect(csvRowsRes.imported).toHaveLength(0);
    expect(csvRowsRes.summary.invalidCount).toBe(1);
    expect(csvRowsRes.invalidRows[0]?.errors[0]).toContain(String(MAX_IMPORT_ROWS));

    const hugePaste = "THYAO 10 300\n".repeat(180_000);
    const pasteSizeRes = parseBulkAssetPaste(hugePaste, { defaultTradeDate: "2026-03-01" });
    expect(pasteSizeRes.items).toHaveLength(0);
    expect(pasteSizeRes.issues[0]?.message).toContain("2 MB");

    const manyRowsPaste = Array.from(
      { length: MAX_IMPORT_ROWS + 5 },
      (_, idx) => `SYM${idx} 1 10`,
    ).join("\n");
    const pasteRowsRes = parseBulkAssetPaste(manyRowsPaste, { defaultTradeDate: "2026-03-01" });
    expect(pasteRowsRes.items).toHaveLength(0);
    expect(pasteRowsRes.issues[0]?.message).toContain(String(MAX_IMPORT_ROWS));
  });

  it("40 karakterden uzun sayısal hücreleri Decimal kurucusuna göndermeden reddeder", () => {
    const overlong = "9".repeat(MAX_NUMERIC_CELL_LENGTH + 5);
    expect(() => normalizeImportNumber(overlong, "Adet")).toThrow(/40 karakter/);
    expect(normalizeImportNumber("1234,56", "Adet")).toBe("1234.56");
  });

  it("SimpleCsvImportPanel 2 MB üstü dosyayı file.text() çağırmadan reddeder", async () => {
    const host = mount(
      createElement(ActionToastProvider, null, createElement(SimpleCsvImportPanel, {})),
    );
    const input = host.querySelector<HTMLInputElement>('[data-testid="csv-file-input"]')!;
    const textSpy = vi.fn(async () => "Sembol;Adet\nTHYAO;10");
    const fakeBigFile = {
      name: "dev.csv",
      size: MAX_CSV_BYTES + 1024,
      text: textSpy,
    } as unknown as File;

    Object.defineProperty(input, "files", { value: [fakeBigFile], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitMs();

    expect(textSpy).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="csv-vault-status"]')?.textContent).toContain("2 MB");
  });

  it("buildImportFileFingerprint deterministiktir ve localImportVault en fazla 50 kayıt tutar", async () => {
    const fp1 = buildImportFileFingerprint("\uFEFFSembol;Adet\r\nTHYAO;10\r\n");
    const fp2 = buildImportFileFingerprint("Sembol;Adet\nTHYAO;10");
    expect(fp1).toBe(fp2);
    expect(fp1).toMatch(/^file_[0-9a-f]{16}$/);

    const existing = Array.from({ length: MAX_LOCAL_IMPORT_VAULT_RECORDS + 5 }, (_, idx) => ({
      v: 2,
      idx,
    }));
    localStorage.setItem("kendi_rotan_import_vault_v1", JSON.stringify(existing));

    const preview = importTransactionsFromCsv("Sembol;Adet;Birim Fiyat;Tarih\nTHYAO;10;300;2026-03-01");
    await sealVaultImportPlan(
      {
        fileFingerprint: preview.fileFingerprint,
        transactions: preview.imported,
        acceptedCount: preview.imported.length,
        skippedCount: 0,
        blockedInvalidCount: 0,
      },
      "device-redteam",
    );

    const saved = JSON.parse(localStorage.getItem("kendi_rotan_import_vault_v1") ?? "[]") as unknown[];
    expect(saved).toHaveLength(MAX_LOCAL_IMPORT_VAULT_RECORDS);
  });
});

describe("2. JSON Yedek Derinlik, Bayt & localStorage Kota Koruması", () => {
  it("40+ derinlikli iç içe JSON yedeğini stack overflow yerine INVALID_STRUCTURE ile reddeder", () => {
    let nested: unknown = "leaf";
    for (let i = 0; i < MAX_JSON_DEPTH + 10; i += 1) {
      nested = [nested];
    }
    try {
      canonicalStringify(nested);
      expect.unreachable("Derinlik sınırının BackupError fırlatması gerekirdi");
    } catch (err) {
      expect(err).toBeInstanceOf(BackupError);
      expect((err as BackupError).code).toBe("INVALID_STRUCTURE");
    }
  });

  it("validateBackupPayload 10.000 üzeri dizi uzunluklarını reddeder", () => {
    const state = makeUserState();
    const oversized = {
      ...state,
      netWorthSnapshots: new Array(MAX_BACKUP_ARRAY_ITEMS + 1).fill(null),
    };
    expect(() => validateBackupPayload(oversized)).toThrow(BackupError);
    try {
      validateBackupPayload(oversized);
    } catch (err) {
      expect((err as BackupError).code).toBe("INVALID_STRUCTURE");
    }
  });

  it("Content-Length olmayan 10 MB+ Drive yanıtını JSON.parse öncesinde TOO_LARGE ile reddeder", async () => {
    const hugeBody = " ".repeat(MAX_BACKUP_BYTES + 256);
    const parseSpy = vi.spyOn(JSON, "parse");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("alt=media")) {
        return new Response(hugeBody, { status: 200 });
      }
      return new Response(
        JSON.stringify({
          files: [{ id: "file_1234567890", modifiedTime: "2026-03-10T10:00:00.000Z" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    await expect(downloadBackupFromDrive("valid-token")).rejects.toSatisfy(
      (err: unknown) => err instanceof GoogleDriveError && err.code === "TOO_LARGE",
    );
    await expect(isRemoteDriveBackupEncrypted("valid-token")).rejects.toSatisfy(
      (err: unknown) => err instanceof GoogleDriveError && err.code === "TOO_LARGE",
    );
    expect(parseSpy).not.toHaveBeenCalledWith(hugeBody);
  });

  it("localStorage yazma hatasında (onRestoreState => false) geri yükleme başarı gibi davranmaz", async () => {
    const incoming = makeUserState({ usdTryRate: "42.50" });
    const envelope = await createBackupEnvelope(incoming);
    const json = serializeBackupEnvelope(envelope);
    const onRestoreState = vi.fn(() => false);

    const host = mount(
      createElement(
        ActionToastProvider,
        null,
        createElement(DriveAndFileBackupCard, { state: makeUserState(), onRestoreState }),
      ),
    );

    const input = host.querySelector<HTMLInputElement>('[data-testid="file-backup-input"]')!;
    const file = new File([json], "yedek.json", { type: "application/json" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitMs(40);

    const confirmBtn = host.querySelector<HTMLButtonElement>('[data-testid="backup-restore-confirm-btn"]');
    expect(confirmBtn).not.toBeNull();
    await act(async () => {
      confirmBtn?.click();
    });
    await waitMs(30);

    expect(onRestoreState).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY)).toBeNull();
    expect(host.textContent).toContain("depolama kotası");
    expect(host.textContent).not.toContain("veriler geri yüklendi");
  });
});

describe("3. Object.hasOwn Prototip Koruması & 4. Sürüm Tutarlılığı", () => {
  it("?tab=toString, ?action=constructor ve CSV constructor/toString başlıkları Object.prototype döndürmez", () => {
    expect(normalizeAppTab("toString")).toBeNull();
    expect(normalizeAppTab("constructor")).toBeNull();
    expect(normalizeAppTab("__proto__")).toBeNull();

    const intentTab = parseWidgetNavigationIntent("?tab=toString");
    expect(intentTab.tab).toBeNull();
    expect(intentTab.sheet).toBeNull();

    const intentAction = parseWidgetNavigationIntent("?action=constructor");
    expect(intentAction.tab).toBeNull();
    expect(intentAction.sheet).toBeNull();

    const rows = parseCsvToImportRows("constructor;toString;Sembol;Adet\nX;Y;THYAO;10");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.symbol).toBe("THYAO");
    expect(rows[0]?.quantity).toBe("10");
    expect(rows[0]?.cells?.[0]?.field).toBeUndefined();
    expect(rows[0]?.cells?.[1]?.field).toBeUndefined();
  });

  it("blackBox.ts resolveAppVersion() ile tr.tools.appInfo.versionValue sürüm etiketi v1.0 olarak tutarlıdır", () => {
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "");
    expect(resolveAppVersion()).toBe("v1.0");
    expect(tr.tools.appInfo.versionValue.startsWith("v1.0")).toBe(true);

    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "rc1");
    expect(resolveAppVersion()).toBe("v1.0-rc1");
  });
});
