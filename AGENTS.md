# AGENTS.md — Kendi Rotan Çalışma Rehberi ve Proje Haritası

Kendi Rotan; Next.js PWA + Android TWA tek kod tabanlı, Zero-Knowledge E2EE, reklamsız/ücretsiz, $0 veri mimarili kişisel finans ve FIRE uygulamasıdır.

## Ne zaman hangi dosyayı oku
- Görev hazırlama, kota koruması, belge etkisi ve rapor biçimi için `.work/PROMPT_STANDARTLARI.md` oku.
- Baş mimar oturum sırası, ön kontrol, PR teslimi ve DEVIR biçimi için `.work/BAS_MIMAR_REHBERI.md` oku.
- Araç, model seçimi ve bağımsızlık dağılımı için `.work/YONLENDIRME.md` oku.
- Derin güvenlik, E2EE, §8.1–9 referans teyidi ve §8.2 kuralları için `MIMARI_ANAYASA.md` oku.

## Oturum başı ve kapanışı
- Açılış mesajı (`Devam edelim...`) gelince: Ajan önceki sohbeti hatırlamaz; tekrar anlatım isteme. `.work/DEVIR.md` oku, Git (`git status -sb`, `git rev-parse HEAD`, `git diff --ignore-cr-at-eol`) ve `curl api.github.com` ile karşılaştır; Windows klasörü Linux kabuğundan okunursa CRLF farkı değişiklik sayılmaz; düzenlemede CRLF'yi koru. Açılış mesajı kod/test yazma veya ajan başlatma izni vermez.
- `CLAUDE.md` ve `GEMINI.md` yalnız buraya yönlendirir; kural yalnız bu dosyadadır. Eksik veya çelişkili kayıtta Git ile raporu kontrol et ve bildir; önceki ajan durmadan yazma.
- Her PR merge sonrası ve ikinci uygulama görevine geçmeden önce: `.work/DEVIR.md` güncelle (≤20 satır), eskimiş satırları temizle, başlıktan sonraki satıra hazır açılış mesajını yaz ve kullanıcıya aynen ver. Kullanıcı aynı sohbette devam etmek isterse devam et, ama tetiği bir sonraki merge'de tekrarla.
- DEVIR "Tek sonraki adım" ve §8.2 kararıyla çelişen merge, squash veya dal temizliği komutu verme; `git switch main` ve `git branch -d` yalnız kullanıcı merge'ü teyit edince çalıştır.

## Risk ve görev paylaşımı
- Etki kullanıcıya göredir. **Düşük** (metin): hedefli doğrulama + kısa fark incelemesi. **Orta** (gezinme/görsel): bağımsız inceleme, mobil (`390x844`) ve masaüstü (`1440x900`) akışları. **Yüksek** (çoklu işlev): önce bağımsız test tasarımı, komşu sınama, geri dönüş planı. **Kritik** (§8.2 finansal hesap, erişim, şifreleme, bütünlük, yedek/eşitleme): Yüksek + hata/tehdit analizi, yalıtılmış deney, bağımsız doğrulama, §8.2 yayın koşulları, şartname ön incelemesi.
- Bağımsız inceleyici her riskte uygulayıcıdan, Yüksek/Kritik'te tasarlayan baş mimardan ayrıdır (farklı model ailesi; Kritik'te iki farklı aileden inceleyici aynı metinle tek tur, Yüksek'te bir). İnceleyici riski yükseltebilir, düşüremez.
- Eşdeğer deterministik kontrol §8.2 kritik alanlarında ve gizlilikte kullanılamaz; istisna PR açıklamasına yazılır. Otomatik kontrol kanıt üretir; son kararı proje sahibi verir.

## Çoklu ajan protokolü
- Kapsam ve kabul ölçütlerini sınırla; güncel kanıtı kontrol et, basit işte ayrı araştırma açma, açık soruda tek sorumlu seç.
- Dal açma (2a): Önceki ajan durmuş olmalı. Temiz güncel `main` üzerinde `git status -sb`, `git rev-parse HEAD` ve uzak `main` doğrulandıktan sonra `git switch -c` ile dal aç; dal ve HEAD eşleşmeden yazma.
- Engel ve yasaklar (2b): Son doğrulanan adımdan devam et; izin eksikse yalnız gereken yetkiyi iste. Dalı yeniden oluşturma, sıfırlama, gizleme veya `main`'e yazma; engelde dur.

## Zorunlu belge kontrolü
- Sekiz belge: `AGENTS.md`, `MIMARI_ANAYASA.md`, `PRD.md`, `DESIGN.md`, `KOD_HARITASI.md` (`src/`, `tests/`, `scripts/`; önce eşleşen satır; `e2e/` ve `cron/` için hedefli ara; yokluk dosyanın yokluğu değildir; incelemede üretme; kapı yeniler), `LESSONS.md`, `.work/YOL_HARITASI.md`, `.work/DEVIR.md`.
- Değişen bilgi kaynağında değişir; mükerrer talimat aktif metinden çıkar; eksik veya çelişkili kayıt varken iş bitmiş sayılmaz.

## Temel Komutlar
- Kurulum / Dev / Derleme: `npm install` (`npm ci`) · `npm run dev` · `npm run build`
- TypeScript / Lint: `npm run typecheck` · `npm run lint`
- Birim / Mimari test: `npm test` (tekil: `npm test -- tests/mimari-kurallar.test.ts`)
- Cron Python testleri: `$env:PYTHONPATH="."; python -m pytest cron/tests`
- Gizli anahtar ve harita: `python scripts/gizli_anahtar_tara.py` · `python scripts/kod_haritasi_uret.py`
- Güvenlik denetimi: `npm audit --omit=dev --audit-level=high` · `pip-audit`
- Tam kalite kapısı (build + Playwright E2E dahil): `.\scripts\kalite_kapisi.ps1` (önce açık `npm run dev` kapatılır)
- PR: `gh pr create --body-file .git/PR_BODY.md` · eskiyen PR: `gh pr close <no>` · Windows PowerShell 5.1 UTF-8: `Get-Content -Encoding UTF8`

## Mimari Sınırlar (Özet — Detay: `MIMARI_ANAYASA.md`)
1. **Saf Finans Çekirdeği (`src/core/finance/`):** Yalnızca saf TypeScript. React, Next, DB, `fetch`/`window`/`localStorage`, `Math.random()` ve `Date.now()` yasaktır.
2. **Parasal Hassasiyet:** Para, lot, kur, yüzde, taksit, kısmi ödeme ve kalan bakiyede `number` yasaktır; `Decimal` (`decimal.js`, `ROUND_HALF_UP`) ve SQL `NUMERIC`/`DECIMAL` kullan; tarihsel USD/TRY maliyet mührünü koru. Belirsiz girdiyi reddet, nesnenin kendi alanlarını `Object.hasOwn` ile denetle.
3. **Zero-Knowledge E2EE & Mahremiyet:** Neon ve Gelişmiş Gizlilik (E2EE) yedeklerinde cihazda `AES-256-GCM` + `Argon2id` (`SHA-256` bütünlük, `kendi-rotan/recovery/v1` + `ML-KEM-768`) kullanılır; Neon'da yalnız ciphertext tutulur. Google Drive `appDataFolder` varsayılanı Standart, E2EE isteğe bağlıdır; şifreli uzak yedek düz metinle ezilmez. Banka şifresi ve screen scraping yasaktır.
4. **Fail-Closed & API Hijyeni:** Sıfır-PII tanı günlüğü; ham stack/SQL/yol istemciye dönülmez (`CWE-209`). Fail-closed (`OWASP A01/A10`), `IDOR/BOLA` default-deny, same-origin CSRF (`HTTP 403`), `timingSafeEqual`, UTF-8 bayt sınırı (`HTTP 413`), rate-limit, `AbortSignal.timeout`. OAuth 2.1 + PKCE token `localStorage`/`sessionStorage`'da tutulmaz; refresh token `HttpOnly; Secure; SameSite=Lax` çerezdedir. Sızan anahtarlar derhal iptal edilir/döndürülür.
5. **$0 Veri Mimarisi ve Poka-Yoke:** İstemci dış REST API'ye `fetch` atamaz; fiyatlar GitHub Actions Cron -> Neon -> `/api/*` hattından gelir. `0`/`NaN`/hata/timeout geçerli fiyatı ezmez (`stale_since`). Canlı kripto WebSocket koptuğunda Neon önbelleğine düşer. `sw.js`/`manifest.webmanifest` için `no-cache, no-store, must-revalidate` ve SHA türevli SW önbellek sürümü zorunludur.
6. **Etik ve UX Kısıtları:** Paywall, abonelik, reklam SDK'sı, üçüncü parti izleyici ve `alert()`/`confirm()`/`prompt()` yasaktır. Grafikler `lightweight-charts`; `MaskedAmount` (`****`) tüm parasal DOM alanlarını maskeler. Mobil/masaüstünde yatay taşmayı önle; koyu/OLED temayı, PWA önbelleğini ve `useMobileBackGuard.ts` davranışını koru.

## Referans Teyit ve Özellik Eleme Protokolü
- **4 Kademeli Teyit:** `[BİRİNCİL STANDART]`, `[DOĞRULANMIŞ VERİ]`, `[PROJE İÇ KANITI]`, `[HİPOTEZ — KAYNAKSIZ]` (tek başına karar verdirmez). Kaynaksız yüzde/istatistik ve refleksif genelleme yasaktır.
- **5 Kapılı Eleme (`EVET`/`HAYIR`/`ERTELE`):** 1) Kullanıcı Acısı, 2) Anayasa/Güvenlik (`$0/ay`, E2EE, sıfır-PII), 3) Calm Fintech, 4) Sürtünme, 5) Maliyet/Etki.
- **Önce kanıt:** Kaynak, kod, canlı kontrol veya kayıt görülmeden kesin iddia yazma; görülemiyorsa "doğrulanmadı" de ya da önce sor.
- **§8.2 Kırmızı Çizgi:** Gerçek finans verileriyle ilk kullanım ve kritik canlı yayın için bağımsız insan uzman onayı şarttır; AI ve CI bu onayı veremez; kritik yayını tetikleyen merge de onayı bekler (tek kullanıcı istisnası: `MIMARI_ANAYASA.md` §8.2).

## Test güvenilirliği ve bağımsız inceleme
- Her uygulama raporunda üç soruyu kanıtla yanıtla: test hangi yanlış davranışı yakalıyor, komşu işlevler nasıl sınandı, beklenti/kapsam değişti mi; çalıştırılmayan ve uygulanamayan kontrolleri gerekçesiyle ayır.
- Beklenen sonucu onaylı davranıştan veya bağımsız elle hesaptan türet (üretim fonksiyonunu çağırarak üretme); hata testinde doğru ret nedenini ve veri korunmasını doğrula.
- Hata düzeltmesinde önce kırmızı, sonra yeşil göster; ortam hatası kanıt sayılmaz; eski sürüm çalıştırılamıyorsa eksik kanıtı ve alternatif doğrulamayı yaz, doğrulanmamış sonucu geçti sayma. Sırf CI için testi gevşetme; ürün davranışı değişiyorsa onaylı karar göster; beklenti, snapshot, mock, tolerans, süre, atlama veya silme değişikliklerinde önceki ve yeni davranışı, bağımsız gerekçeyi ve kaybolan kapsamı raporla; gerekçesiz zayıflatma kabulü engeller.
- Kritik mantıkta izole kopyada/bellekte kontrollü hata dene (sağlam geçer → kasıtlı yanlış kalır → geri dönüş geçer); yakalanmayan hatayı kaydet, regresyon testiyle kapat veya riski açık bırak; küçük örneklemi genelleme; gerçek veriye ve çalışan dala hata enjekte etme.
- Bağımsız inceleyici kaynak/test farkını, beklenen sonucu ve gerileme kanıtını inceler; uygulayıcı kendi işini onaylayamaz; yeşil CI tek başına kabul sağlamaz. Tekrar, kullanılmayan kod ve gereksiz karmaşıklığı etki ve dosya kanıtıyla kaydet. İlgisiz temizliği ayrı tut.
- **Borç ve kapanış kuralı:** Görev kapsamındaki Kritik/Yüksek bulgu (kendi testlerimizin geçerliliğini bozanlar dahil) düzeltilir; Orta/Düşük, kapsam dışı veya `main`'de de var olan bulgular DEVIR "Kalıcı borç"a yazılır. İnceleyici önemi yükseltebilir, düşüremez; bulgu tablosunda "main'de de var mı" sütunu yer alır.

## Test ve Adlandırma Standardı
- Yeni açılan test dosyaları faz numarasıyla (`faz*`) değil, alan/özellik adıyla adlandırılır (ör. `tests/piyasa-gunluk-degisim.test.ts`). Eski `faz*` dosyaları v1.1+ sonrasına kadar korunur.
- Mimari kısıtlar `tests/mimari-kurallar.test.ts`, `tests/v2-anayasa-kilidi.test.ts` ve `tests/ci-ve-guvenlik-kapisi.test.ts` ile kilitlenir.
- V2 UI değişikliklerinde mobil (`390x844`) ve masaüstü (`1440x900`) E2E, min `48x48px` dokunma hedefi, `tabular-nums` ve WCAG kontrastı geçerlidir.

## Kritik Tuzaklar
- **Antigravity Hooks CWD:** `.agents/hooks.json` komutları `.agents/` dizininden çalışır; script yolu `../scripts/kanca_koruma.py` olmalıdır.
- **Kayan Nokta & Next.js Sınırları:** `src/core/finance/` içinde `number`, React, Next veya DB importu yasaktır.
- **İstemci Fetch & CI Güvenliği:** İstemciden dış REST API'ye `fetch` atılmaz. `.github/workflows/ci.yml` içinde `uses:` 40 haneli commit SHA ile sabitlenir ve üst düzey `permissions: contents: read` verilir.

## Çalışma Disiplini
1. Tüm işleri özellik dalında yap; `main` dalına doğrudan commit veya force-push atma.
2. Her kaynak, test, `e2e`, `cron` ve betik dosyasını `<= 400` satırda tut (`KOD_HARITASI.md` hariç; kayıtlı istisna `<= 500`); sınırı aşan dosyayı modüllere böl.
3. `.env*`, gizli anahtar veya canlı bağlantı bilgisi üretme, okuma veya commit etme.
4. Geçici çalışma klasörü `.work/` git tarafından takip edilmez (`.gitignore` altında kilitlidir).
5. `.\scripts\kalite_kapisi.ps1` ve CI kapısı yeşil yanmadan görevi tamamlanmış sayma.
6. Mimari veya araç kaynaklı beklenmedik bir hata çözdüğünde `LESSONS.md` dosyasına kısa bir kayıt ekle.

## Katman Haritası (Hızlı Bakış)
- `src/core/finance/` — Saf `Decimal` finans motoru (FIFO/WAC, TWR/MWR, FIRE, stopaj) · `src/core/crypto/` — Zero-Knowledge E2EE (`AES-256-GCM`, `Argon2id`, kurtarma zarfı)
- `src/app/` — Next.js App Router sayfaları, API rotaları (`/api/*`) ve Calm Fintech UI · `cron/` — Python 3.12 piyasa/kur/TEFAS veri hattı ve `cron/tests/` Poka-Yoke testleri
- `scripts/` — `kalite_kapisi.ps1`, `gizli_anahtar_tara.py`, `kanca_koruma.py`, `kod_haritasi_uret.py` · `.github/workflows/` — `ci.yml` (CI kilidi) ve `market-prices-cron.yml` (piyasa cron)
