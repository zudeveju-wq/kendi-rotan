/**
 * Faz 3B: Demo/gerçek veri ayrımı, Özet ana kart cilası ve Ayarlar şeffaflık kutusu metinleri.
 */
export const trDemoMode = {
  bannerAria: "Örnek veri modu bildirimi",
  bannerTitle: "Örnek verilerle inceliyorsun",
  bannerDesc: "İstersen tüm örnek kayıtları tek tıkla temizleyip kendi verinle sıfırdan başlayabilirsin.",
  bannerClearBtn: "Örnekleri Temizle ve Kendi Verinle Başla",
  clearedToast: "Örnek veriler temizlendi. Artık kendi verinle başlayabilirsin.",
  confirmTitle: "Kendi verinle başlamak ister misin?",
  confirmDesc:
    "Şu an örnek verileri inceliyorsun. İlk kaydını eklemeden önce örnek verileri temizleyebilir veya örneklerin yanına ekleyebilirsin.",
  confirmCleanBtn: "Örnek verileri silip yalnızca kendi kaydınla başla",
  confirmCleanBadge: "Önerilen",
  confirmKeepBtn: "Örneklerin yanına ekle",
  confirmCancelBtn: "Vazgeç",
} as const;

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
