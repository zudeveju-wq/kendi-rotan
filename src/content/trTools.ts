/**
 * Ayarlar (6 satir), birlesik ekleme sekmeleri ve portfoy turleri sozlugu.
 */
export const trTools = {
  groups: {
    backupTitle: "1. Yedekleme ve Google Drive",
    backupDesc: "İsteğe bağlı Google Drive (drive.appdata) ve yerel JSON yedekleme.",
    appearanceTitle: "2. Görünüm ve Gizlilik",
    appearanceDesc: "Tema, Gizlilik Modu (****), bildirimler ve isteğe bağlı anonim istatistikler.",
    guideTitle: "3. Nasıl Kullanılır ve Veri Rehberi",
    guideDesc: "Kısa kullanım adımları ve verinizin nereye gittiği.",
    feedbackTitle: "4. Geri Bildirim ve Tanılama",
    feedbackDesc: "E-posta ile geri bildirim ve cihaz içi Kara Kutu özeti.",
    legalTitle: "5. Yasal ve Uyumluluk",
    legalDesc: "Gizlilik, kullanım koşulları, veri silme ve bilgilendirme notu.",
    dataTitle: "6. Veri Yönetimi",
    dataDesc: "Güvenli yerel sıfırlama, içe aktarma ve BES %20 hesap aracı.",
  },
  appearance: {
    themeLabel: "Tema",
    privacyLabel: "Gizlilik Modu (****)",
    currencyLabel: "Görüntüleme Para Birimi",
  },
  dataControls: {
    clearAllBtn: "Tüm Verileri Temizle",
    clearAllConfirm: "Evet, Tümünü Sil",
    resetHint:
      "Bu cihazdaki kayıtlarınız silinir: varlıklar, nakit akışı, BES, borç, mevduat, portföyler, kategoriler ve finansal özgürlük ayarları. Para birimi ve kur tercihiniz kalır. Google Drive yedeğiniz silinmez; Drive'da yedeğiniz varsa yeni kayıtlarınız, siz Google Drive'a Yedekle'ye basana, yedeği geri yükleyene veya bir sürüm seçene kadar otomatik yedeklenmez. Önce yedek almanız önerilir.",
  },
  appInfo: {
    versionLabel: "Sürüm",
    versionValue: "v1.0 (Yerel Depolama + Google Drive E2EE · $0/ay)",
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
