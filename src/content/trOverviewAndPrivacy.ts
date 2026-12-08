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
  items: [
    {
      id: "stays-on-device",
      lead: "Cihazında kalır:",
      body: "Varlıkların ve bütçen cihazında saklanır; istersen tek tıkla dosya (.json) olarak cihazına veya iCloud'a yedekleyebilirsin. Banka şifresi istenmez.",
    },
    {
      id: "encrypted-cloud",
      lead: "Sunucuya açık gitmez:",
      body: "Google Drive yedeği yalnızca kendi Google hesabındaki gizli uygulama klasörüne kaydedilir ve Kendi Rotan sunucularından geçmez; eski bulut kasası ise cihazda şifrelenir.",
    },
    {
      id: "no-ads-no-tracking",
      lead: "Reklam ve takip yok:",
      body: "Uygulama %100 ücretsizdir; verilerin satılmaz, diğer Drive dosyalarına erişilmez ve üçüncü taraflarla paylaşılmaz.",
    },
  ],
} as const;
