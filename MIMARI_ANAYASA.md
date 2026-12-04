# Kendi Rotan — Mimari Anayasa

Bu belge projedeki tüm geliştirme kararlarını bağlayan teknik anayasadır. İhlaller `tests/mimari-kurallar.test.ts`, `tests/v2-anayasa-kilidi.test.ts` ve `scripts/kalite_kapisi.ps1` tarafından reddedilir.

## 1. Saf Finans Çekirdeği İzolasyonu (`src/core/finance/`)
- `src/core/finance/` altındaki tüm dosyalar **saf TypeScript** olmak zorundadır.
- Bu klasörde aşağıdaki bağımlılıklar ve çağrılar **kesinlikle yasaktır**:
  - `react`, `react-dom`, `next` (veya `next/*`)
  - Veritabanı istemcileri (`@neondatabase/*`, `pg`, `drizzle-orm`, `prisma`, `src/core/db`)
  - Ağ ve tarayıcı API'leri (`fetch`, `axios`, `XMLHttpRequest`, `window`, `document`, `localStorage`)
  - Zaman/rastgelelik yan etkileri (`Math.random()`, doğrudan `Date.now()` ile finansal hesaplama — tarih parametre olarak geçilmelidir)

## 2. Parasal Hassasiyet (`decimal.js` ve `NUMERIC`)
- JavaScript `number` (IEEE-754 kayan nokta) ile para, lot, kur, oran veya yüzde hesabı **yapılamaz**.
- Uygulama katmanındaki tüm finansal hesaplar **`decimal.js`** (`Decimal`) ile yapılır; yuvarlama modu ve ondalık basamak sayısı açıkça belirtilir.
- Matematik açık ve doğrulanabilirdir: FIFO/WAC maliyet, TWR/MWR getiri ve stopaj/vergi etkisi deterministik `Decimal` fonksiyonlarıyla hesaplanır.
- Veritabanı şemasında tüm parasal tutarlar, adetler ve kurlar **`NUMERIC` / `DECIMAL`** olarak tanımlanır (`FLOAT`, `REAL`, `DOUBLE PRECISION` yasaktır).

## 3. Online Erişim, Tek Kod Tabanı ve $0 Veri Mimarisi
- **Tek Kod Tabanı (Next.js PWA + Android TWA):** Uygulama Vercel/Cloudflare Pages ($0/ay ücretsiz katman) + Neon Serverless Postgres üzerinde çevrimiçi çalışır; PC, Android ve iOS tarayıcılardan erişilebilir. Ayrı bir native Android kod tabanı açılmaz; mobil öncelikli PWA + Android TWA (Bubblewrap) paketleme standarttır.
- **İstemciden Dış REST API'ye Doğrudan İstek Yasağı:** Tarayıcı/istemci bileşenleri (`"use client"` veya `src/app/**/components`) harici finans/kur/borsa REST API'lerine doğrudan `fetch` atamaz. Piyasa fiyatları (BIST 15 dk gecikmeli, Eurobond, ABD hisseleri, Döviz, Emtia, TEFAS fonları, CoinGecko referans) GitHub Actions Cron -> Neon DB önbellek -> dahili `/api/*` hattından gelir.
- **`stale_since` Poka-Yoke Koruması:** Sıfır, `NaN`, boş veya zaman aşımı dönen piyasa yanıtları geçerli fiyatların üzerine yazılmaz; `stale_since` zaman damgası ile bayatlık işaretlenir.
- **Canlı Kripto WebSocket + Graceful Fallback:** Canlı kripto fiyatları için tarayıcıdan doğrudan genel WebSocket akışı (örn. Binance public stream) kullanılabilir; bağlantı koptuğunda otomatik olarak Neon önbellek fiyatına geri dönülür (graceful fallback).
- **Gizli Anahtar Hijyeni:** `.env*`, API anahtarları ve Neon bağlantı dizeleri asla repoya veya istemci paketine (`NEXT_PUBLIC_*`) konmaz.
- **Veri Doğrulama:** Tüm API girdileri ve idempotent CSV/Excel/ekstre içe aktarımları sunucu sınırında şema doğrulamasından geçirilir; SQL sorguları yalnızca parametreli çalıştırılır.

## 4. Kuantum Dayanıklı Zero-Knowledge E2EE ve Veri Mahremiyeti
- **İstemci Tarafı Şifreleme:** Kullanıcının portföy, işlem, gelir-gider ve FIRE verileri cihazdan çıkmadan istemci tarafında `AES-256-GCM` + `Argon2id` anahtar türetme ile şifrelenir; Neon veritabanında yalnızca şifreli metin (ciphertext) ve şifresiz metadata tutulur.
- **Kurtarma ve Post-Kuantum Genişleme:** Kurtarma akışı `kendi-rotan/recovery/v1` şemasıyla uyumlu kalır ve mimari olarak post-kuantum `ML-KEM-768` (FIPS 203) hibrit anahtar sarmalama genişleme noktasına (envelope/versioned header) hazır tasarlanır.
- **Banka Şifresi ve Screen Scraping Yasağı:** Banka şifresi istemek veya kırılgan ekran kazıma (screen scraping) kesinlikle yasaktır. Veri girişi 2 dokunuşla manuel giriş, idempotent CSV/Excel/ekstre içe aktarımı ve düşük sürtünmeli aylık net varlık anlık fotoğraf (snapshot) moduna dayanır.
- **Taşınabilirlik (Lock-in Yasağı):** Kullanıcıyı kilitlemeyen tek tıkla şifreli dışa aktarım ve geri yükleme zorunludur.

## 5. Dosya Boyutu ve Modülerlik Sınırı (`<= 400` Satır)
- Hiçbir kaynak, test veya betik dosyası **400 satırı aşamaz** (otomatik üretilen `KOD_HARITASI.md` hariç).
- 400 satıra yaklaşan modüller tek sorumluluk ilkesiyle alt modüllere bölünür.

## 6. Kullanıcı Deneyimi, Calm Fintech ve Etik Kısıtlar
- **%100 Ücretsiz, Reklamsız ve Aboneliksiz Model:** Paywall, abonelik katmanı, reklam ağı, sponsorlu kart, affiliate SDK, üçüncü taraf takipçi/telemetri (Google Analytics, Mixpanel, Sentry oturum kaydı vb.) veya kullanıcı verisi satışı kesinlikle yasaktır. Tek gelir/destek modeli, uygulama deneyimini bozmayan gönüllü bağıştır ("Projeyi Yaşat / Destekle").
- **TradingView `lightweight-charts`:** Portföy değer eğrisi ve enstrüman fiyat grafikleri için açık kaynak TradingView `lightweight-charts` (`1G/1H/1A/1Y/TÜMÜ`, mum/çizgi/alan, crosshair ve Gizlilik Modu `****` uyumlu) standarttır.
- **Calm Fintech & Finansal Röntgen:** Arayüz finansal kaygıyı azaltan tek bakışta "Finansal Röntgen" sunar: Net Varlık, Enflasyon/USD Reel Getiri, Kendi Katkın vs. Piyasa Büyümesi ayrımı ve FIRE pisti (runway).
- **Native Dialog Yasağı:** `window.alert`, `window.confirm`, `window.prompt` (veya çıplak `alert(...)`, `confirm(...)`, `prompt(...)`) kullanımı yasaktır; geri bildirimler uygulama içi erişilebilir bileşenlerle verilir.
- **Gizlilik Varsayılanı:** Gizlilik Modu (`****`) etkinleştirildiğinde tüm parasal alanlar DOM'da maskeli render edilir.
- **E2E ve Erişilebilirlik Kapıları:** V2 UI fazlarında mobil (`390x844`) ve masaüstü (`1440x900`) Playwright E2E testleri, minimum `48x48px` dokunma hedefi, `tabular-nums` sayısal hizalama ve WCAG kontrast kuralları zorunludur.
