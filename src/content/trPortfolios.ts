/**
 * Kullanıcı tanımlı portföyler ve sabit alt bar (+) hızlı ekle çekmecesi metinleri.
 */
export const trCustomPortfolios = {
  filterAria: "Portföy filtresi",
  allLabel: "Tümü",
  newPortfolioBtn: "+ Yeni Portföy",
  newPortfolioPlaceholder: "Örn: Türk Fonlarım, Evdeki Altınlar",
  createSaveBtn: "Oluştur",
  renameBtn: "Adı Değiştir",
  renamePlaceholder: "Yeni portföy adı",
  deleteBtn: "Portföyü Sil",
  deleteConfirmBtn: "Onayla ve Sil",
  deleteMoveLabel: "İçindeki varlıkları şuraya aktar:",
  deleteMinHint: "En az bir portföy bulunmalıdır.",
  moveLabel: "Portföy",
  moveAria: "Varlığın portföyünü değiştir",
  emptyPortfolioTitle: "Bu portföyde henüz açık varlık yok.",
  emptyPortfolioHint: "Yeni varlık ekleyebilir veya başka bir portföyden bu portföye taşıyabilirsiniz.",
} as const;

export const trQuickAdd = {
  desktopBtnLabel: "+ Ekle",
  desktopBtnAria: "Hızlı ekleme menüsünü aç",
  mobileBtnAria: "Hızlı ekleme çekmecesini aç",
  lockedAria: "Tutarlar gizliyken yeni kayıt ekleme kapalı",
  lockedHint: "Yeni kayıt eklemek için önce tutarları gösterin.",
  drawerTitle: "Hızlı Ekle",
  drawerSubtitle: "Bulunduğunuz ekrandan ayrılmadan yeni kayıt ekleyin.",
  optionQuickAssetTitle: "Varlık Ekle (Hızlı)",
  optionQuickAssetDesc: "Seçili portföye 2 dokunuşla hızlı varlık veya nakit ekleyin.",
  optionTradeTitle: "Alış / Satış İşlemi",
  optionTradeDesc: "Tarihli, kur mühürlü alım-satım ve BES işlemi kaydedin.",
  optionCashflowTitle: "Gelir / Gider Ekle",
  optionCashflowDesc: "Aylık bütçenize tekil veya düzenli nakit akışı girin.",
  quickAssetSheetTitle: "Varlık Ekle (Hızlı)",
  quickAssetPortfolioLabel: "Hedef Portföy",
} as const;

export const trBulkAsset = {
  tabSerial: "Tekli / Seri Ekle",
  tabPaste: "Listeden Yapıştır",
  tabQuickPresets: "2 Dokunuş",
  symbolLabel: "Sembol",
  symbolPlaceholder: "Örn: THYAO, AAPL, TCD, GRAM-ALTIN",
  quantityLabel: "Adet",
  quantityPlaceholder: "Örn: 100 veya 12,5",
  unitPriceLabel: "Birim Fiyat / Maliyet (opsiyonel)",
  unitPricePlaceholder: "Boş bırakılırsa piyasa fiyatı ile izlenir",
  tradeDateLabel: "Tarih (opsiyonel)",
  saveSingleBtn: "Kaydet",
  addToListBtn: "+ Listeye Ekle",
  saveAllPrefix: "Tümünü Kaydet",
  removeRowBtn: "Çıkar",
  draftListTitle: "Eklenecek Taslak Liste",
  pricePendingLabel: "Fiyat belirtilmedi — piyasa fiyatı ile izlenecek",
  pasteLabel: "Excel, Google Sheets veya Not Defterinden Yapıştır",
  pastePlaceholder:
    "THYAO 100\nAAPL; 5; 210.50\nGRAM-ALTIN, 12.5, 3150, Evdeki Altınlar",
  pasteHint:
    "Her satıra Sembol ve Adet yazın; opsiyonel olarak Birim Fiyat, Tarih (YYYY-AA-GG) ve Portföy adı ekleyebilirsiniz.",
  pastePreviewTitle: "Yapıştırılan Liste Önizlemesi",
} as const;

export const trSimpleCsv = {
  downloadSampleBtn: "Örnek CSV İndir",
  targetPortfolioLabel: "Varsayılan Hedef Portföy",
  previewTitle: "Canlı Aktarım Önizlemesi",
  newPortfolioBadge: "Yeni portföy oluşturulacak",
  pricePendingBadge: "Fiyat belirtilmedi — piyasa fiyatı ile izlenecek",
  confirmCommitPrefix: "Aktarımı Onayla",
  resetMemoryBtn: "Belleği Sıfırla",
  emptyPreviewHint: "Önizleme için bir CSV dosyası seçin veya aşağıya satır yapıştırın.",
} as const;
