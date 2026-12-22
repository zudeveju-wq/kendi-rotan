/**
 * Faz 3B: Özet ana kart cilası ve Ayarlar şeffaflık kutusu metinleri.
 */
export const trOverviewPolish = {
  approxUsdAria: "Yaklaşık dolar karşılığı",
  chartMinLabel: "En Düşük",
  chartMaxLabel: "En Yüksek",
  humanSummaryAria: "Portföy sade özeti",
  humanSummaryEmpty:
    "Henüz kayıtlı birikimin yok. İlk varlığını veya gelir/giderini ekleyerek özetini oluşturabilirsin.",
  inflationLossLabel: "Alım gücü kaybı",
  inflationGainLabel: "Enflasyon üstü kazanç",
  purchasingPowerNowLabel: "Alım gücü karşılığı",
  purchasingPowerErosionLabel: "Enflasyon erimesi",
  inflationBasisPrefix: "Baz TÜFE",
} as const;

export const trTransparency = {
  ariaLabel: "Verin nereye gidiyor şeffaflık bilgisi",
  title: "Verin nereye gidiyor?",
  dataColumn: "Veri",
  destinationColumn: "Nereye gider",
  items: [
    {
      id: "device-records",
      lead: "Portföy, işlemler, bütçe, BES ve özel kategoriler",
      body: "Yalnızca cihazınız (localStorage / tarayıcı deposu); sunucuya gönderilmez.",
    },
    {
      id: "google-drive",
      lead: "İsteğe bağlı Google Drive yedeği",
      body: "Yalnızca kendi Google Drive gizli uygulama klasörünüz (drive.appdata, OAuth 2.1 PKCE, isteğe bağlı istemci tarafı AES-256-GCM + Argon2id E2EE).",
    },
    {
      id: "local-json",
      lead: "Yerel dosya yedeği",
      body: "Doğrudan cihazınıza indirilen veya paylaşılan JSON dosyası.",
    },
    {
      id: "black-box",
      lead: "Hata kayıtları (Kara Kutu)",
      body: "Yalnızca cihaz içi kr_blackbox_v1 (en fazla 200 olay, kişisel veri/tutar/sembol/not içermez, yalnızca opak KR-* kodları).",
    },
    {
      id: "anonymous-counts",
      lead: "Anonim hata/olay sayaçları (varsayılan kapalı, yalnızca kullanıcı açarsa)",
      body: "Neon Postgres anonymous_daily_error_counts (yalnızca günlük sabit enum sayaç; IP, cihaz kimliği, serbest metin ve finansal veri yok).",
    },
    {
      id: "market-cache",
      lead: "Piyasa fiyatları ve makro veriler",
      body: "Genel piyasa önbelleği (Neon/CDN); kişisel portföyünüz sunucuya iletilmez.",
    },
  ],
} as const;
