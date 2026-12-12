import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GizlilikPolitikasiPage, { metadata as gizlilikMetadata } from "@/app/gizlilik/page";
import manifest from "@/app/manifest";
import VeriSilmePolitikasiPage, { metadata as veriSilmeMetadata } from "@/app/veri-silme/page";
import { isKendiRotanAndroidUserAgent } from "@/components/dashboard/androidAppUa";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import { VoluntarySupportCard } from "@/components/dashboard/VoluntarySupportCard";

describe("Google Play Store TWA & Yasal Sayfa Uyumlulugu", () => {
  it("gizlilik politikasi sayfasi Zero-Knowledge ve veri guvenligi bilgilerini render eder", () => {
    expect(String(gizlilikMetadata.title)).toContain("Gizlilik Politikası");
    expect(String(gizlilikMetadata.description)).toContain("Zero-Knowledge");

    const html = renderToStaticMarkup(createElement(GizlilikPolitikasiPage));
    expect(html).toContain("Gizlilik Politikası");
    expect(html).toContain("Zero-Knowledge");
    expect(html).toContain("Argon2id + AES-256-GCM");
    expect(html).toContain("reklam ağı, davranışsal analitik aracı veya üçüncü taraf izleyici SDK bulunmaz");
    expect(html).toContain('href="/veri-silme"');
    expect(html).toContain('href="/"');
    expect(html).toContain("← Uygulamaya Dön");
  });

  it("veri silme politikasi sayfasi kalici silme adimlarini render eder", () => {
    expect(String(veriSilmeMetadata.title)).toContain("Veri Silme Politikası");
    expect(String(veriSilmeMetadata.description)).toContain("kalıcı olarak");

    const html = renderToStaticMarkup(createElement(VeriSilmePolitikasiPage));
    expect(html).toContain("Veri Silme Politikası");
    expect(html).toContain("Ayarlar → Tüm Verileri Temizle");
    expect(html).toContain("drive.appdata");
    expect(html).toContain("Parola unutulduğunda");
    expect(html).toContain('href="/gizlilik"');
    expect(html).toContain('href="/"');
  });

  it("manifest() cikisi Play Store TWA ve maskable ikon kurallarini eksiksiz saglar", () => {
    const data = manifest();

    expect(data.id).toBe("/");
    expect(data.start_url).toBe("/");
    expect(data.scope).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.orientation).toBe("portrait");
    expect(data.lang).toBe("tr");
    expect(data.dir).toBe("ltr");
    expect(data.categories).toEqual(["finance"]);

    const icons = data.icons ?? [];
    expect(icons.some((icon) => icon.src === "/icons/icon-192.png?v=2" && icon.purpose === "any")).toBe(
      true,
    );
    expect(icons.some((icon) => icon.src === "/icons/icon-512.png?v=2" && icon.purpose === "any")).toBe(
      true,
    );
    expect(
      icons.some((icon) => icon.src === "/icons/icon-maskable-512.png?v=2" && icon.purpose === "maskable"),
    ).toBe(true);
    expect(icons.every((icon) => icon.purpose !== ("any maskable" as never))).toBe(true);
  });

  it("SupportFooter alt bilgide gizlilik ve veri silme baglantilarini erisilebilir hedeflerle sunar", () => {
    const html = renderToStaticMarkup(createElement(SupportFooter));

    expect(html).toContain('data-testid="support-privacy-link"');
    expect(html).toContain('href="/gizlilik"');
    expect(html).toContain("Gizlilik Politikası");

    expect(html).toContain('data-testid="support-data-deletion-link"');
    expect(html).toContain('href="/veri-silme"');
    expect(html).toContain("Veri Silme");

    expect(html).toContain("min-h-[44px]");
  });

  it("KendiRotanAndroid User-Agent tespitini dogru yapar ve Android uygulamasinda bagis alanini gizler", () => {
    expect(isKendiRotanAndroidUserAgent("KendiRotanAndroid/1.0")).toBe(true);
    expect(
      isKendiRotanAndroidUserAgent(
        "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 KendiRotanAndroid/1.0",
      ),
    ).toBe(true);
    expect(isKendiRotanAndroidUserAgent("KendiRotanAndroid/2.1")).toBe(true);

    expect(isKendiRotanAndroidUserAgent(null)).toBe(false);
    expect(isKendiRotanAndroidUserAgent(undefined)).toBe(false);
    expect(isKendiRotanAndroidUserAgent("")).toBe(false);
    expect(
      isKendiRotanAndroidUserAgent(
        "Mozilla/5.0 (Linux; Android 15) Chrome/130.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe(false);
    expect(isKendiRotanAndroidUserAgent("FakeKendiRotanAndroid/1.0")).toBe(false);

    const webHtml = renderToStaticMarkup(
      createElement(VoluntarySupportCard, {
        isAndroidApp: false,
        donationUrl: "https://buymeacoffee.com/kendirotan",
      }),
    );
    expect(webHtml).toContain('data-testid="support-project-button"');

    const androidCard = renderToStaticMarkup(
      createElement(VoluntarySupportCard, {
        isAndroidApp: true,
        donationUrl: "https://buymeacoffee.com/kendirotan",
      }),
    );
    expect(androidCard).not.toContain("buymeacoffee");
    expect(androidCard).not.toContain('data-testid="support-donation-link"');
    expect(androidCard.replaceAll("&amp;", "&")).toContain("Ücretsiz & Reklamsız Bağımsız Proje");

    const androidHtml = renderToStaticMarkup(
      createElement(SupportFooter, {
        donationUrl: "https://buymeacoffee.com/kendirotan",
        hideSupport: true,
      }),
    );
    expect(androidHtml).not.toContain('data-testid="support-project-button"');
    expect(androidHtml).not.toContain('data-testid="support-project-details"');
    expect(androidHtml).not.toContain('data-testid="support-donation-link"');
    expect(androidHtml).not.toContain("Destekle");
    expect(androidHtml).not.toContain("Ücret duvarı");
    expect(androidHtml).toContain('data-testid="support-privacy-link"');
    expect(androidHtml).toContain('href="/gizlilik"');
    expect(androidHtml).toContain('data-testid="support-data-deletion-link"');
    expect(androidHtml).toContain('href="/veri-silme"');
  });
});
