import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";

export const metadata: Metadata = {
  title: "Veri Silme Politikası — Kendi Rotan",
  description:
    "Kendi Rotan uygulamasında yerel cihaz verilerinin ve Google Drive (drive.appdata) yedeklerinin kalıcı olarak nasıl silineceğine dair adım adım rehber.",
};

export default function VeriSilmePolitikasiPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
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
          <div className="rounded-md border border-slate-200 kr-surface-subtle p-4 space-y-1">
            <h3 className="font-semibold text-slate-900">
              1. Uygulama İçinden Anında Silme (Yerel Cihaz Verisi)
            </h3>
            <p>
              Uygulama içinde <strong>Ayarlar → Tüm Verileri Temizle</strong> seçeneğini
              kullandığınızda bu cihazdaki varlıklar, nakit akışı, BES, borç, mevduat,
              portföyler, kategoriler ve finansal özgürlük ayarları geri döndürülemez biçimde anında
              silinir; para birimi ve kur tercihiniz kalır. Google Drive yedeğiniz silinmez;
              Drive&apos;da yedeğiniz varsa yeni kayıtlarınız, siz{" "}
              <strong>Google Drive&apos;a Yedekle</strong>&apos;ye basana, yedeği geri
              yükleyene veya bir sürüm seçene kadar otomatik yedeklenmez. Öncesinde
              isterseniz verilerinizi <code className="font-mono text-xs">.json</code>{" "}
              dosyası olarak cihazınıza indirebilirsiniz.
            </p>
          </div>

          <div className="rounded-md border border-slate-200 kr-surface-subtle p-4 space-y-1">
            <h3 className="font-semibold text-slate-900">
              2. Yedek Parolasının Unutulması veya Tarayıcı Verisinin Temizlenmesi
            </h3>
            <p>
              Zero-Knowledge (Sıfır Bilgi) mimarisi gereği isteğe bağlı Google Drive yedek
              parolanız sunucuda tutulmaz. Parola unutulduğunda şifreli yedek geliştirici
              tarafından dahi kurtarılamaz. Tarayıcı veya uygulama verisini cihazınızdan
              temizlediğinizde yerel kayıtlarınız kalıcı olarak silinir.
            </p>
          </div>
          <div className="rounded-md border border-slate-200 kr-surface-subtle p-4 space-y-1">
            <h3 className="font-semibold text-slate-900">
              3. Google Drive uygulama verisi (appDataFolder) ve erişim izni
            </h3>
            <p>
              6698 sayılı KVKK uyarınca ad, soyad, TCKN veya banka şifresi toplanmaz. Google Drive
              yedeklemesini kullandıysanız <strong>Ayarlar → Bağlantıyı Kes</strong> ile oturumu
              kapatın. Ardından Google Hesabı → Güvenlik → Üçüncü taraf uygulamaları bölümünden
              Kendi Rotan erişim iznini kaldırın ve gizli{" "}
              <code className="font-mono text-xs">drive.appdata</code> /{" "}
              <code className="font-mono text-xs">appDataFolder</code> uygulama verisini silin.
            </p>
          </div>
          <div className="rounded-md border border-slate-200 kr-surface-subtle p-4 space-y-1">
            <h3 className="font-semibold text-slate-900">4. Cihaz içi Kara Kutu kaydını temizleme</h3>
            <p>
              <strong>Ayarlar → Geri Bildirim</strong> içinden Kara Kutu kayıtlarını temizleyin.
              Bu kayıt yalnızca cihazda <code className="font-mono text-xs">kr_blackbox_v1</code>{" "}
              anahtarında durur; kişisel veri, tutar, sembol veya not içermez.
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
            className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            {tr.legal.privacyLinkLabel}
          </Link>
          <Link
            href="/kullanim-kosullari"
            className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            {trLegal.termsLinkLabel}
          </Link>
          <Link
            href="/"
            className="kr-touch-target rounded-md border border-slate-300 kr-surface px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            {tr.legal.backToAppLabel}
          </Link>
        </div>
      </section>
    </main>
  );
}
