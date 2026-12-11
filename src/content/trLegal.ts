/**
 * Aralik 2026 KVKK (6698), SPK (6362) ve Google Play Store uyumluluk metinleri.
 * src/content/tr.ts dosyasina dokunulmadan ayri yasal modul olarak yonetilir.
 */
export const trLegal = {
  versionDate: "Aralık 2026",
  versionLabel: "Son güncelleme: Aralık 2026",
  termsLinkLabel: "Kullanım Koşulları",
  shortDisclaimer: "Yatırım tavsiyesi değildir · Bilgilendirme amaçlıdır",
  voluntaryDonationDisclosure:
    "Tamamen gönüllüdür; hiçbir ek özellik, rozet veya ayrıcalık açmaz.",
  terms: {
    pageTitle: "Kullanım Koşulları ve SPK Yasal Uyarısı — Kendi Rotan",
    pageDescription:
      "Kendi Rotan kullanım koşulları, 6362 sayılı Sermaye Piyasası Kanunu (SPK) yasal uyarısı ve sorumluluk sınırları (Aralık 2026).",
    title: "Kullanım Koşulları ve SPK Yasal Uyarısı",
    subtitle:
      "Kendi Rotan, kişisel finansal kayıt ve bilgilendirme aracıdır; yatırım danışmanlığı veya aracılık hizmeti sunmaz.",
    spkHeading: "1. SPK Yasal Uyarısı (6362 Sayılı Kanun)",
    spkBody1:
      "Kendi Rotan; 6362 sayılı Sermaye Piyasası Kanunu (SPK) ve ilgili mevzuat kapsamında yatırım danışmanlığı, portföy yöneticiliği, aracılık, kredi veya saklama hizmeti vermez. Uygulamada yer alan hiçbir ekran, grafik, özet cümlesi veya hesaplama alım-satım tavsiyesi niteliğinde değildir.",
    spkBody2:
      "Yatırım danışmanlığı hizmeti; yalnızca yetkili aracı kurumlar, portföy yönetim şirketleri ve mevduat kabul etmeyen bankalar ile müşteri arasında imzalanacak yatırım danışmanlığı sözleşmesi çerçevesinde sunulabilir.",
    dataHeading: "2. Hesaplamalar ve Piyasa Verilerinin Kapsamı",
    dataBody1:
      "Uygulamadaki tüm hesaplamalar (FIRE hedefi, BES %20 devlet katkısı ve hak ediş simülasyonu, Halka Arz Tavan hesabı, Enflasyon / TÜFE ve Benchmark kıyaslaması, temettü ve nakit akışı özetleri) yalnızca bilgilendirme ve kişisel kayıt amaçlıdır.",
    dataBody2:
      "Piyasa fiyatları ve makroekonomik göstergeler (15 dakika gecikmeli BIST verileri, açık piyasa kaynakları, TCMB ve FRED verileri) üçüncü taraf açık veri kaynaklarından sağlanır. Verilerin anlık doğruluğu, eksiksizliği veya kesintisizliği konusunda herhangi bir garanti verilmez.",
    responsibilityHeading: "3. Kullanıcı Sorumluluğu",
    responsibilityBody:
      "Uygulama üzerinden yapılan her türlü veri girişi, yedekleme tercihi ve bu bilgilere dayanılarak alınan tüm finansal kararların hukuki ve mali sorumluluğu tamamen kullanıcıya aittir. Kendi Rotan, dolaylı veya doğrudan oluşabilecek finansal kayıplardan sorumlu tutulamaz.",
    serviceHeading: "4. Ücretsiz Kullanım ve Gönüllü Destek",
    serviceBody:
      "Kendi Rotan tamamen ücretsiz ve reklamsızdır; hiçbir özellik ücret duvarı veya abonelik arkasında değildir. Web sürümünde yer alabilecek gönüllü destek bağlantıları tamamen isteğe bağlıdır ve hiçbir ek özellik, rozet veya ayrıcalık açmaz.",
  },
  kvkk: {
    heading: "5. 6698 Sayılı KVKK Kapsamında Veri Sınıflandırması ve Şeffaflık",
    noIdentityData:
      "Kendi Rotan, 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında ad, soyad, T.C. kimlik numarası (TCKN), telefon numarası, e-posta adresi, ikametgah veya banka/aracı kurum şifresi gibi hiçbir kişisel kimlik veya finansal erişim verisi toplamaz.",
    storageBreakdown: [
      {
        id: "local-device",
        lead: "Yerel Cihaz Depolaması:",
        body: "Portföy, işlem, gelir-gider, BES ve FIRE kayıtlarınız varsayılan olarak yalnızca kendi cihazınızın tarayıcı/uygulama deposunda tutulur.",
      },
      {
        id: "google-drive",
        lead: "Kullanıcının Kendi Google Drive Alanı (drive.appdata):",
        body: "Google Drive yedeklemeyi tercih etmeniz halinde yedek dosyası yalnızca kendi Google hesabınızdaki gizli uygulama klasörüne (drive.appdata) yazılır; diğer Drive dosyalarınıza asla erişilmez. İsteğe bağlı parola ile cihaz içinde AES-256-GCM + Argon2id şifreleme uygulanabilir.",
      },
      {
        id: "e2ee-vault",
        lead: "Şifreli E2EE Bulut Kasası (Ciphertext):",
        body: "İsteğe bağlı bulut kasası kullanıldığında veritabanında yalnızca cihazınızda şifrelenmiş veri (ciphertext) ve şifresiz zarf üst verisi saklanır; geliştirici dahi içeriği okuyamaz.",
      },
      {
        id: "hosting-logs",
        lead: "Barındırma Altyapısı (Vercel) Teknik Kayıtları:",
        body: "Uygulamanın sunulduğu barındırma altyapısında (Vercel) hizmet güvenliği, hız sınırlama ve hata giderme amacıyla kısa süreli geçici teknik erişim kayıtları (HTTP durum kodu, zaman damgası) oluşabilir; bu kayıtlar finansal verilerle eşleştirilmez.",
      },
      {
        id: "anonymous-counters",
        lead: "İsteğe Bağlı Kimliksiz Sayaçlar:",
        body: "Varsayılan olarak kapalıdır. Yalnızca açık onayınızla platform türü ve genel özellik kullanımına dair tamamen kimliksiz günlük toplam sayaçlar kaydedilir.",
      },
    ],
  },
} as const;
