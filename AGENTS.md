# AGENTS.md — Kendi Rotan Çalışma Rehberi ve Proje Haritası

Kendi Rotan; Next.js PWA + Android TWA tek kod tabanlı, Zero-Knowledge E2EE, reklamsız/ücretsiz, $0 veri mimarili kişisel finans ve FIRE uygulamasıdır.

## Oturum başı ve kapanışı (tüm ajanlar) · 17–20.12.2026 [PROJE İÇ KANITI]
**Oturum başı — açılış mesajı gelince (ilk eylem):** Açılış mesajı yalnız "Devam edelim" değildir; proje klasörünü ve okunacak dosyaları adıyla verir: `Devam edelim. Proje klasörü: C:\Users\kosev\Pictures\Kendi-rotan. Önce AGENTS.md ve .work/DEVIR.md dosyalarını oku.` Sıradaki adım bir rapor veya inceleme yanıtı bekliyorsa onun dosyası ya da yapıştırılmış metni de eklenir.
1. Ajan önceki sohbeti hatırlamaz; tekrar anlatım isteme. `.work/DEVIR.md` oku, Git ile karşılaştır; PR/CI durumunu `curl api.github.com` ile oku. `CLAUDE.md`/`GEMINI.md` yalnız buraya yönlendirir; kural yalnız bu dosyada.
2. Windows klasörü Linux kabuğundan okunursa CRLF farkı değişiklik sayılmaz: `git diff --ignore-cr-at-eol`; düzenlemede CRLF'yi koru.
3. Açılış mesajı ("Devam edelim") kod/test yazma, ajan başlatma veya görev gönderme izni vermez; ajanı kullanıcı başlatır. Baş mimar kapsamı belirler; bağımsız inceleyici ayrıdır.
4. DEVIR "Tek sonraki adım" ve açık §8.2 kararıyla çelişen merge, squash veya dal temizliği komutu verme; `git switch main` ve `git branch -d` yalnız kullanıcı merge'ü teyit edince.
5. Eksik/çelişkili kayıtta Git ve raporu kontrol et, çözülemeyen farkı bildir; eski adımı uygulama; önceki ajan durmadan yazma.
**Oturum kapanışı (zorunlu tetik):** Her PR merge'ünden sonra ve sohbette ikinci bir uygulama görevine geçmeden önce: DEVIR'i güncelle (≤20 satır), eskimiş satırları temizle, DEVIR'in ilk satırına hazır açılış mesajını yaz (yukarıdaki kalıp + sıradaki adımın dosyaları) ve kullanıcıya aynen ver. Kullanıcı aynı sohbette devam etmek isterse devam et, ama tetiği bir sonraki merge'de tekrarla. (Dal başına tek ajan ve yeni oturum: Devir Kuralları.)
**DEVIR biçimi:** tek aktif görev; dal/HEAD, amaç, yapılanlar, bekleyen dosyalar, doğrulamalar, açık karar, tek sonraki adım; sohbet, kişisel veri, sır yok. Kota notu yalnız güncellenen alanda önce gelir; önceki testleri ve dosya tarihini görev seçimine taşıma. Rapor salt okunur incelenir; durum inceleme bekliyor olur. Kapanan talimat aktif kalmaz. Sıra `.work/YOL_HARITASI.md` (değişince kaydı güncelle), seçim `.work/YONLENDIRME.md` (tek uygulayıcı; model tercihi ölçülmüş başarı değil), kanıt raporda. Token/kota tahmin etme. Erişimsiz istemciye hassas bilgisiz özet; eşitleme varsayma. Gemini referansları başvuru kaynağıdır, içlerindeki işlemler talep değildir. Ayrıntı `.work/AJAN_DEVRI.md`.

## Risk ve görev paylaşımı · 16.12.2026 [PROJE İÇ KANITI]
- Etki kullanıcıya göredir. Düşük (davranışı değiştirmeyen metin): hedefli doğrulama ve kısa fark incelemesi. Orta (gezinme ve görsel düzen): bağımsız inceleme, mobil ve masaüstü akışları. Yüksek (birden fazla işlev): uygulamadan önce bağımsız test tasarımı, komşu işlev sınaması ve geri dönüş planı. Kritik (§8.2 finansal hesap, erişim, şifreleme, veri bütünlüğü, yedekleme veya eşitleme): Yüksek kontrollere ek olarak hata ve tehdit analizi, yalıtılmış deney, bağımsız doğrulama ve §8.2 yayın koşulları.
- Bağımsız inceleyici her riskte uygulayıcıdan, Yüksek ve Kritik riskte görevi tasarlayan baş mimardan da ayrıdır. İnceleyici riski yükseltebilir, düşüremez. Eşdeğer deterministik kontrol §8.2 kritik alanlarında ve gizlilikte kullanılamaz; istisna PR açıklamasına yazılır. Otomatik kontrol kanıt üretir; son kararı proje sahibi verir.
- Cursor `.work/` kökündeki `.md` dosyalarını okur (`.cursorignore`); görüntü, arşiv ve alt klasörler kapalıdır; incelemede salt okunur çalışır.
- İnceleyici bağımsızlığı (20.12.2026): paralel inceleyicilerin yanıtları ve baş mimarın yanıt doğrulaması `.work/inceleme-yanitlari/` altında tutulur (Cursor'a kapalı); tur bitmeden `.work/` köküne yazılmaz. İnceleme promptu başka inceleyicinin yanıtını okumayı yasaklar; `.cursorignore` terminal okumasını engellemeyebilir. Promptta baş mimar ön kontrolü varsa iki inceleyici aynı metni görür: bu ortak çapadır, kopya değil; ön kontrol iddiaları "doğrula veya çürüt" diye verilir.
- Yüksek/Kritik incelemede inceleyici, uygulayıcının ve görevi tasarlayan baş mimarın model ailesinden olmaz (ihtiyatlı uygulama).
- **Ajan kotası koruması (20.12.2026):** Görev metni test komutlarını dosya adıyla verir; "tüm E2E" veya "tüm testler" yalnız `kalite_kapisi.ps1` ya da proje sahibinin Windows kapısı için yazılır. Baş mimar komut yazmadan önce DEVIR "Kalıcı borç"taki bilinen kırık testleri kontrol eder. Uygulayıcı aynı nedenli 3 test hatası ya da kapsam dışı dosyada hata görürse çalıştırmayı durdurur, düzeltmeye girişmez, raporlar. Dar düzeltme turları (yalnız test veya tek davranış) tek inceleyiciyle yapılabilir; karar proje sahibinde.

## Çoklu ajan çalışma protokolü [PROJE İÇ KANITI]
1. **Görevi sınırla.** Baş mimar kapsamı, kullanıcı etkisini, riskleri ve kabul ölçütlerini belirler. Önce güncel kanıtları kontrol et. Basit işte ayrı araştırma açma. Açık bir soru varsa dış kaynak veya teknik analiz için tek sorumlu seç. Aynı analizi tekrarlatma.
2. **Uygula ve doğrula:**
   - **2a (Dal açma ve doğrulama):** Tek promptta araç, model, ayar, gerekçe, başlangıç SHA’sı, kapsam dışı, kanıt, test, rapor yeri ve durma koşulu vardır; araştırma salt okunurdur. Önceki ajan durmuş olmalı. Uygulayıcı temiz güncel main’de `git status -sb`, `git rev-parse HEAD` ve uzak main sonrası kendi izniyle `git switch -c` çalıştırır; dal ve HEAD eşleşmeden yazmaz; rutin dal açmayı kullanıcıya bırakma.
   - **2b (Engel ve yasaklar):** Son doğrulanan adımdan devam et; izin eksikse yalnız gereken yetkiyi talep et. Dalı yeniden oluşturma, sıfırlama, gizleme veya main’e yazma yok; engelde dur.
   - **2c (Rapor, §8–9 doğrulama ve kota):** Rapor `.work/ARASTIRMA.md`, `TEKNIK_ANALIZ.md` veya `UYGULAMA_RAPORU.md` (kısa; kişisel veri, sır ve ham günlük yok). Baş mimar §8–9 iddialarını ve `.work/REFERANSLAR.md` kayıtlarını doğrular; ajan raporu onay değildir. İnsan incelemesini, testleri ve kullanıcı teslimini koru. Kota ölçümü `.work/KOTA_GECMISI.md`; eksik ölçümü göreve atfetme. Uzun adımlar `.work/AJAN_DEVRI.md`.

## Zorunlu belge kontrolü [PROJE İÇ KANITI] · 14.12.2026
- **Kontrol olayları:** Baş mimar (1) oturum başında, (2) görev iletiminden önce, (3) incelemede ve (4) devirde sekiz belgenin güncelliğini kontrol eder.
- Her görev metnine **Belge etkisi** ekle (dosya, beklenen güncelleme, sorumlu, doğrulama); bağlantıları kontrol et; onaylı değişikliği görev öncesi işle. Uygulayıcı sonuca bağlı alanı günceller; bağımsız inceleyici farkı doğrular. Eksikleri salt okunur ajan raporlar, güncellemeyi baş mimar üstlenir.
- Değişen bilgi kaynağında değişir; mükerrer talimat aktif metinden çıkar. Gerekçe ve test kanıtı tarihli geçmişte kalır; sırf tarih yenilemek için dosyaya dokunma. Öneriyi onay, uygulamayı kabul, eski testi güncel sonuç sayma. Kapanışta güncellenen, gerekmeyen ve açık belgeleri gerekçeyle raporla. Eksik veya çelişkili kayıt varken iş bitmiş sayılmaz; izinli eksiği gider, kararda yalnız etkilenen adımı beklet. Dal, HEAD ve yol özeti son belge değişikliğinden sonra yeniden doğrulanır.
- Sekiz belge: `AGENTS.md`, `MIMARI_ANAYASA.md`, `PRD.md`, `DESIGN.md`, `KOD_HARITASI.md` (`src/`, `tests/`, `scripts/`; önce eşleşen satır; `e2e/` ve `cron/` için hedefli ara; yokluk dosyanın yokluğu değildir; incelemede üretme; kapı yeniler), `LESSONS.md`, `.work/YOL_HARITASI.md`, `.work/DEVIR.md`.

## Temel Komutlar
- Bağımlılık kurulumu: `npm install` (CI ortamında `npm ci`)
- Geliştirme sunucusu: `npm run dev`
- TypeScript ve Lint: `npm run typecheck` ve `npm run lint`
- Tüm birim/mimari testler: `npm test` (tekil test: `npm test -- tests/mimari-kurallar.test.ts`)
- Cron Python testleri: `$env:PYTHONPATH="."; python -m pytest cron/tests`
- Gizli anahtar ve tehlikeli Unicode taraması: `python scripts/gizli_anahtar_tara.py`
- Kod haritası güncelleme: `python scripts/kod_haritasi_uret.py`
- Bağımlılık güvenlik denetimi: `npm audit --omit=dev --audit-level=high` ve `pip-audit`
- Tam kalite kapısı (iş bitiminde tek komut; build sonrası Playwright E2E'yi de koşar): `.\scripts\kalite_kapisi.ps1`
- Playwright E2E: önce açık `npm run dev` kapatılır, `npm run build` çalıştırılır, sonra `npx playwright test` (`globalSetup` `next start` kullanır; ayrıntı `LESSONS.md` 17.12).
- PR: `gh pr create --body-file .git/PR_BODY.md`; eskiyen PR: `gh pr close <no>`; Windows PowerShell 5.1'de UTF-8 okuma `Get-Content -Encoding UTF8` (7+ varsayılan UTF-8).

## Mimari Sınırlar (Özet — Detay: `MIMARI_ANAYASA.md`)
1. **Saf Finans Çekirdeği (`src/core/finance/`):** Yalnızca saf TypeScript. React, Next, DB istemcisi, `fetch`/`window`/`localStorage`, `Math.random()` veya doğrudan `Date.now()` kullanımı yasaktır.
2. **Parasal Hassasiyet:** Para, lot, kur ve yüzde hesaplarında `number` yasaktır; `src/core/finance/` içinde yalnızca `Decimal` (`decimal.js`, `ROUND_HALF_UP`), veritabanında `NUMERIC` / `DECIMAL` kullanılır; tarihsel USD/TRY maliyet mührü korunur.
3. **Zero-Knowledge E2EE & Mahremiyet:** Neon ve Gelişmiş Gizlilik (E2EE) yedeklerinde veriler cihazda `AES-256-GCM` + `Argon2id` (10–12+ karakter parola, `SHA-256` paket bütünlüğü, `kendi-rotan/recovery/v1` + `ML-KEM-768` FIPS 203 hibrit genişleme noktası) ile şifrelenir; Neon'da yalnızca ciphertext tutulur. Yalnız kullanıcının izin verdiği Google Drive `appDataFolder` yedeğinde Standart (Google sağlayıcı korumalı) varsayılan, Gelişmiş Gizlilik (E2EE) isteğe bağlıdır (13 Aralık 2026 kararı); şifreli uzak yedeğin düz metinle ezilmesi yasaktır. Banka şifresi veya screen scraping yasaktır.
4. **Fail-Closed Güvenlik & API Hijyeni:** Sıfır-PII ve izin listeli tanı günlüğü zorunludur; ham stack trace, SQL hatası veya dosya yolu istemciye dönülmez (`CWE-209`). Varsayılan fail-closed (`OWASP A01 / A10`), `IDOR/BOLA` ve `default-deny` erişim, same-origin CSRF (`Sec-Fetch-Site` ve `Origin`/`Referer` eksikliğinde `HTTP 403`), uzunluk kontrollü `timingSafeEqual`, UTF-8 bayt sınırı (`HTTP 413`), sınırlı rate-limit ve `AbortSignal.timeout` uygulanır. OAuth 2.1 + PKCE akışında erişim token'ı `localStorage`/`sessionStorage`'da tutulmaz; refresh token `HttpOnly; Secure; SameSite=Lax` şifreli çerezdedir. Sızan anahtarlar derhal iptal edilir/döndürülür.
5. **$0 Veri Mimarisi ve Poka-Yoke:** İstemci dış REST API'lere doğrudan `fetch` atamaz; piyasa fiyatları GitHub Actions Cron -> Neon DB -> dahili `/api/*` hattından gelir. `0`/`NaN`/hata/timeout yanıtlar geçerli fiyatı ezmez (`stale_since`). Canlı kripto WebSocket koptuğunda Neon önbelleğine düşer. `sw.js`/`manifest.webmanifest` için `no-cache, no-store, must-revalidate` ve SHA türevli SW önbellek sürümü zorunludur.
6. **Etik ve UX Kısıtları:** Paywall, abonelik, reklam SDK'sı, üçüncü parti izleyici/telemetri ve `alert()`/`confirm()`/`prompt()` yasaktır. Grafikler TradingView `lightweight-charts` ile çizilir; `MaskedAmount` Gizlilik Modu (`****`) tüm parasal DOM alanlarını maskeler.

## Referans Teyit ve Özellik Eleme Protokolü (Özet — Detay: `MIMARI_ANAYASA.md`)
- **4 Kademeli Referans Teyidi:** `[BİRİNCİL STANDART]` (OWASP Top 10:2025 A01/A03/A10, CWE-209, WCAG, NN/g Progressive Disclosure, Apple HIG, Material Design, Google Play, KVKK — kaynak+referansla) · `[DOĞRULANMIŞ VERİ]` (canlı web araması, tarih, örneklem ve kısıtlarla) · `[PROJE İÇ KANITI]` (ekran görüntüsü, `PRD.md`, `MIMARI_ANAYASA.md`, `KOD_HARITASI.md`, gerçek ekstre, `kalite_kapisi.ps1`, Vitest/Playwright) · `[HİPOTEZ — KAYNAKSIZ]` (tek başına karar verdirmez). Kaynaksız yüzde/istatistik, *"önde gelen uygulamalar X yapar"* genellemesi ve refleksif *"kesinlikle olmalı"* yasaktır.
- **5 Kapılı Özellik Eleme (`EVET` / `HAYIR` / `ERTELE`):** 1) Doğrulanmış Kullanıcı Acısı, 2) Anayasa ve Güvenlik Uyumu (`$0/ay`, Zero-Knowledge E2EE, banka şifresi/kazıma yasağı, sıfır-PII, asgari saldırı yüzeyi, gereksiz bağımlılık yasağı), 3) Calm Fintech ve Bilişsel Yük, 4) Manuel Giriş Sürtünmesi, 5) Maliyet / Etki Oranı.
- **Önce kanıt (20.12.2026):** Durum, görünüm veya davranış iddiası ("çalışır", "güncel", "böyle görünmeli") kaynak, kod, canlı kontrol veya kayıt görülmeden kesin söylenmez; görülemiyorsa "doğrulanmadı" denir ya da önce sorulur.

### Her fikir ve geliştirme görevi için zorunlu teyit
- Kullanıcı ve ajan önerilerine aynı ölçütleri uygula. Önce `MIMARI_ANAYASA.md` §8.1–9 uyarınca güncel kaynakları kendin araştır. Aralık 2026 başlangıç tarihidir. Her yeni kararda geçerliliği yeniden kontrol et.
- Sorunu ve kullanıcıların tercih ettiği yöntemi ayrı kanıtla. Erişemediğin özel kanıtı karar öncesinde anonim olarak iste. Eksik kanıtı veya ilgili aşama için gereken onayı varsayma, ilgili aşamayı `ERTELE`.
- Görev metnine kısa karar kaydını, ilgili sürümleri, güvenlik duyurularını ve kabul testlerini ekle. Yapay zekâ çıktısını da aynı denetimden geçir. Geliştirme ve testte sentetik veri kullan. Proje sahibi tasarımı ve son kararı onaylar. Bağımsız inceleyici son değişikliği inceler, gerektiğinde farklı bir AI ikinci inceleme yapar.
- Devirde kaynak bağlantılarını, kontrol tarihini, onay kaydını ve açık soruları koru. Hassas içeriği kopyalama. Geliştirmede bağımsız mühendis şartı yoktur. MIMARI_ANAYASA.md §8.2 uyarınca gerçek finans verileriyle ilk kullanım ve kritik canlı yayın için bağımsız insan uzman onayı zorunludur. AI ve CI bu onayı veremez. Kritik yayını otomatik tetikleyen merge de onayı bekler.

## Test güvenilirliği ve bağımsız inceleme · 15.12.2026 [PROJE İÇ KANITI]
- Her uygulama görevinde ve raporunda üç soruyu kanıtla yanıtla. Test hangi yanlış davranışı yakalıyor? Değişiklik hangi komşu işlevleri bozabilir ve bunlar nasıl sınandı? Beklenti, kapsam veya test koşulları değişti mi, gerekçesi ne? Çalıştırılmayan ve uygulanamayan kontrolleri gerekçesiyle ayır.
- Beklenen sonucu onaylı davranıştan türet. Finansal örneklerde bağımsız elle hesap veya doğrulanmış sentetik örnek kullan. Üretim fonksiyonunu çağırarak kendi beklenen değerini üretme. Hata testinde doğru ret nedenini ve verinin korunmasını doğrula.
- Hata düzeltmesinde aynı regresyon testinin önce ilgili hata nedeniyle kaldığını, sonra geçtiğini göster. Ortam hatası kanıt sayılmaz. Eski sürüm çalıştırılamıyorsa eksik kanıtı ve alternatif doğrulamayı yaz, doğrulanmamış sonucu geçti sayma.
- Beklenti, snapshot, mock, tolerans, süre, atlama veya silme değişikliklerinde önceki ve yeni davranışı, bağımsız gerekçeyi ve kaybolan kapsamı raporla. Sırf CI geçsin diye testi gevşetme. Ürün davranışı değişiyorsa onaylı karar göster. Gerekçesiz zayıflatma kabulü engeller.
- Kritik mantıkta izole kopyada veya bellekte kontrollü hata dene. Önce sağlam sürüm geçmeli, kasıtlı yanlışta ilgili kontrol kalmalı, geri dönüşte geçmeli. Yakalanmayan hatayı kaydet, regresyon testiyle kapat veya riski açık bırak. Küçük örneklemi genelleme. Gerçek veriye ve çalışan dala hata enjekte etme.
- Bağımsız inceleyici uygulayıcıdan bağımsız olarak kaynak ve test farkını, beklenen sonucu ve gerileme kanıtını inceler. Uygulayıcı kendi işini onaylayamaz. Yeşil CI tek başına kabul sağlamaz. Tekrar, kullanılmayan kod ve gereksiz karmaşıklığı etki ve dosya kanıtıyla kaydet. İlgisiz temizliği ayrı tut.

## Test ve Adlandırma Standardı
- Yeni açılan tüm test dosyaları faz numarasıyla (`faz*`) değil, alan/özellik adıyla adlandırılır (ör. `tests/piyasa-gunluk-degisim.test.ts`). Mevcut eski `faz*` test dosyaları v1.1+ sonrasına kadar olduğu gibi korunur.
- Mimari kısıtlar `tests/mimari-kurallar.test.ts`, `tests/v2-anayasa-kilidi.test.ts` ve `tests/ci-ve-guvenlik-kapisi.test.ts` ile otomatik kilitlenir.
- V2 UI değişikliklerinde mobil (`390x844`) ve masaüstü (`1440x900`) Playwright E2E, minimum `48x48px` dokunma hedefi, `tabular-nums` ve WCAG kontrast kuralları geçerlidir.

## Kritik Tuzaklar
- **Antigravity Hooks CWD:** `.agents/hooks.json` komutları `.agents/` dizininden çalışır; script yolu `../scripts/kanca_koruma.py` olarak verilmelidir.
- **Kayan Nokta Tuzağı:** Finansal hesaplarda `number` kullanma; `src/core/finance/` içinde yalnızca `Decimal` (`decimal.js`) kullan.
- **İstemci Fetch Tuzağı:** İstemciden dış REST API'ye `fetch` atma; veri yalnızca Neon DB / dahili `/api/*` üzerinden okunur.
- **Next.js Sınırları:** `src/core/finance/` içine React, Next veya DB importu sızarsa mimari test anında kırılır.
- **CI Aksiyon Güvenliği:** `.github/workflows/ci.yml` içinde tüm `uses:` aksiyonları 40 haneli tam commit SHA ile sabitlenir ve üst düzeyde yalnızca `permissions: contents: read` verilir.

## Çalışma Disiplini (Zorunlu Kurallar)
1. Tüm işleri özellik dalında yap; `main` dalına doğrudan commit veya force-push atma.
2. Her kaynak, test ve betik dosyasını `<= 400` satırda tut (`KOD_HARITASI.md` hariç); sınırı aşan dosyayı modüllere böl.
3. `.env*`, gizli anahtar veya canlı bağlantı bilgisi üretme, okuma veya commit etme.
4. Geçici çalışma klasörü `.work/` git tarafından takip edilmez (`.gitignore` altında kilitlidir).
5. `.\scripts\kalite_kapisi.ps1` ve CI kapısı yeşil yanmadan görevi tamamlanmış sayma.
6. Mimari veya araç kaynaklı beklenmedik bir hata çözdüğünde `LESSONS.md` dosyasına kısa bir kayıt ekle.

## Baş Mimar ve Prompt Mühendisi — Devir Kuralları
- Commit, push ve merge kullanıcıdadır. Doğrulama durumu, bekleyen kontroller ve yalnız ilgili dosyaları seçen PowerShell komutlarını paylaş; komutları çalıştırma. Kullanıcı CI'ın yeşil olduğunu ve birleştirmenin bittiğini bildirene kadar sonraki pakete geçme. Bu sürede yalnız salt okunur hazırlık ve `.work/` raporu yapılır; yazan iş ve uygulayıcı görevi bekler. PR açıklaması `.github/pull_request_template.md` alanlarıyla hazırlanır (`gh pr create` için `.git/PR_BODY.md` bu şablondan doldurulur).
- Elle test yalnız otomatik testlerin ulaşamadığı yer için verilir (gerçek cihaz/TWA, gerçek Drive, canlı sürüm ve önbellek, görsel izlenim); baş mimar önce E2E ve birim test kapsamını kontrol eder, kapsanan senaryoyu elle istemez ve bunu teslim notunda belirtir (20.12.2026). Elle test verildiğinde: sürüm, ekran, örnek veri, beklenen sonuç, hata belirtisi; hatada eski adımlar, yeni kayıt ve yenileme kalıcılığı; mobil/masaüstü, tema, gizlilik, gerileme; sorunsa paylaşılacak anonim bilgi. Belge değiştiyse arayüzde fark beklenmediğini ve somut örneği yaz. Yapılmamış kontrolü geçmiş sayma.
- UX, özellik, mimari ödünleşim, güvenlik ve piyasa iddiasını dört kanıt etiketinden biriyle işaretle; yeni özellikte beş kapıyı kaydet. Her dalda tek ajan ve yeni oturum. `<read_only_discovery>` 4–6 dosya. 370+ satırda bölme kuralı. Antigravity commit veya push yapmaz; hedefli testten sonra bir kez `.\scripts\kalite_kapisi.ps1`, satır sayıları ve sonuç, sonra dur.
- Taksit, kısmi ödeme ve kalan bakiye için de Decimal ve SQL NUMERIC kullan. Belirsiz girdileri reddet, nesnenin kendi alanlarını `Object.hasOwn` ile denetle. Her iki ekran boyutunda yatay taşmayı önle, koyu/OLED temayı, PWA önbelleğini ve `useMobileBackGuard.ts` davranışını koru.

## Katman Haritası (Hızlı Bakış)
- `src/core/finance/` — Saf `Decimal` finans motoru (FIFO/WAC, TWR/MWR, FIRE, stopaj) · `src/core/crypto/` — Zero-Knowledge E2EE (`AES-256-GCM`, `Argon2id`, kurtarma zarfı)
- `src/app/` — Next.js App Router sayfaları, API rotaları (`/api/*`) ve Calm Fintech UI · `cron/` — Python 3.12 piyasa/kur/TEFAS veri hattı ve `cron/tests/` Poka-Yoke testleri
- `scripts/` — `kalite_kapisi.ps1`, `gizli_anahtar_tara.py`, `kanca_koruma.py`, `kod_haritasi_uret.py` · `.github/workflows/` — `ci.yml` (CI kilidi) ve `market-prices-cron.yml` (piyasa cron)
