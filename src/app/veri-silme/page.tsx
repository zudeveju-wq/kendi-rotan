import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";

export const metadata: Metadata = {
  title: "Veri Silme Politikası — Kendi Rotan",
  description:
    "Kendi Rotan uygulamasında yerel cihaz verilerinin ve şifreli bulut kasası kaydının kalıcı olarak nasıl silineceğine dair adım adım rehber.",
};

export default function VeriSilmePolitikasiPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          {tr.legal.backToAppLabel}
        </Link>
        <span className="text-xs text-slate-600">{trLegal.versionLabel}</span>
      </div>

      <header className="kr-card p-6 space-y-2">
        <h1 className="text-2xl font-bold text-slate-900">{tr.legal.dataDeletionTitle}</h1>
        <p className="text-sm text-slate-600">{tr.legal.dataDeletionSubtitle}</p>
      </header>

      <section className="kr-card p-6 space-y-4" aria-labelledby="deletion-steps">
        <h2 id="deletion-steps" className="text-lg font-semibold text-slate-900">
          Kalıcı Veri Silme Adımları
        </h2>

        <div className="space-y-3 text-sm text-slate-700">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-1">
            <h3 className="font-semibold text-slate-900">
              1. Uygulama İçinden Anında Silme (Yerel + Bulut Kasası)
            </h3>
            <p>
              Uygulama içinde <strong>TR &amp; Gizlilik → Tüm Veriyi Sil</strong> (veya{" "}
              <strong>Bulut Kasasını Sil</strong>) seçeneğini kullandığınızda hem yerel
              cihazınızdaki tüm portföy, nakit akışı ve BES verileri hem de sunucudaki
              şifreli kasa kaydınız geri döndürülemez biçimde anında silinir. Cihazda aktif
              bir kasa anahtarı kayıtlı değilse yerel veriler anında temizlenir; varsa bulut
              kasanızı kasa anahtarınızla <strong>Bulut Kasasını Sil</strong> düğmesinden
              ayrıca silebilirsiniz.
            </p>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-1">
            <h3 className="font-semibold text-slate-900">
              2. Kasa Şifresinin Unutulması veya Cihaz Verisinin Temizlenmesi
            </h3>
            <p>
              Zero-Knowledge (Sıfır Bilgi) mimarisi gereği kasa şifreniz ve kurtarma
              anahtarınız sunucuda tutulmaz. Kasa şifresi unutulduğunda veriler geliştirici
              tarafından dahi kurtarılamaz. Tarayıcı veya uygulama verisini cihazınızdan
              temizlediğinizde yerel cihaz anahtarı kalıcı olarak yok olur.
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-1">
            <h3 className="font-semibold text-slate-900">
              3. Google Drive (drive.appdata) Yedek Bağlantısının Kaldırılması ve 6698 Sayılı KVKK
            </h3>
            <p>
              6698 sayılı KVKK uyarınca ad, soyad, TCKN veya banka şifresi toplanmaz. Google Drive
              yedeklemesini kullandıysanız <strong>Ayarlar → Bağlantıyı Kes</strong> seçeneğiyle
              oturum çerezini anında iptal edebilir, Google Hesabım → Güvenlik → Üçüncü taraf
              uygulamaları bölümünden Kendi Rotan erişimini ve gizli{" "}
              <code className="font-mono text-xs">drive.appdata</code> yedeğini kalıcı olarak
              silebilirsiniz.
            </p>
          </div>
        </div>
      </section>

      <section className="kr-card p-6 space-y-3" aria-labelledby="deletion-links">
        <h2 id="deletion-links" className="text-lg font-semibold text-slate-900">
          İlgili Sayfalar
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/gizlilik"
            className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            {tr.legal.privacyLinkLabel}
          </Link>
          <Link
            href="/kullanim-kosullari"
            className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            {trLegal.termsLinkLabel}
          </Link>
          <Link
            href="/"
            className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            {tr.legal.backToAppLabel}
          </Link>
        </div>
      </section>
    </main>
  );
}
