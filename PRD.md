# Kendi Rotan — Ürün Gereksinim Belgesi (PRD)

## 1. Vizyon ve $0/ay Maliyet Kuralları
**Kendi Rotan**, bireysel yatırımcıların portföy takibini, nakit akışını ve finansal özgürlük (FIRE) yolculuğunu **$0/ay** sabit altyapı maliyetiyle yönetmesini sağlayan bir Next.js PWA uygulamasıdır.

- **Barındırma ve Çalıştırma:** Next.js App Router (Vercel Hobby / Cloudflare Pages $0/ay ücretsiz katman uyumlu) + PWA + Android TWA (Bubblewrap). PC, Android ve iOS tarayıcılardan her yerden çevrimiçi erişilebilir; ayrı bir native Android kod tabanı açılmaz. Yeni sürüm `/api/version` ile `no-store` denetlenir; eski sürümde kalan sekme finansal veri ve yedek yazmaz, tek dokunuşla (açık form yoksa öne gelişte kendiliğinden) güncellenir.
- **Veritabanı:** Neon Serverless Postgres ücretsiz katman (cold-start ve bağlantı havuzu dostu serverless erişim).
- **Zamanlanmış Görevler:** Ücretli cron servisi yok; kur, enflasyon (TÜFE) ve piyasa kapanış verileri **GitHub Actions Cron** üzerinden merkezi olarak tek seferde çekilip Neon DB önbelleğine yazılır.
- **Harici API Bütçesi:** $0/ay. İstemciden dış REST API'lere doğrudan istek atılmaz; yalnızca ücretsiz/açık veri kaynakları sunucu veya cron tarafında önbelleklenerek kullanılır. (Canlı kripto fiyatları için istisna olarak tarayıcıdan genel WebSocket akışı ve Neon önbellek fallback'i kullanılır.)

## 2. %100 Ücretsiz, Reklamsız ve Aboneliksiz Model
- **Sıfır Paywall ve Sıfır Abonelik:** Tüm özellikler her kullanıcı için %100 ücretsizdir; paywall, kilitli özellik veya abonelik katmanı kesinlikle yoktur.
- **Reklam ve İzleyici Yasağı:** Reklam ağı, sponsorlu kart, üçüncü taraf takipçi/telemetri veya kullanıcı verisi satışı kesinlikle yasaktır.
- **Tek Destek Modeli:** Uygulama deneyimini bozmayan gönüllü bağış ("Projeyi Yaşat / Destekle").

- **Kullanıcı yararı [PROJE İÇ KANITI] · 16.12.2026** Her yeni özellik için kimin hangi işini kolaylaştırdığını ve bunun nasıl doğrulanacağını belirt. Varsayımı kullanıcı kanıtı sayma. Finansal kaygıyı veya dikkati gelir elde etmek için kullanma. Maliyet sürdürülemezse ücretsiz erişimi koruyarak kapsamı küçült.

## 3. Anonim Cihaz, Zero-Knowledge E2EE ve Kurtarma Kodu İlkesi
- E-posta, telefon numarası, şifre veya zorunlu OAuth girişi **yoktur**.
- İlk kullanımda cihazda kriptografik rastgele bir cihaz kimliği (`deviceId`) ve kullanıcıya bir kez gösterilen **Kurtarma Kodu** (`kendi-rotan/recovery/v1` şeması) üretilir.
- Sunucuda yalnızca kurtarma kodunun tek yönlü hash'i saklanır; kullanıcı yeni bir cihazda kurtarma kodunu girerek portföyünü geri yükleyebilir.
- **Kuantum Dayanıklı Uçtan Uca Şifreleme (E2EE) ve Google Drive Modları:** Neon veritabanında yalnızca istemci tarafında `AES-256-GCM` + `Argon2id` ile şifrelenmiş metin (`ciphertext`) ve şifresiz metadata tutulur. Kullanıcının kendi izin verdiği Google Drive `appDataFolder` yedeğinde ise kolay kurtarma için Google sağlayıcı korumalı **Standart Yedekleme** varsayılandır; istemci taraflı **Gelişmiş Gizlilik (E2EE)** isteğe bağlı sunulur ve mevcut şifreli yedekler düz metinle ezilemez.
- **Post-Kuantum Hazırlığı:** Kurtarma akışı `kendi-rotan/recovery/v1` şemasıyla uyumlu kalır ve mimari olarak post-kuantum `ML-KEM-768` (FIPS 203) hibrit anahtar sarmalama genişleme noktasına (envelope/versioned header) hazır tasarlanır.
- **Banka Şifresi ve Screen Scraping Yasağı:** Banka şifresi istemek veya kırılgan ekran kazıma (screen scraping) kesinlikle yasaktır. Veri girişi 2 dokunuşla manuel giriş, idempotent CSV/Excel/ekstre içe aktarımı ve düşük sürtünmeli aylık net varlık anlık fotoğraf (snapshot) moduna dayanır.
- **Okunamayan Yerel Kayıt Koruma Kilidi:** Boş olmayan ama doğrulanamayan yerel depolama kaydı açılışta, oturum ortasında başka bir sekmeden veya reddedilen bir yazma sırasında tespit edildiğinde uygulama fail-closed koruma kilidine girer; yalnızca Araçlar'daki açık "Örnek veriye sıfırla", "Tümünü temizle" veya geri okuma doğrulamasından geçen bir yedeği geri yükleme kararı kilidi kaldırabilir. Demo sorusundaki "örnek verileri silip başla" seçimi kilidi aşmaz (yalnızca bellekteki demoyu temizler), kilitli sekme başka bir sekme geçerli yedek yüklese dahi okunabilir kaydı benimseyene kadar Drive otomatik gönderimi yapmaz ve kalıcı sakin bir uyarı gösterilir. Kilitliyken elle Drive yedeği ve dosyaya dışa aktarma da kapatılır (yalnızca geri yükleme açık kalır); başka bir sekmeden geçerli kayıt benimsenince bekleyen demo sorusu ve Geri al kaydı sıfırlanır. Başka sekmede veri güncellenince açık önizleme ve formlar yazmadan kapanır; kota hatasında geri yükleme başarılı sayılmaz.

## 4. Çekirdek Ürün Özellikleri (Faz 0 – Faz 4 Korunan Kurallar)
1. **Tarihsel USD/TRY Maliyet Takibi:** Her alım işlemi kendi işlem tarihindeki USD/TRY kuruyla kaydedilir; nominal TL kârı ile USD bazlı reel kâr/zarar ve kur etkisi ayrı ayrı raporlanır.
2. **FIRE (%4 Kuralı):** Yıllık harcama hedefinin 25 katı (`yıllık_gider / 0.04`) FIRE hedefi olarak hesaplanır; mevcut net varlık, aylık tasarruf ve beklenen reel getiriye göre ilerleme yüzdesi ve tahmini ulaşım süresi gösterilir.
3. **Gelir-Gider ve Tasarruf Oranı:** Aylık gelir, sabit/değişken giderler ve `(Gelir - Gider) / Gelir` tasarruf oranı (%) takip edilir.
   - **Aylık tekrarın ilk kaydı** [PROJE İÇ KANITI] 14.12.2026 kullanıcı kararı. Yeni aylık gelir veya gider ilk ay Bütçe, Özet ve grafikte bir kez sayılır. Eş tutarlı bağımsız işlemler korunur. İlk kaydı düzenlemek sonraki tekrarların tutarını veya gününü değiştirmez. Silmek yalnız ilk işlemi kaldırır. Geri Al aynı işlemi bir kez geri getirir. 18.12.2026 (KR-FIN-AY-01): Tekrarlayan sabit kalemler (kira, kredi, üyelik, telefon, maaş) her ay bir kez sayılır. İlk kayıt bağı olmayan (15.12.2026 öncesi biçim) tekrarlarda başlangıç ayındaki ilk kayıt; tutar, tür, kategori, para birimi, not ve tekrar işareti birebir aynıysa aynı işlem sayılır. Aynı imzalı kayıtlarda tekrar sayısı ilk kayıt sayısına eşitse hepsi eşleşir, değilse hiçbiri. Bağlı ilk kayıtlar bu eşleşmeye girmez ve başka hiçbir ayda tahmini eşleştirme yapılmaz. Aynı kategorideki ayrı kalemler (ör. iki ayrı maaş, iki telefon, birden fazla üyelik) eş tutarlı ve aynı notlu olsa da ayrı sayılır; uygulama nakit akışı için mükerrer uyarısı vermez. İlk kaydı sonradan düzenlenmiş bağsız seride o ilk ay iki kez görünebilir.
   - Yalnız şablona bağlı ilk işlem başlangıç ayı içinde taşınabilir. Bağımsız işlemlerin ayı değiştirilebilir. Örnek kabul ölçütü, Aralık ayında 123,45 TL tutarını 234,56 TL yaptıktan sonra Ocakta 123,45 TL görülmesidir. Tarih hatası için DESIGN.md §3, veri bağı için MIMARI_ANAYASA.md §2 geçerlidir.
4. **Gizlilik Modu (`****`):** Tek dokunuşla tüm parasal tutarları `****` olarak maskeler (toplu taşıma, ekran paylaşımı ve yan göz koruması); oran ve yüzdeler isteğe bağlı görünür kalabilir.
5. **Temettü Takibi:** Hisse/ETF temettü ödemeleri, yıllık temettü verimi, aylık ortalama pasif gelir projeksiyonu ve FIRE hedefine katkısı izlenir.
6. **BES %30 Devlet Katkısı:** Bireysel Emeklilik katkı payları üzerinden %30 devlet katkısı, yıllık brüt asgari ücret tavanı ve hak ediş oranları hesaplanır.
7. **TÜFE Reel Getiri:** Nominal portföy getirisi, dönemsel TÜFE verileriyle arındırılarak gerçek satın alma gücü değişimi (reel getiri) gösterilir.
8. **CSV / Excel Toplu Aktarım:** Banka ve aracı kurum işlem ekstrelerinin CSV/XLSX formatında idempotent içe aktarılması (önizleme + doğrulama) ve şifreli tek tıkla dışa aktarılması desteklenir.
9. **Halka Arz Tavan Hesaplayıcı:** Dağıtım adedi, halka arz fiyatı ve T+1..T+N tavan serisi senaryoları için net kâr, tavan bozma başabaş noktası ve portföy etkisi hesaplanır.

## 5. V2 Küresel $0 Veri Mimarisi, Grafikler ve Calm Fintech Standartları
- **Merkezi Cron Önbellek + Poka-Yoke:** Piyasa fiyatları (BIST 15 dk gecikmeli, Eurobond, ABD hisseleri, Döviz, Emtia, TEFAS fonları, CoinGecko referans) GitHub Actions Cron ile merkezi olarak çekilip Neon önbelleğine yazılır. Sıfır, `NaN`, boş veya zaman aşımı dönen yanıtlar geçerli fiyatların üzerine yazılmaz (`stale_since` Poka-Yoke koruması zorunlu).
- **Canlı Kripto Akışı:** Canlı kripto fiyatları için tarayıcıdan doğrudan genel WebSocket akışı (örn. Binance public stream) kullanılır; bağlantı koptuğunda otomatik olarak Neon önbellek fiyatına geri dönülür (graceful fallback).
- **TradingView `lightweight-charts`:** Portföy değer eğrisi ve enstrüman fiyat grafikleri için açık kaynak TradingView `lightweight-charts` (`1G/1H/1A/1Y/TÜMÜ`, mum/çizgi/alan, crosshair ve Gizlilik Modu `****` uyumlu) standarttır.
- **Calm Fintech ve Finansal Röntgen:** Arayüz finansal kaygıyı azaltan tek bakışta "Finansal Röntgen" sunar: Net Varlık, Enflasyon/USD Reel Getiri, Kendi Katkın vs. Piyasa Büyümesi ayrımı ve FIRE pisti (runway).
- **Açık ve Doğrulanabilir Matematik:** `decimal.js` + Postgres `NUMERIC` hassasiyeti, FIFO/WAC maliyet, TWR/MWR getiri ve stopaj/vergi etkisi şeffaftır; kullanıcıyı kilitlemeyen tek tıkla şifreli dışa aktarım/geri yükleme zorunludur.
- **Erişilebilirlik ve E2E Kalite Kapıları:** Mobil (`390x844`) ve masaüstü (`1440x900`) Playwright E2E doğrulaması, minimum `48x48px` dokunma hedefi, `tabular-nums` hizalama ve WCAG kontrast standartları V2 UI fazlarında zorunludur.

## 6. Faz kapsamı (Faz 0 – V2)
Bu liste ürün kapsamını tanımlar. Uygulama sırası ve kabul durumu yerel yol haritasında tutulur.
- **Faz 0 — Anayasa ve Kalite Kapısı:** Git dal disiplini, `PRD.md`, `MIMARI_ANAYASA.md`, `AGENTS.md`, hook korumaları, kod haritası üreticisi, temiz Next.js iskeleti ve mimari kural testleri.
- **Faz 1 — Saf Finans Çekirdeği (`src/core/finance/`):** `decimal.js` tabanlı tarihsel USD/TRY maliyet, FIRE %4, tasarruf oranı, temettü, BES %30, TÜFE reel getiri ve halka arz tavan hesaplama modülleri + kapsamlı birim testler.
- **Faz 2 — Veritabanı ve Anonim Oturum:** Neon Postgres şeması (`NUMERIC` kolonlar, `stale_since`), cihaz/kurtarma kodu akışı (`kendi-rotan/recovery/v1`) ve `/api/*` doğrulamalı uç noktalar.
- **Faz 3 — Temel Arayüz ve Gizlilik Modu:** Portföy özeti, işlem girişi, gelir-gider/tasarruf oranı, FIRE göstergesi ve küresel `****` Gizlilik Modu.
- **Faz 4 — İleri Modüller:** Temettü takvimi, BES %30 simülatörü, TÜFE reel getiri grafiği, Halka Arz tavan hesaplayıcı ve CSV/Excel toplu aktarım sihirbazı.
- **Faz 5 — V2 Vizyon, Güvenlik, Veri Mimarisi ve Calm Fintech Anayasa Kilidi:** V2 E2EE (`AES-256-GCM`, `Argon2id`, `ML-KEM-768`), PWA+TWA, $0/ay sıfır reklam/paywall, TradingView `lightweight-charts` ve Calm Fintech kurallarının `PRD.md`, `MIMARI_ANAYASA.md` ve otomatik bekçi testleriyle kilitlenmesi.
