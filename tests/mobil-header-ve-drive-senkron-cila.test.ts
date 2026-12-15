// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildStateChangeSignature,
  recordDriveRestoreSynced,
  runDriveSmartPullCheck,
} from "@/components/backup/driveAutoSyncEngine";
import {
  evaluateDriveSyncFreshness,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { DashboardChrome } from "@/components/dashboard/DashboardChrome";
import { MarketRefreshBadge } from "@/components/dashboard/MarketRefreshBadge";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  cashflowCategoryLabel,
  expenseCategoryColor,
  incomeCategoryColor,
} from "@/components/fire/cashflowLabels";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";

const mockedDrive = vi.hoisted(() => ({
  trySilentAccessToken: vi.fn(),
  getDriveBackupMetadata: vi.fn(),
  inspectRemoteDriveBackupState: vi.fn(),
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
}));

vi.mock("@/lib/backup/googleDriveBackup", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/googleDriveBackup")>(
    "@/lib/backup/googleDriveBackup",
  );
  return {
    ...actual,
    trySilentAccessToken: mockedDrive.trySilentAccessToken,
    getDriveBackupMetadata: mockedDrive.getDriveBackupMetadata,
    inspectRemoteDriveBackupState: mockedDrive.inspectRemoteDriveBackupState,
    isGoogleDriveConfigured: mockedDrive.isGoogleDriveConfigured,
    isEmbeddedWebView: mockedDrive.isEmbeddedWebView,
  };
});

function buildRealState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    isDemoData: false,
    holdings: [
      {
        id: "real-h-1",
        symbol: "THYAO",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "3000.00",
        costTry: "2500.00",
        updatedAt: "2026-12-12T18:25:00.000Z",
      },
    ],
    cashflows: [],
    customCashflowCategories: [],
    ...overrides,
  };
}

describe("Paket 8 sonrası — mobil üst bar, özel kategori fallback ve Drive banner döngüsü", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    mockedDrive.isGoogleDriveConfigured.mockReturnValue(true);
    mockedDrive.isEmbeddedWebView.mockReturnValue(false);
  });

  it("globals.css el ile tanımlı responsive, gizleme, 44px ve renk noktası sınıflarını içerir", () => {
    const cssPath = path.resolve(process.cwd(), "src/app/globals.css");
    const css = fs.readFileSync(cssPath, "utf8");
    expect(css).toContain(".hidden { display: none; }");
    expect(css).toContain(".sm\\:inline { display: inline; }");
    expect(css).toContain(".sm\\:inline-flex { display: inline-flex; }");
    expect(css).toContain(".sm\\:px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }");
    expect(css).toContain(".min-h-\\[44px\\] { min-height: 44px; }");
    expect(css).toContain(".min-w-\\[44px\\] { min-width: 44px; }");
    expect(css).toContain(".h-2 { height: 0.5rem; }");
    expect(css).toContain(".w-2 { width: 0.5rem; }");
  });

  it("DashboardChrome, MarketRefreshBadge ve PrivacyToggleButton mobil etiketleri hidden sm:inline taşır ve aria-label korur", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        PrivacyProvider,
        null,
        React.createElement(DashboardChrome, {
          activeTab: "ozet",
          onSelectTab: () => {},
          tradeEntryBlocked: false,
          displayCurrency: "TRY",
          onToggleCurrency: () => {},
          marketBadge: React.createElement(MarketRefreshBadge, {
            statusMessage: "Canlı · 19:50",
            loading: false,
            onRefresh: () => {},
          }),
          syncBadge: React.createElement(
            "button",
            {
              type: "button",
              "data-testid": "header-backup-status-button",
              "aria-label": "Yedekleme ve Google Drive ayarlarını aç",
            },
            React.createElement("span", { className: "hidden sm:inline" }, "Drive aktif"),
          ),
        }),
      ),
    );

    expect(html).toContain('aria-label="Canlı · 19:50"');
    expect(html).toContain('aria-label="Fiyatları Yenile"');
    expect(html).toContain('aria-label="Yedekleme ve Google Drive ayarlarını aç"');
    expect(html).toContain('class="hidden truncate sm:inline">Canlı · 19:50</span>');
    expect(html).toContain('class="hidden sm:inline">Fiyatları Yenile</span>');
    expect(html).toContain('class="hidden sm:inline">Drive aktif</span>');
    expect(html).toContain('class="hidden sm:inline">Gizle</span>');
  });

  it("buildStateChangeSignature yalnızca customCashflowCategories değiştiğinde farklı imza üretir", () => {
    const before = buildRealState({ customCashflowCategories: [] });
    const after = buildRealState({
      customCashflowCategories: [
        {
          id: "cat_aidat_mxkkbhab_p3",
          name: "Aidat",
          flow: "EXPENSE",
          color: "oklch(0.60 0.16 292)",
          createdAt: "2026-12-12T18:20:00.000Z",
        },
      ],
    });
    const renamed = buildRealState({
      customCashflowCategories: [
        {
          id: "cat_aidat_mxkkbhab_p3",
          name: "Apartman Aidatı",
          flow: "EXPENSE",
          color: "oklch(0.60 0.16 292)",
          createdAt: "2026-12-12T18:20:00.000Z",
        },
      ],
    });

    expect(buildStateChangeSignature(before)).not.toBe(buildStateChangeSignature(after));
    expect(buildStateChangeSignature(after)).not.toBe(buildStateChangeSignature(renamed));
  });

  it("cashflowCategoryLabel eksik cat_* tanımlarını okunabilir Türkçe ada ve deterministik OKLCH renge dönüştürür", () => {
    expect(cashflowCategoryLabel("cat_aidat_mxkkbhab_p3", [])).toBe("Aidat");
    expect(cashflowCategoryLabel("cat_evcil-hayvan_mxk12_a1", [])).toBe("Evcil Hayvan");
    expect(cashflowCategoryLabel("FOOD", [])).toBe("Gıda");

    const expColor1 = expenseCategoryColor("cat_aidat_mxkkbhab_p3", []);
    const expColor2 = expenseCategoryColor("cat_aidat_mxkkbhab_p3", []);
    const incColor = incomeCategoryColor("cat_kira-ek_abc_1", []);
    expect(expColor1).toMatch(/^oklch\(/);
    expect(expColor1).toBe(expColor2);
    expect(incColor).toMatch(/^oklch\(/);
  });

  it("uzak yedek yüklendikten sonra driveSyncMeta güncellenir, dirtyAt null kalır ve aynı yedek için banner tekrar açılmaz", async () => {
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-12T18:24:00.000Z", sessionNeedsRefresh: true });

    const remoteModifiedTime = "2026-12-12T18:26:00.000Z";
    const exportedAt = "2026-12-12T18:25:55.000Z";
    recordDriveRestoreSynced({
      exportedAt,
      remoteFileId: "drive-file-1",
      remoteModifiedTime,
      checksumSha256: "a".repeat(64),
    });

    const meta = readDriveSyncMeta();
    expect(meta.dirtyAt).toBeNull();
    expect(meta.lastKnownRemoteModifiedAt).toBe(remoteModifiedTime);
    expect(meta.lastAutoSyncAt).toBe(remoteModifiedTime);
    expect(meta.lastSyncedRemoteChecksum).toBe("a".repeat(64));
    expect(meta.sessionNeedsRefresh).toBe(false);

    mockedDrive.trySilentAccessToken.mockResolvedValue("token-1");
    mockedDrive.inspectRemoteDriveBackupState.mockResolvedValue({
      kind: "standard_plain",
      metadata: { id: "drive-file-1", modifiedTime: remoteModifiedTime },
      deviceId: "dev-test",
      exportedAt,
      checksumSha256: "a".repeat(64),
    });

    const outcome = await runDriveSmartPullCheck(buildRealState());
    expect(outcome).toEqual({ status: "in_sync" });

    // 2 saniye tolerans içindeki uzak modifiedTime da tekrar banner tetiklememeli
    expect(
      evaluateDriveSyncFreshness({
        remoteModifiedAt: "2026-12-12T18:26:01.500Z",
        lastKnownRemoteModifiedAt: remoteModifiedTime,
        localUpdatedAt: remoteModifiedTime,
        lastDriveBackupAt: remoteModifiedTime,
        dirtyAt: null,
        isDemoData: false,
        hasPersonalData: true,
      }),
    ).toBe("in_sync");

    // 2 saniyeden daha yeni bir uzak yedek hâlâ algılanmalı
    expect(
      evaluateDriveSyncFreshness({
        remoteModifiedAt: "2026-12-12T18:26:05.000Z",
        lastKnownRemoteModifiedAt: remoteModifiedTime,
        localUpdatedAt: remoteModifiedTime,
        lastDriveBackupAt: remoteModifiedTime,
        dirtyAt: null,
        isDemoData: false,
        hasPersonalData: true,
      }),
    ).toBe("remote_newer");
  });
});
