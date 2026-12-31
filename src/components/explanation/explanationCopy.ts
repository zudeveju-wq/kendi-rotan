export const EXPLANATION_COPY = {
  roundingNote: "Tutarlar kuruşa yuvarlandığı için 1 kuruşluk fark olabilir.",
  netWorth: {
    ariaLabel: "Net varlık nasıl hesaplandı?",
    meaning: "Varlıklarınızın bugünkü değerinden borçlarınız çıkarılır.",
    unvestedBesNote: "Henüz hak edilmemiş BES devlet katkısı bu tutara dahil değildir.",
    partialDebtNote:
      "Kayıtlı borcunuzun tamamı net varlıktan düşülmüyor; düşülmeyen borçlar hariç bırakılmıştır.",
    missingUsdRateNote: "Dolar kuru alınamadığı için dolar karşılığı hesaplanamıyor.",
    approxFxNote: (currencies: string) =>
      `${currencies} kuru geçici olarak alınamadığı için yaklaşık kur kullanıldı.`,
  },
  savingsRate: {
    ariaLabel: "Tasarruf oranı nasıl hesaplandı?",
    meaning: "Gelirinizden geriye kalan paranın gelirinize oranıdır.",
    zeroIncomeThisMonth: "Bu ay gelir kaydı yok; oran bu yüzden %0 görünüyor.",
    zeroIncomeForMonth: (monthLabel: string) =>
      `${monthLabel} ayında gelir kaydı yok; oran bu yüzden %0 görünüyor.`,
    recordCountsNote: (manualCount: number, recurringCount: number) =>
      `Bu hesapta ${manualCount} elle girilen ve ${recurringCount} düzenli kayıt yer alır.`,
    nonTryExcludedNote: "TL dışındaki kayıtlar bu hesaba girmez.",
  },
  fireGoal: {
    ariaLabel: "Hedef ve tahmini süre nasıl hesaplandı?",
    meaning:
      "Yatırımlarınızın yıllık harcamanızı karşılayacağı tutara ne kadar yaklaştığınızı gösterir.",
    scopeNoteExclusions: "Vadeli mevduat ve borçlar bu hesaba girmez.",
    scopeNoteAssumption:
      "Süre, bu ayki tasarrufunuz her ay aynı kalırsa geçerli bir tahmindir.",
    privacyMaskedRunway: "Gizlilik modunda maskelendi",
  },
  benchmark: {
    ariaLabel: "Karşılaştırma nasıl hesaplandı?",
    meaning:
      "Portföyünüz ile seçtiğiniz göstergenin aynı tarihten bugüne değişimini karşılaştırır.",
    cashflowNote: "Dönem içinde eklenen veya satılan varlıklar portföy değişimine girer.",
    usdBenchTryPortfolioNote:
      "Gösterge dolar, portföy TL ile ölçülür; kur farkı bu karşılaştırmaya girmez.",
    tryBenchUsdPortfolioNote:
      "Gösterge TL, portföy dolar ile ölçülür; kur farkı bu karşılaştırmaya girmez.",
  },
  termDeposit: {
    ariaLabel: "Mevduat nasıl hesaplandı?",
    meaning: "Faiz günlük işler, vade sonunda stopaj düşülür.",
    bankDiffNote: "Bankanızın ödeyeceği tutar küçük farklar gösterebilir.",
    userRateNote: "Faiz günlere eşit dağıtılır; oran, sizin girdiğiniz orandır.",
  },
} as const;
