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
- **Aylık kayıt bütünlüğü** [PROJE İÇ KANITI] 14.12.2026 A3 kararı. Yeni bir aylık işlem ve şablonu birlikte doğrulanıp tek durum geçişinde kaydedilir. Şablondaki `firstOccurrenceCashflowId` ilk manuel kaydı tanımlar. Bağlı şablon `startMonth` ayında ikinci kayıt üretmez. İlk kaydın silinmesi bağı kaldırmaz. Eski bağsız veriye tutar, tarih veya açıklama benzerliğinden bağ atanmaz.
- Bağlı ilk kaydın ayı şablonun başlangıç ayıyla tutarlı kalır. Düzenleme, yerel yükleme ve yedekten dönüş aynı kuralı uygular. Çelişkili güncelleme mevcut veriyi değiştirmeden reddedilir. Ürün davranışı PRD.md §4 kapsamındadır.
- JavaScript `number` (IEEE-754 kayan nokta) ile para, lot, kur, oran veya yüzde hesabı **yapılamaz**.
- Uygulama katmanındaki tüm finansal hesaplar **`decimal.js`** (`Decimal`, varsayılan **`ROUND_HALF_UP`**) ile yapılır; yuvarlama modu ve ondalık basamak sayısı açıkça belirtilir.
- Matematik açık ve doğrulanabilirdir: FIFO/WAC maliyet, TWR/MWR getiri ve stopaj/vergi etkisi deterministik `Decimal` fonksiyonlarıyla hesaplanır.
- **Tarihsel USD/TRY Maliyet Mührü:** Alım/işlem anındaki tarihsel USD/TRY kuru işlemle birlikte mühürlenir; sonraki kur güncellemeleri geçmiş USD maliyetini geriye dönük değiştirmez.
- Veritabanı şemasında tüm parasal tutarlar, adetler ve kurlar **`NUMERIC` / `DECIMAL`** olarak tanımlanır (`FLOAT`, `REAL`, `DOUBLE PRECISION` yasaktır).

## 3. Online Erişim, Tek Kod Tabanı ve $0 Veri Mimarisi
- **Tek Kod Tabanı (Next.js PWA + Android TWA):** Uygulama Vercel/Cloudflare Pages ($0/ay ücretsiz katman) + Neon Serverless Postgres üzerinde çevrimiçi çalışır; PC, Android ve iOS tarayıcılardan erişilebilir. Ayrı bir native Android kod tabanı açılmaz; mobil öncelikli PWA + Android TWA (Bubblewrap) paketleme standarttır.
- **İstemciden Dış REST API'ye Doğrudan İstek Yasağı:** Tarayıcı/istemci bileşenleri (`"use client"` veya `src/app/**/components`) harici finans/kur/borsa REST API'lerine doğrudan `fetch` atamaz. Piyasa fiyatları (BIST 15 dk gecikmeli, Eurobond, ABD hisseleri, Döviz, Emtia, TEFAS fonları, CoinGecko referans) GitHub Actions Cron -> Neon DB önbellek -> dahili `/api/*` hattından gelir.
- **`stale_since` Poka-Yoke Koruması:** `0`, `NaN`, boş, hata veya zaman aşımı (timeout) dönen piyasa yanıtları geçerli fiyatların üzerine yazılmaz; `stale_since` zaman damgası ile bayatlık işaretlenir.
- **Canlı Kripto WebSocket + Graceful Fallback:** Canlı kripto fiyatları için tarayıcıdan doğrudan genel WebSocket akışı (örn. Binance public stream) kullanılabilir; bağlantı koptuğunda otomatik olarak Neon önbellek fiyatına geri dönülür (graceful fallback).
- **Gizli Anahtar Hijyeni:** `.env*`, API anahtarları ve Neon bağlantı dizeleri asla repoya veya istemci paketine (`NEXT_PUBLIC_*`) konmaz.
- **Veri Doğrulama:** Tüm API girdileri ve idempotent CSV/Excel/ekstre içe aktarımları sunucu sınırında şema doğrulamasından geçirilir; SQL sorguları yalnızca parametreli çalıştırılır.

## 4. Kuantum Dayanıklı Zero-Knowledge E2EE ve Veri Mahremiyeti
- **İstemci Tarafı Şifreleme ve Parola Politikası:** Kullanıcının portföy, işlem, gelir-gider ve FIRE verileri Neon veritabanına veya Gelişmiş Gizlilik (E2EE) yedeğine çıkmadan önce istemci tarafında `AES-256-GCM` + `Argon2id` anahtar türetme ile şifrelenir (minimum **10–12+ karakter** güçlü parola önerisi/doğrulaması). Neon veritabanında yalnızca şifreli metin (`ciphertext`) ve şifresiz metadata tutulur; Neon'a düz metin kişisel finans verisi asla yazılmaz.
- **Google Drive `appDataFolder` İki Modlu İstisnası (`[PROJE İÇ KANITI]` 13 Aralık 2026):** Yalnızca kullanıcının kendi izin verdiği Google Drive gizli uygulama klasörü (`drive.appdata`) yedeğinde, kolay kurtarma için Google sağlayıcı korumalı **Standart Yedekleme** (`kendi-rotan/backup/v2`, ek kasa parolası gerekmez) varsayılandır; istemci taraflı **Gelişmiş Gizlilik** (E2EE) isteğe bağlıdır. Bu istisna Neon, diğer uzak hedefler, sıfır-PII ve izin sınırları için genişletilemez.
- **Bütünlük ve Kurtarma / Post-Kuantum Genişleme:** Yedek ve kasa paketleri **`SHA-256`** paket bütünlüğü doğrulamasından geçer. Kurtarma akışı `kendi-rotan/recovery/v1` şemasıyla uyumlu kalır ve mimari olarak post-kuantum `ML-KEM-768` (FIPS 203) hibrit anahtar sarmalama genişleme noktasına (envelope/versioned header) hazır tasarlanır.
- **Senkron Ezme Koruması:** Şifreli uzak yedeğin (bulut/Neon/Drive) üzerine düz metin (Standart), doğrulanmamış veya boş içerik yazmayı engelleyen fail-closed senkron koruması zorunludur; şifreli yedeğin koruması otomatik düşürülemez.
- **Banka Şifresi ve Screen Scraping Yasağı:** Banka şifresi istemek veya kırılgan ekran kazıma (screen scraping) kesinlikle yasaktır. Veri girişi 2 dokunuşla manuel giriş, idempotent CSV/Excel/ekstre içe aktarımı ve düşük sürtünmeli aylık net varlık anlık fotoğraf (snapshot) moduna dayanır.
- **Taşınabilirlik (Lock-in Yasağı):** Kullanıcıyı kilitlemeyen tek tıkla şifreli dışa aktarım ve geri yükleme zorunludur.

## 5. Dosya Boyutu ve Modülerlik Sınırı (`<= 400` Satır)
- Hiçbir kaynak, test, `e2e`, `cron` veya betik dosyası **400 satırı aşamaz** (otomatik üretilen `KOD_HARITASI.md` hariç). Gerekçeli ve kapanış işli istisna listesi (`scripts/karmasiklik/dosya-boyu-istisnalari.json`) en çok **500 satır** içindir ve boş başlar.
- `src/` içinde yeni fonksiyon döngüsel karmaşıklığı en çok **20** olabilir; 20'yi aşan değerler dosya başına büyükten küçüğe liste olarak tutulur ve düşüşte kayıt güncellenir (`npm run karmasiklik:guncelle`); satır düzeni (tek ifade, ≤160 karakter), `jscpd` kopya sayısı/satırı ve `madge` karşılıklı klasör çiftleri (`import type` hariç) `scripts/karmasiklik/` kayıtlı sınırlarını aşamaz.
- 400 satıra yaklaşan modüller tek sorumluluk ilkesiyle alt modüllere bölünür.

- **Sadelik [PROJE İÇ KANITI] · 16.12.2026** Yeni bağımlılık, soyutlama veya kalıcı durum eklemeden önce mevcut çözümü ve daha basit seçeneği değerlendir. Gerekçesiz karmaşıklığı kabul etme. Dosyaları sorumluluk ve bağımlılık sınırlarında böl. Aynı finansal kuralın tek yetkili uygulamasını koru. Ekrandaki tutarı kaynak kayda kadar izle. Eski, bilinmeyen ve sıfır değerleri ayır. Gerektiğinde sınırlamayı kullanıcıya bildir.

## 6. Kullanıcı Deneyimi, Calm Fintech ve Etik Kısıtlar
- **%100 Ücretsiz, Reklamsız ve Aboneliksiz Model:** Paywall, abonelik katmanı, reklam ağı, sponsorlu kart, affiliate SDK, üçüncü taraf takipçi/telemetri (Google Analytics, Mixpanel, Sentry oturum kaydı vb.) veya kullanıcı verisi satışı kesinlikle yasaktır. Tek gelir/destek modeli, uygulama deneyimini bozmayan gönüllü bağıştır ("Projeyi Yaşat / Destekle").
- **TradingView `lightweight-charts`:** Portföy değer eğrisi ve enstrüman fiyat grafikleri için açık kaynak TradingView `lightweight-charts` (`1G/1H/1A/1Y/TÜMÜ`, mum/çizgi/alan, crosshair ve Gizlilik Modu `****` uyumlu) standarttır.
- **Calm Fintech & Finansal Röntgen:** Arayüz finansal kaygıyı azaltan tek bakışta "Finansal Röntgen" sunar: Net Varlık, Enflasyon/USD Reel Getiri, Kendi Katkın vs. Piyasa Büyümesi ayrımı ve FIRE pisti (runway).
- **Native Dialog Yasağı:** `window.alert`, `window.confirm`, `window.prompt` (veya çıplak `alert(...)`, `confirm(...)`, `prompt(...)`) kullanımı yasaktır; geri bildirimler uygulama içi erişilebilir bileşenlerle verilir.
- **Gizlilik Varsayılanı (`MaskedAmount`):** Gizlilik Modu (`****`) etkinleştirildiğinde tüm parasal alanlar `MaskedAmount` bileşeniyle DOM'da maskeli render edilir.
- **E2E ve Erişilebilirlik Kapıları:** V2 UI fazlarında mobil (`390x844`) ve masaüstü (`1440x900`) Playwright E2E testleri, minimum `48x48px` dokunma hedefi, `tabular-nums` sayısal hizalama ve WCAG kontrast kuralları zorunludur.

## 7. Fail-Closed Güvenlik, API Hijyeni ve PWA Önbellek Referansları
- **Sıfır-PII ve Tanı Günlüğü:** Hiçbir günlükte (log), metrikte veya hata yanıtında kişisel veri (PII), şifre, token veya ham finansal tutar yer almaz. Tanı günlükleri yalnızca izin listeli (allowlist) alanları kaydeder; istemciye ham stack trace, SQL hatası veya dosya yolu kesinlikle döndürülmez (`CWE-209`).
- **Varsayılan Fail-Closed ve Erişim Kontrolü:** Tüm kimlik doğrulama, yetkilendirme ve bütünlük kontrolleri varsayılan olarak **fail-closed** (`OWASP Top 10:2025 A01 / A10`) ve **`default-deny`** çalışır. Her kaynak erişiminde sahiplik doğrulaması uygulanır (`IDOR/BOLA` koruması).
- **CSRF, Zamanlama ve Girdi Sınırları:** Durum değiştiren dahili uçlarda same-origin CSRF doğrulaması zorunludur (`Sec-Fetch-Site` ve `Origin`/`Referer` eksikliği veya uyuşmazlığında **`HTTP 403`**). Sır/imza/token karşılaştırmalarında önce uzunluk kontrolü yapılarak **`timingSafeEqual`** kullanılır. İstek gövdelerinde **UTF-8 bayt boyutu sınırı** uygulanır (aşımında **`HTTP 413`**). Sınırlı rate-limit ve dış/iç çağrılarda **`AbortSignal.timeout`** zorunludur.
- **OAuth 2.1 + PKCE ve Oturum Hijyeni:** Harici yetkilendirme (örn. Google Drive yedekleme) **OAuth 2.1 + PKCE** ile yürütülür. Erişim token'ı **`localStorage`/`sessionStorage`** içinde tutulmaz; yenileme (refresh) token'ı **`HttpOnly; Secure; SameSite=Lax`** şifreli çerezde saklanır. Sızan veya şüpheli anahtarlar derhal iptal edilir ve döndürülür (revocation/rotation).
- **Tedarik Zinciri ve Kod Hijyeni:** `npm audit --omit=dev --audit-level=high`, `pip-audit`, gizli anahtar taraması (`scripts/gizli_anahtar_tara.py`) ve tehlikeli/görünmez Unicode karakter taraması CI ve kalite kapısının ayrılmaz parçasıdır.
- **PWA Servis Çalışanı ve Manifest Önbelleği:** `sw.js` ve `manifest.webmanifest` yanıtları **`no-cache, no-store, must-revalidate`** başlığıyla sunulur; Service Worker önbellek sürümü commit/içerik **SHA** değerinden türetilir. Sunucu sürümünden farklı derlemeyle çalışan sekme finansal veri ve yedek yazmaz; sürüm `/api/version` ile `no-store` denetlenir.

## 8. 4 Kademeli Referans Teyit Mekanizması
Her mimari karar, güvenlik önerisi, UX değişikliği ve ürün değerlendirmesi aşağıdaki kanıt hiyerarşisiyle etiketlenir:
1. **`[BİRİNCİL STANDART]`:** Resmi standartlar ve şartnameler — OWASP Top 10:2025 (`A01`, `A03`, `A10`), CWE (örn. `CWE-209`), WCAG, Nielsen Norman Group (örn. *Progressive Disclosure*), Apple HIG, Material Design, Google Play politikaları, KVKK — **kaynak adı ve bağlantı/referans ile** yazılır.
2. **`[DOĞRULANMIŞ VERİ]`:** Canlı web aramasıyla doğrulanmış araştırma ve veri setleri — **kaynak adı, tarih, örneklem büyüklüğü ve örneklem kısıtları (caveats) ile** yazılır.
3. **`[PROJE İÇ KANITI]`:** Ekran görüntüleri, `PRD.md`, `MIMARI_ANAYASA.md`, `KOD_HARITASI.md`, gerçek ekstreler, `kalite_kapisi.ps1`, Vitest ve Playwright çıktıları.
4. **`[HİPOTEZ — KAYNAKSIZ]`:** İlk üç kademeye dayanmayan mühendislik görüşü veya tahmin; açıkça bu etiketle yazılır, tek başına özellik ekleme/çıkarma kararı verdirmez, yalnızca tartışmaya açar.

**Sert Yasaklar (Referans Disiplini):**
- Kaynaksız yüzde, oran veya istatistik yazmak yasaktır.
- Kaynaksız *"önde gelen uygulamalar X yapar"* türü genellemeler yasaktır.
- Önerilen fikirlere kanıt göstermeden refleksif olarak *"kesinlikle olmalı"* demek yasaktır.

### 8.1. Karar öncesi araştırma ve kayıt [PROJE İÇ KANITI]
13 Aralık 2026 tarihli proje kararı kullanıcıdan ve asistandan gelen tüm fikirler için geçerlidir. Önceki yol haritası kararlarını da uygulama öncesinde yeniden doğrula.

1. **Güncellik.** Aralık 2026 itibarıyla geçerli kaynaklardan başla. Her karar tarihinde resmî yayınları, değişiklik kayıtlarını ve projede kullanılan sürümü yeniden karşılaştır. Daha eski bir belgeyi kullanırken hâlâ geçerli olduğunu doğrula. Yayın tarihi görünmüyorsa bunu belirt. Erişilemeyen veya gelecekteki bir yayını doğrulanmış sayma.
2. **Kullanıcı kanıtı.** Sorunu yaşayan kullanıcı grubunu, sorunun gözlendiği akışı ve kullanıcıların önerdiği yöntemi ayrı kaydet. Geri bildirimin tarihini, kaynağını, örneklem büyüklüğünü, sınırlılıklarını ve karşı görüşleri belirt. Tekil bir isteği tüm kullanıcılara genelleme. Alternatifleri aynı ölçütlerle karşılaştır.
3. **Eksikler.** Önce erişilebilir proje belgelerini ve birincil kaynakları araştır. Özel bir kayda ihtiyaç varsa hangi kararı etkileyeceğini açıklayıp kullanıcıdan anonim bir özet iste. Kaynaklar çelişirse uyuşmazlığı ve kararı değiştirecek kanıtı belirt. Eksik kısmı tahminle doldurma.
4. **Kayıt.** Her iddiayı §8 etiketiyle dayanağına bağla. Görev metninde ve karar kaydında aşağıdaki kısa şablonu kullan. Devirde kayda referans ver. Ham kullanıcı verisi, kişisel bilgi veya sır ekleme.

| Alan | Kaydedilecek bilgi |
|---|---|
| İddia ve dayanak | Kanıt etiketi, belge veya bağlantı, bölüm, sürüm, yayın/güncelleme tarihi ve kontrol tarihi |
| Kullanıcı ihtiyacı ve yöntem | Ayrı kanıtlar, örneklem, kısıtlar, alternatifler ve belirsizlikler |
| Teknik değerlendirme | Etkilenen bileşenler, ilgili duyurular, mahremiyet etkisi, kabul ölçütleri ve test sonuçları |
| Karar ve onay | Özellikler için beş kapının gerekçeleri, karar, aşama, tarih, inceleyen rol, onay kaydı bağlantısı ve açık konular |

### 8.2. Yapay zekâ destekli geliştirme ve insan incelemesi [PROJE İÇ KANITI]
- Her değişiklikte kapsamla ilgili resmî teknik belgeleri ve üretici duyurularını kontrol et. Yapay zekânın önerdiği paket adı, API, varsayılan davranış veya sürüm uyumunu resmî kaynaktan ve projenin kilit dosyasından doğrula. İlgili duyurunun kimliğini, etkilenen sürümleri ve projeye uygulanabilirliğini kaydet.
- Veri akışı, izinler, E2EE, sıfır-PII ve hata davranışı üzerindeki etkileri belirt. İlgili olumsuz durumları ve gerileme testlerini kabul ölçütlerine ekle. Çalıştırılmayan kontrolü veya erişilemeyen duyuru kaynağını başarılı gösterme.
- **Geliştirme ve tasarım.** 13 Aralık 2026 tarihli proje sahibi kararıyla geliştirme ve test için bağımsız insan mühendis onayı aranmaz. Kapsamı, sürümü, riskleri, kanıtları ve proje sahibinin tarihli kararını kaydet. Kapsam değişirse kararı yenile. Geliştirme ve testte sentetik veri kullan.
- **Birleştirme.** Bağımsız inceleyici son değişikliği teknik açıdan inceler. Gerektiğinde farklı bir yapay zekâ ikinci inceleme yapar. Son commit, inceleme bulguları, yerel kalite kapısı, CI, proje sahibinin manuel kontrolü ve son kararı ayrı kaydedilir. Değişiklik sonrası ilgili kontrolleri yenile. Commit, push ve merge proje sahibine aittir.
- **Kritik değişiklikler.** Finansal hesaplar, erişim ve yetkiler, şifreleme, yedekleme, senkronizasyon veya veri bütünlüğü etkileniyorsa ilgili sınır değerleri, hata ve veri kaybı senaryolarını ve gerilemeleri test et. Finansal sonuçları bağımsız hesaplanmış örneklerle doğrula.
- **Kritik canlı yayın.** Gerçek kullanıcı finans verileriyle ilk kullanımdan ve yukarıdaki kritik alanları etkileyen her canlı yayından önce uygulayıcıdan bağımsız bir insan uzmanın ilgili sürüme verdiği açık onayı doğrula. Tarih, kapsam, rol, commit ve inceleme kaydını belirt. İncelenen kapsam değişirse onayı yenile. AI, CI veya proje sahibi onayı uzman incelemesinin yerini tutmaz.
- **Tek kullanıcı istisnası.** Uygulama herkese açık olsa da tanıtılmadığı ve bilinen tek aktif kullanıcı proje sahibi olduğu sürece, kritik canlı yayın için bağımsız insan uzman onayı aranmaz; her Kritik PR açıklaması istisnayı belirtir. Uygulama tanıtılmadan, mağazaya konmadan veya başka birine verilmeden önce bu istisna kalkar ve yukarıdaki uzman onayı şartı geçerlidir.
- **Yayın sınırı.** Uzman onayı yoksa kritik yayını `ERTELE`. Sentetik verilerle yalıtılmış geliştirme ve test sürebilir. Birleştirme otomatik olarak kritik yayını tetikliyorsa onaydan önce birleştirme. Önizleme dahil ortamın gerçek verilere erişmediği doğrulanamıyorsa ilgili dağıtımı durdur.
- **Başvuru kaynakları.** [GitHub'ın yapay zekâ ajanları için sorumlu kullanım rehberi](https://docs.github.com/en/copilot/responsible-use/agents) ve [GitHub Advisory Database](https://github.com/advisories) 13 Aralık 2026'da kontrol edildi. Bunlar güncellenen kaynaklardır. İlgili görevde kullanılan belgeyi veya duyuruyu ayrıca tarih ve sürümle kaydet. Kritik yayın için uzman onayı bu projenin kararıdır.

## 9. 5 Kapılı Özellik Eleme Sistemi (`EVET` / `HAYIR` / `ERTELE`)
Yeni bir özellik veya kapsam genişletmesi önerildiğinde sırayla aşağıdaki 5 kapıdan geçirilir:
1. **Doğrulanmış Kullanıcı Acısı:** Gerçek kullanıcı akışında veya `[PROJE İÇ KANITI]` / `[DOĞRULANMIŞ VERİ]` ile gösterilmiş somut bir problem mi?
2. **Anayasa ve Güvenlik Uyumu:** `$0/ay`, Zero-Knowledge E2EE, banka şifresi/kazıma yasağı, sıfır-PII, asgari saldırı yüzeyi ve gereksiz bağımlılık yasağı ile tam uyumlu mu?
3. **Calm Fintech ve Bilişsel Yük:** Finansal kaygıyı azaltıp sadeliği koruyor mu, yoksa ekranı ve bilişsel yükü mü şişiriyor (*Progressive Disclosure* uyumlu mu)?
4. **Manuel Giriş Sürtünmesi:** Veri girişi 2 dokunuş veya idempotent içe aktarma sınırını bozmadan düşük sürtünmeli kalıyor mu?
5. **Maliyet / Etki Oranı:** Bakım maliyeti, dosya/satır bütçesi (`<= 400` satır) ve güvenlik yüzeyi artışına kıyasla net kullanıcı değeri yüksek mi?

**Karar Etiketleri:**
- **`EVET`** — Beş kapıyı da geçen, kapsam içi ve proje sahibi tarafından tasarımı onaylanmış öneri. Bu karar birleştirme veya yayın yetkisi vermez.
- **`HAYIR`** — Anayasa ihlali veya kullanıcı değerine kıyasla orantısız yük kanıtlanmışsa gerekçeyi kaydet.
- **`ERTELE`** — Kanıt, güncellik teyidi veya §8.2 kapsamında o aşama için gereken onay eksikse ya da öncelik bekleniyorsa yalnız ilgili aşamayı durdur. Yeniden değerlendirme koşulunu ve gereken kaydı belirt.
