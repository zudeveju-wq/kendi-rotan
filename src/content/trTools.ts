/**
 * Ayarlar (5 grup), birlesik ekleme sekmeleri ve portfoy turleri sozlugu.
 */
export const trTools = {
  groups: {
    backupTitle: "1. Yedekleme & Güvenlik",
    backupDesc: "Google Drive E2EE otomatik yedekleme ve yerel .json dosya yedekleme/geri yükleme.",
    appearanceTitle: "2. Görünüm & Gizlilik",
    appearanceDesc: "Tema, gizlilik modu (****), para birimi, bildirimler ve veri şeffaflığı.",
    calculatorsTitle: "3. Hesaplayıcılar & Araçlar",
    calculatorsDesc: "Halka Arz tavan, BES %20 ve TÜFE reel getiri hesaplayıcıları.",
    dataTitle: "4. Veri & İçe Aktarım",
    dataDesc: "CSV/Excel içe aktarma, örnek veri ve sıfırlama kontrolleri.",
    appTitle: "5. Uygulama & Destek",
    appDesc: "Nasıl kullanılır rehberi, sürüm bilgisi ve gönüllü destek.",
  },
  appearance: {
    themeLabel: "Tema",
    privacyLabel: "Gizlilik Modu (****)",
    currencyLabel: "Görüntüleme Para Birimi",
  },
  dataControls: {
    resetToDemoBtn: "Demo Veriye Sıfırla",
    resetToDemoConfirm: "Evet, Demo Veriye Dön",
    clearAllBtn: "Tüm Verileri Temizle",
    clearAllConfirm: "Evet, Tümünü Sil",
    resetHint: "Mevcut verilerinizi sıfırlamadan önce yedek almanız önerilir.",
  },
  appInfo: {
    versionLabel: "Sürüm",
    versionValue: "v2.0 (Yerel Depolama + Google Drive E2EE · $0/ay)",
    howToUseLabel: "Uygulama Rehberi",
  },
  tradeTabs: {
    single: "Alım/Satım",
    bulk: "Toplu/Yapıştır",
    bes: "BES",
    besUnavailable: "BES işlemleri için sözleşme yöneticisi gereklidir.",
  },
  portfolioTypes: {
    label: "Portföy Türü",
    genel: "Genel",
    uzun_vade: "Uzun Vade",
    temettu: "Temettü",
    kripto: "Kripto",
    hedef: "Hedef",
  },
} as const;
