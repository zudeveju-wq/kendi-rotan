import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GizlilikPolitikasiPage from "@/app/gizlilik/page";
import KullanimKosullariPage from "@/app/kullanim-kosullari/page";
import VeriSilmePolitikasiPage from "@/app/veri-silme/page";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { VoluntarySupportCard } from "@/components/dashboard/VoluntarySupportCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";

const ROOT = path.resolve(__dirname, "..");

const SURFACE_FILES = [
  "src/components/dashboard/SupportFooter.tsx",
  "src/components/dashboard/VoluntarySupportCard.tsx",
  "src/components/dashboard/ToolsTab.tsx",
  "src/components/dashboard/ToolsTabSections.tsx",
  "src/components/help/HowToUseModal.tsx",
  "src/components/help/OnboardingGuideCard.tsx",
  "src/components/help/DataFlowTransparencyTable.tsx",
  "src/components/help/FeedbackDrawer.tsx",
  "src/app/gizlilik/page.tsx",
  "src/app/kullanim-kosullari/page.tsx",
  "src/app/veri-silme/page.tsx",
  "src/app/ayarlar/page.tsx",
  "src/content/tr.ts",
  "src/content/trLegal.ts",
  "src/content/trTools.ts",
  "src/content/trOverviewAndPrivacy.ts",
];

const SPK_NOTE =
  "Kendi Rotan yalnızca kişisel finansal takip ve bilgilendirme amaçlıdır; yatırım danışmanlığı, tavsiye veya getiri garantisi sunmaz.";

function readSurface(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function renderToolsTab(isAndroidApp: boolean): string {
  return renderToStaticMarkup(
    createElement(
      PrivacyProvider,
      { defaultPrivate: false },
      createElement(ToolsTab, {
        state: createDefaultState(),
        isAndroidApp,
        onToggleCurrency: () => undefined,
        onResetToDemo: () => undefined,
        onClearAll: () => undefined,
        onRestoreState: () => undefined,
      }),
    ),
  );
}

describe("Paket 9 — Ayarlar, gönüllü destek ve uyumluluk", () => {
  it("Android TWA kartında harici destek bağlantısı yoktur", () => {
    const html = renderToStaticMarkup(
      createElement(VoluntarySupportCard, {
        isAndroidApp: true,
        donationUrl: "https://buymeacoffee.com/kendirotan",
      }),
    );
    const cardSource = readSurface("src/components/dashboard/VoluntarySupportCard.tsx");

    expect(cardSource).toContain("isKendiRotanAndroidUserAgent");
    expect(html.replaceAll("&amp;", "&")).toContain("Ücretsiz & Reklamsız Bağımsız Proje");
    expect(html).not.toContain("buymeacoffee");
    expect(html).not.toContain("https://");
    expect(html).not.toContain('data-testid="support-donation-link"');
    expect(html).not.toContain('data-testid="support-project-button"');
    expect(html.toLocaleLowerCase("tr")).not.toContain("bağış");
  });

  it("web kartı gönüllü destek dilini ve sıfır dijital karşılığı gösterir", () => {
    const html = renderToStaticMarkup(
      createElement(VoluntarySupportCard, {
        isAndroidApp: false,
        donationUrl: "https://github.com/sponsors/kendi-rotan",
      }),
    );

    expect(html).toContain("Gönüllü Destek");
    expect(html).toContain("Projeyi Yaşat");
    expect(html).toContain("rozet, özel tema veya kilitli özellik yoktur");
    expect(html).toContain("%100 ücretsiz, reklamsız ve takipçisizdir");
    expect(html).toContain('data-testid="support-project-button"');
    expect(html.toLocaleLowerCase("tr")).not.toContain("bağış");
  });

  it("alt bilgi yalnızca yasal bağlantı ve nötr SPK notu taşır", () => {
    const html = renderToStaticMarkup(
      createElement(SupportFooter, {
        donationUrl: "https://buymeacoffee.com/kendirotan",
        hideSupport: false,
      }),
    );
    const source = readSurface("src/components/dashboard/SupportFooter.tsx");

    expect(html).toContain('href="/gizlilik"');
    expect(html).toContain('href="/kullanim-kosullari"');
    expect(html).toContain('href="/veri-silme"');
    expect(html).toContain(SPK_NOTE);
    expect(html).not.toContain("buymeacoffee");
    expect(html).not.toContain('data-testid="support-donation-link"');
    expect(html).not.toContain('data-testid="support-project-button"');
    expect(source).not.toContain("bg-white");
    expect(source).not.toContain("pb-28");
  });

  it("arayüz ve yasal kaynaklarda bağış ile Neon Bulut Kasa yoktur", () => {
    for (const rel of SURFACE_FILES) {
      const src = readSurface(rel);
      expect(src.toLocaleLowerCase("tr"), rel).not.toContain("bağış");
      expect(src, rel).not.toMatch(/Neon Bulut Kasa/i);
    }
  });

  it("Ayarlar 6 grubu, rehber çekmecesi ve KVKK tablosunu sıralı kurar", () => {
    const html = renderToolsTab(false);
    const ids = [
      "support-project-card",
      "tools-group-backup",
      "tools-group-appearance",
      "tools-group-guide",
      "tools-group-feedback",
      "tools-group-legal",
      "tools-group-data",
    ];
    let last = -1;
    for (const id of ids) {
      const index = html.indexOf(`data-testid="${id}"`);
      expect(index, id).toBeGreaterThan(last);
      last = index;
    }

    expect(html).toContain("Verin nereye gidiyor?");
    expect(html).toContain("localStorage");
    expect(html).toContain("drive.appdata");
    expect(html).toContain("OAuth 2.1 PKCE");
    expect(html).toContain("kr_blackbox_v1");
    expect(html).toContain("anonymous_daily_error_counts");
    expect(html).toContain("settings-blackbox-summary");
    expect(html).toContain(SPK_NOTE);
    expect(html).toContain('data-testid="tools-feedback-open-btn"');
    expect(html).toContain('data-testid="how-to-use-trigger"');

    const howTo = readSurface("src/components/help/HowToUseModal.tsx");
    expect(howTo).toContain("BottomSheetShell");
    expect(howTo).toContain("Varlık ve Bütçe Ekle");
    expect(howTo).toContain("Canlı ve Tarihsel Takip");
    expect(howTo).toContain("Google Drive veya Yerel JSON Yedeği");
    expect(howTo).not.toContain("bg-white");
    expect(howTo).not.toContain("pb-28");
    expect(howTo).not.toContain("sticky bottom-0");
    expect(howTo).not.toContain("Neon Bulut Kasa");
  });

  it("Android Ayarlar sekmesi harici destek adresini basmaz", () => {
    const html = renderToolsTab(true);
    expect(html.replaceAll("&amp;", "&")).toContain("Ücretsiz & Reklamsız Bağımsız Proje");
    expect(html).not.toContain("buymeacoffee");
    expect(html).not.toContain('data-testid="support-donation-link"');
    expect(html).not.toContain('data-testid="support-project-button"');
  });

  it("gizlilik, kullanım koşulları ve veri silme güncel mimariyi anlatır", () => {
    const privacy = renderToStaticMarkup(createElement(GizlilikPolitikasiPage));
    expect(privacy).toContain("Verin nereye gidiyor?");
    expect(privacy).toContain("drive.appdata");
    expect(privacy).toContain("OAuth 2.1 PKCE");
    expect(privacy).toContain("AES-256-GCM");
    expect(privacy).toContain("kr_blackbox_v1");
    expect(privacy).toContain("anonymous_daily_error_counts");
    expect(privacy).toContain("mailto:");
    expect(privacy).toContain("Vercel");
    expect(privacy).not.toMatch(/Neon Bulut Kasa/i);
    expect(privacy.toLocaleLowerCase("tr")).not.toContain("bağış");

    const terms = renderToStaticMarkup(createElement(KullanimKosullariPage));
    expect(terms).toContain(SPK_NOTE);
    expect(terms).toContain("gönüllü destek");
    expect(terms).toContain("6362 sayılı Sermaye Piyasası Kanunu");
    expect(terms.toLocaleLowerCase("tr")).not.toContain("bağış");

    const deletion = renderToStaticMarkup(createElement(VeriSilmePolitikasiPage));
    expect(deletion).toContain("Ayarlar → Tüm Verileri Temizle");
    expect(deletion).toContain("appDataFolder");
    expect(deletion).toContain("Google Hesabı");
    expect(deletion).toContain("drive.appdata");
    expect(deletion).toContain("kr_blackbox_v1");
    expect(deletion).toContain("Parola unutulduğunda");
    expect(deletion.toLocaleLowerCase("tr")).not.toContain("bağış");
    expect(deletion).not.toMatch(/Neon Bulut Kasa/i);
  });
});
