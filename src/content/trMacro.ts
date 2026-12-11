/**
 * Paket C: Resmi Aylık TÜFE/CPI Alım Gücü ve %0 Bazlı Benchmark Kıyaslaması Türkçe metinleri.
 * (src/content/tr.ts 400 satır sınırında olduğu için ayrı modülde tutulur.)
 */
export const trMacro = {
  inflation: {
    modeSwitchAria: "Enflasyon para birimi seçimi",
    tabTry: "TL Enflasyonu",
    tabUsd: "Dolar Enflasyonu",
    requiredToPreserveLabel: "Alım Gücünü Korumak İçin Gereken",
    currentPortfolioValueLabel: "Güncel Portföy Değeri",
    realGapLabel: "Reel Alım Gücü Farkı",
    cumulativeInflationPrefix: "Kümülatif enflasyon",
    sourceTry: "Kaynak: Resmi Aylık TÜFE",
    sourceUsd: "Kaynak: Resmi Aylık ABD CPI",
    updatedPrefix: "Güncel",
    emptyHint: "Alım gücü hesabı için portföyüne en az bir varlık ekle.",
  },
  benchmark: {
    title: "Benchmark Kıyaslaması (%0 Bazlı)",
    subtitle: "Portföyün ile seçili göstergeyi aynı başlangıç gününden %0,00 ile karşılaştırır",
    selectorAria: "Benchmark göstergesi seçimi",
    scopeSelectorAria: "Benchmark portföy kapsamı seçimi",
    rangeSelectorAria: "Benchmark zaman aralığı seçimi",
    portfolioLegend: "Portföy",
    diffLabel: "Fark (Alfa)",
    baselineLabel: "%0,00 başlangıç",
    loading: "Benchmark geçmişi yükleniyor...",
    emptyInsufficient: "Kıyaslama için en az 2 günlük portföy ve benchmark verisi gerekiyor.",
    portfolioScopeAll: "Tümü",
    ranges: {
      "1A": "1A",
      "3A": "3A",
      "6A": "6A",
      YBB: "YBB",
      "1Y": "1Y",
      "TÜMÜ": "TÜMÜ",
    },
    chips: {
      GOLD: "Gram Altın",
      USD: "USD",
      BIST100: "BIST 100",
      SP500: "S&P 500",
      BTC: "BTC",
    },
  },
} as const;
