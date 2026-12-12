import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";

export const metadata: Metadata = {
  title: "Gizlilik Politikası — Kendi Rotan",
  description:
    "Kendi Rotan Zero-Knowledge (Sıfır Bilgi) gizlilik politikası: Argon2id + AES-256-GCM istemci tarafı şifreleme, sıfır izleyici ve veri güvenliği ilkeleri.",
};

export default function GizlilikPolitikasiPage() {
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
        <h1 className="text-2xl font-bold text-slate-900">{tr.legal.privacyTitle}</h1>
        <p className="text-sm text-slate-600">{tr.legal.privacySubtitle}</p>
      </header>

      <section className="kr-card p-6 space-y-3" aria-labelledby="zk-architecture">
        <h2 id="zk-architecture" className="text-lg font-semibold text-slate-900">
          1. Zero-Knowledge (Sıfır Bilgi) Mimarisi
        </h2>
        <p className="text-sm text-slate-700">
          Kendi Rotan, finansal mahremiyetinizi korumak için sıfır bilgi (Zero-Knowledge)
          mimarisiyle tasarlanmıştır. Portföy varlıklarınız, alım-satım işlemleriniz, nakit
          akışı kayıtlarınız ve BES sözleşme verileriniz varsayılan olarak yalnızca kendi
          cihazınızın tarayıcı/uygulama deposunda saklanır.
        </p>
        <p className="text-sm text-slate-700">
          İsteğe bağlı Google Drive yedeklemesini kullanmayı seçtiğinizde yedek dosyası
          yalnızca kendi Google hesabınızdaki gizli uygulama klasörüne (
          <code className="font-mono text-xs">drive.appdata</code>) kaydedilir; parola ile
          korumayı açarsanız cihaz içinde <strong>Argon2id + AES-256-GCM</strong> ile
          şifrelenir. Kendi Rotan sunucularına asla düz metin finansal veri, kimlik numarası,
          ad-soyad, telefon numarası veya e-posta adresi gönderilmez.
        </p>
      </section>

      <section className="kr-card p-6 space-y-3" aria-labelledby="third-parties">
        <h2 id="third-parties" className="text-lg font-semibold text-slate-900">
          2. Veri İşleme ve Üçüncü Taraflar
        </h2>
        <p className="text-sm text-slate-700">
          Uygulama içerisinde hiçbir reklam ağı, davranışsal analitik aracı veya üçüncü
          taraf izleyici SDK bulunmaz. Kullanıcı profillemesi yapılmaz, çerez tabanlı
          reklam takibi uygulanmaz ve hiçbir veri üçüncü taraflarla paylaşılmaz veya
          satılmaz.
        </p>
        <p className="text-sm text-slate-700">
          Güncel piyasa fiyatlarının görüntülenmesi için sunucu tarafında yalnızca anonim
          sembol sorguları yapılır; bu sorgular kullanıcı kimliği veya portföy miktarıyla
          ilişkilendirilmez.
        </p>
      </section>

      <section className="kr-card p-6 space-y-3" aria-labelledby="local-notifications">
        <h2 id="local-notifications" className="text-lg font-semibold text-slate-900">
          3. Yerel Bildirimler ve İsteğe Bağlı Anonim İstatistikler
        </h2>
        <p className="text-sm text-slate-700">
          Günlük nakit akışı, ay sonu bütçe özeti ve BES hatırlatma tercihleri yalnızca
          cihazınızda saklanır. Android uygulamasında bildirimler yerel zamanlayıcı
          (WorkManager) ile cihaz içinde planlanır; bildirim içeriklerine veya sunucuya
          asla finansal tutar, portföy bakiyesi ya da kişisel bilgi gönderilmez.
        </p>
        <p className="text-sm text-slate-700">
          <strong>Anonim Günlük Kullanım Sayaçları (İsteğe Bağlı):</strong> Varsayılan
          olarak kapalıdır. <strong>Ayarlar → Bildirim Tercihleri</strong>{" "}
          bölümünden açıkça onay vermeniz halinde yalnızca kimliksiz günlük toplam
          sayaçlar (platform türü ve genel özellik kullanım sayısı) kaydedilir. Bu
          sayaçlarda cihaz kimliği, IP adresi, konum, portföy sembolü veya finansal tutar
          kesinlikle yer almaz ve üçüncü taraflarla paylaşılmaz.
        </p>
      </section>

      <section className="kr-card p-6 space-y-3" aria-labelledby="user-rights">
        <h2 id="user-rights" className="text-lg font-semibold text-slate-900">
          4. Kullanıcı Hakları ve Kalıcı Veri Silme
        </h2>
        <p className="text-sm text-slate-700">
          Verilerinizin tek sahibi sizsiniz. İstediğiniz zaman cihazınızdaki tüm yerel
          verileri ve varsa Google Drive (<code className="font-mono text-xs">drive.appdata</code>)
          yedeğinizi kalıcı olarak silebilir, ayrıca verilerinizi tek tıkla yerel{" "}
          <code className="font-mono text-xs">.json</code> dosyası olarak dışa aktarabilirsiniz.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            href="/veri-silme"
            className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            Veri Silme Adımlarını İncele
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

      <section className="kr-card p-6 space-y-3" aria-labelledby="kvkk-classification">
        <h2 id="kvkk-classification" className="text-lg font-semibold text-slate-900">
          {trLegal.kvkk.heading}
        </h2>
        <p className="text-sm text-slate-700">{trLegal.kvkk.noIdentityData}</p>
        <ul className="space-y-2 text-sm text-slate-700">
          {trLegal.kvkk.storageBreakdown.map((item) => (
            <li key={item.id} className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <strong className="font-semibold text-slate-900">{item.lead}</strong> {item.body}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
