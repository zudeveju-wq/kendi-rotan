# LESSONS.md — Öğrenilen Dersler

Bu dosya geliştirme sırasında karşılaşılan tuzakları, kök nedenleri ve kalıcı önlemleri kaydetmek için kullanılır.

- **[2026-12-28]** Haftalık canlı dış API sözleşme kontrolü geçici hatalarda (`429`, ağ hatası, açılış anı boş `range=1d` mumu) üç kez üst üste kırmızı olup ardından gelen fiyat adımını atlattı (`KR-CRON-SOZLESME-01`). Çözüm: Fiyat adımı kontrolden önce koşar (kontrol `continue-on-error` olmadan ve fiyat adımı düşse de çalışır); kontrol `_is_retryable_exception` ile geçici hatalarda artan beklemeyle en çok 3 kez dener, biçim/kalıcı hatada yeniden denemez ve Yahoo kontrolü `range=5d` kullanır.
- **[2026-12-27]** Windows'ta `cp1254` varsayılan kodlamasıyla çalışan kanca (`scripts/kanca_koruma.py`), UTF-8 Türkçe harf/emoji girdisinde `UnicodeDecodeError` ile çöküp atlanır; bozuk JSON'da `allow` dönmek de fail-open açığı yaratır (`KR-KARMASIKLIK-01`). Çözüm: `sys.stdin.buffer`/`sys.stdout.buffer` ile UTF-8 bayt I/O, her hatada çıkış 0 + `deny`, satır uyarısında `overwriteResult` (`cron/tests/test_kanca_koruma.py`).

- **[2026-12-20]** Şifreli/base64 metinde kısa alfasayısal işaretçi (`"VOO"` gibi) base64 alfabesiyle rastgele eşleşip CI kırar (`KR-TEST-VOO-01`, `CI-VOO-FLAKY`). Çözüm: Base64'te bulunamayacak karakterler içeren uzun işaretçi (`"Vanguard S&P 500 ETF"`) hem serileşmiş zarfta hem de `ciphertext` çözülmüş UTF-8 baytlarında aranır; kısa işaretçi ise sınırlarında base64 karakteri olmamasıyla (`/(?<![A-Za-z0-9+/=])VOO(?![A-Za-z0-9+/=])/`) aranır (`KR-TEST-VOO-01-EK1`).
- **[2026-12-20]** E2E kapıda koşmayınca arayüz değişikliğinde sessizce çürür (`KR-E2E-BAKIM-01`). Çözüm: `scripts/kalite_kapisi.ps1` `npm run build` sonrası açık `npm run dev` denetimiyle `npx playwright test` koşar; yerel koşularda `maxFailures: 5` erken durur, arayüzde karşılığı kalmayan specler silinmeden `playwright.config.ts` `testIgnore` ile gerekçeli karantinaya alınır.
- **[2026-12-20]** SW'de önbelleğe alınamaz (`no-store`) gezinme yanıtını `isCacheableResponse` ile reddedip önbellekteki eski `/` kabuğunu döndürmek, sağlam 200 ağ yanıtını atarak cihazı SW'nin kurulduğu sürümde dondurur (K-2, K-5; `KR-PWA-MOBIL-01`). Çözüm: `handleNavigateRequest` `status < 500` olan tüm ağ yanıtlarını önbelleğe yazmadan doğrudan döndürür; önbellek yalnız ağ hatası, zaman aşımı veya 5xx'te devreye girer ve `install` yalnız `/` için zorunludur.
- **[2026-12-20]** PWA `registration.update()` yalnızca `sw.js` baytları değiştiğinde yeni çalışan kurar; sürüm yalnız `?v=` sorgu parametresinde kaldığında tek eski sekme yeni yayını hiç fark etmez (K-1). Ayrıca `sessionStorage` yenileme bayrakları `"1"` gibi sabit değerle tutulursa sekme ömrü boyunca ikinci yayında yenileme yapmaz (K-3). Çözüm: `/api/version` (`no-store`) + ortak `kr_latest_build_v1` kaydı + derleme kimliğine bağlı yenileme bayrakları (`KR-PWA-SURUM-01`).
- **[2026-12-19]** Dış kayıt benimsenince bekleyen sorular ve Geri al sıfırlanır; kilitliyken elle Drive yedeği ve dosya dışa aktarma da fail-closed engellenir (`KR-FIN-AY-01-EK6`).
- **[2026-12-19]** Okuyamayacağını yazma: yazmadan önce geri okuma (`writeStoredAppState` içinde `parseStoredAppState` doğrulaması) ve kilit iletimi tüm tüketicilere (`storageProtectionLocked` Drive kancalarına ve tüm `canAutoPushState` çağrılarına iletilir; demo temizleme kilidi aşmaz) (`KR-FIN-AY-01-EK5`).
- **[2026-12-19]** Okunamayan yerel kayıt, gerçek veri yok sayılmaz; doğrulama genişletilince yazma koruması ve Drive otomatik gönderimi birlikte incelenir (`KR-FIN-AY-01-EK4`).
- **[2026-12-18]** Uzun maddeye gömülü, ölçülemez ("uzayan sohbet") süreç kuralları ajanlar tarafından tekrar atlandı; kritik kapanış kuralları olay tetikli ayrı başlık altında yazılmalıdır (`KR-DOC-01`).
- **[2026-12-18]** Özel kategori etiketi her yerde `cashflowCategoryLabel(category, customCategories)` ile çözülmelidir; doğrudan `CATEGORY_LABELS[category]` kullanımı Son İşlemler gibi kartlarda iç kimliği (`cat_*`) sızdırır (`KR03-A-02C`).

### [2026-12-17] Playwright E2E sunucusu `exit 1` ile kapanıyor: üretim derlemesi yok [PROJE İÇ KANITI]
- **Bağlam** — Aynı gün kullanıcı doğrulamasında 4/4 geçen `e2e/geciken-fiyat-degerleme.spec.ts`, aynı commit (`fbc054a`) ile yeniden çalıştırılınca `Next.js E2E sunucusu erken kapandı (exit 1)` verdi.
- **Kök neden** — `e2e/playwrightServerLifecycle.ts` sunucuyu `next start` ile açar ve bu komut üretim derlemesi ister. Arada çalışan `npm run dev` `.next` klasörünü geliştirme çıktısıyla yeniden yazdı; `.next/BUILD_ID` kalmadı. Süreç `stdio: "ignore"` ile açıldığı için Next.js'in derleme bulunamadı mesajı görünmedi. Ürün veya test hatası değildir.
- **Kalıcı önlem** — E2E öncesi açık `npm run dev` kapatılır, `npm run build` çalıştırılır (`AGENTS.md` Temel Komutlar). Açık teknik borç: `globalSetup` içinde `.next/BUILD_ID` ön kontrolü ve sunucu stderr özetinin hata mesajına eklenmesi (ayrı uygulama görevi).

### [2026-12-15] Playwright `page.route` aktif Service Worker (`sw.js`) sonrası `/api/market-prices` isteğini kaçırıyor [PROJE İÇ KANITI]
- **Bağlam** — `e2e/kr03-ozet-ve-gezinme.spec.ts` Test 2'de `refresh-market-prices-button` tıklandığında `page.route("**/api/market-prices**")` yeni katalog isteğini yakalayamadı (`callsBeforeClick: 2, afterCalls: 2`).
- **Kök neden** — İlk yükleme sonrasında `public/sw.js` etkinleşir; Playwright'ta varsayılan bağlamda `page.route` Service Worker arkasından geçen `fetch` çağrılarını kesmez.
- **Kalıcı önlem** — Sentetik API yanıtlarıyla kullanıcı sonucunu doğrulayan izole E2E test bloğunda `test.use({ serviceWorkers: "block" })` kullanılarak tüm `GET /api/market-prices` katalog isteklerinin deterministik yakalanması sağlandı (`callsBeforeClick: 3 -> afterCalls: 5`, `1.250.000,00 TL -> 1.290.000,00 TL`).

### [2026-12-15] Playwright `addInitScript` ile F5 kalıcılık testinin yanıltıcı yeşil vermesi [PROJE İÇ KANITI]
- **Bağlam** — `e2e/kr03-ozet-ve-gezinme.spec.ts` Test 3 ilk sürümde `page.addInitScript(() => localStorage.setItem("kendi_rotan_privacy", "1"))` ile gizlilik F5 kalıcılığını denetledi.
- **Kök neden** — `addInitScript` her navigasyon ve `page.reload()` öncesinde tekrar çalışarak `localStorage` anahtarını yeniden enjekte eder; bu nedenle uygulama yazma kodu bozulsa bile test yanlış pozitif (yeşil) verir.
- **Kalıcı önlem** — F5 kalıcılık testleri temiz profilde başlar, gerçek UI düğmesiyle (`privacy-toggle-button`) durumu değiştirir, hiçbir ayarı yeniden enjekte etmeden F5 yapar, ardından kapatıp tekrar F5 ile doğrular. Bellekte `kendi_rotan_privacy` yazması no-op yapılarak testin bu hatada kaldığı (`attr: null`, `persisted: false`) kanıtlandı.

### [2026-12-15] GitHub Actions'ta çoklu gerçek Argon2id Drive/Kasa testleri 5000ms sınırını aştı [PROJE İÇ KANITI]
- **Bağlam** — GitHub Actions CI (`Run 49561972151` ve `Run 49563875184`, `ubuntu-latest`) koşularında `tests/drive-geri-alma-ve-yeniden-yedekleme.test.ts:147` (`şifreli × otomatik/elle`) ve `tests/drive-geri-alma-otomatik-gonderim.test.ts:214` (`şifreli`, 5262 ms) senaryoları `Test timed out in 5000ms` ile kırıldı.
- **Kök neden** — Çoklu gerçek Argon2id türetimleri (4–8 türetim) + 420–960 ms beklemeler yerelde paralel yükte 1,0–3,8 s sürerken paylaşımlı Linux CI worker paralelliğinde (~2–2,5×) 5000 ms varsayılan Vitest sınırını aşıyor (`localhost:3000 ECONNREFUSED` ilgisiz diğer `happy-dom` testlerinden geliyor).
- **Kalıcı önlem** — Global timeout artırılmadan ve gerçek kripto zayıflatılmadan yalnızca ölçümle kanıtlanan yüksek maliyetli çoklu-Argon2id testlerine (`drive-geri-alma-ve-yeniden-yedekleme`, `drive-geri-alma-otomatik-gonderim`, `drive-ve-dosya-yedekleme-arayuzu`, `zk-e2ee-cekirdek`, `kasa-zarfi-v2-kripto`) `15_000` ms test-özel timeout uygulandı; standart senaryolar 5000 ms'de kaldı.

### [2026-12-15] Playwright Windows `webServer` kapanış takılması ve portal yarışı [PROJE İÇ KANITI]
- **Bağlam** — `npx playwright test` (4/4 geçtiği halde) Windows kısıtlı ortamda 120s'de takılıyordu; ayrıca `BottomSheetShell` açılırken ilk render ile portal geçişi arasında `scrollIntoViewIfNeeded` DOM'dan kopuyordu.
- **Kök neden** — Playwright `webServer` Windows'ta `gracefulShutdown` desteklemez ve `taskkill /pid <PID> /T /F` çağırır; kısıtlı Windows oturumunda `taskkill` `exit 1` verince sunucu açık kalır. `BottomSheetShell` ilk renderda `<main>` içinde, `useEffect` sonrasında `document.body` portalında çizilir.
- **Kalıcı önlem** — `e2e/playwrightServerLifecycle.ts` (`globalSetup` + teardown) `next start` sürecini doğrudan `child.kill("SIGTERM")` ile temiz kapatır (`exit 0`, ~20s). E2E testleri portala yerleşmiş `body > div > [data-testid="..."]` seçicisini bekler.

### [2026-12-14] Aylık giderin iki kez sayılması [PROJE İÇ KANITI]
- **Bağlam** — R1 Playwright kayıtlarında tek 123,45 TL gider için Bütçe 246,90 TL gösterdi. Mobil test geçti.
- **Kök neden** — Manuel kayıt ve şablon farklı kimlikler üretti. Depodaki kayıt sayısı görünür toplamın doğruluğunu göstermedi.
- **Kalıcı önlem** — PRD.md §4 ve MIMARI_ANAYASA.md §2 uyarınca ilk oluşum bağını koru. Gider ve net tutarın tamamını işareti ve kuruşuyla doğrula. Alt dize kontrolünde 10,00 değeri de 0,00 beklentisini karşılayabilir. Düzenleme, silme, geri alma, yenileme ve sonraki ayı ayrı sına.

## Kayıt Şablonu
```markdown
### [YYYY-AA-GG] Kısa Başlık
- **Bağlam:** Hangi dosya veya işlem sırasında yaşandı?
- **Kök Neden:** Sorun neden oluştu?
- **Kalıcı Önlem:** Tekrarını önlemek için eklenen kural, test veya betik.
```

---

### [2026-12-03] Next.js `next-env.d.ts` ESLint Triple-Slash Hatası
- **Bağlam:** `.\scripts\kalite_kapisi.ps1` içindeki `npm run lint` (`eslint .`) adımı sırasında.
- **Kök Neden:** Next.js 15'in otomatik ürettiği `next-env.d.ts` dosyası `/// <reference path="./.next/types/routes.d.ts" />` içeriyor ve `@typescript-eslint/triple-slash-reference` kuralına takılıyordu.
- **Kalıcı Önlem:** `eslint.config.mjs` içindeki `ignores` listesine `"next-env.d.ts"` eklendi.

### [2026-12-04] Anonim cihaz FK (23503) ve sahte DB kör noktası
- **Bağlam:** İlk `POST /api/vault` çağrısında `encrypted_vault_records.device_id` → `devices(id) ON DELETE CASCADE` ihlali HTTP 500 döndürdü.
- **Kök Neden:** Canlı Neon FK'sı varken sahte `SqlExecutor` parent satır olmadan INSERT'i kabul ettiği için `devices` kaydı hiç açılmıyordu.
- **Kalıcı Önlem:** `ensureAnonymousDevice` kasa INSERT'inden hemen önce ayrı sorguda `zk-device:<uuid>` yer tutucusuyla idempotent upsert yapar; sürüm çakışmasında (409) yazmaz. Regresyon testi, cihaz satırı yokken kasa INSERT'ini 23503 ile reddeder.

### [2026-12-04] TypeScript `tsc --noEmit` Üst Dizin `@types` Sızıntısı
- **Bağlam:** `.\scripts\kalite_kapisi.ps1` içindeki `2/5 TypeScript Kontrolu (tsc)` adımı sırasında.
- **Kök Neden:** `tsconfig.json` içinde `typeRoots` belirtilmediği için `tsc` çalışma dizininin dışındaki üst klasörlerdeki (`C:/Users/<user>/node_modules/@types`) ilgisiz tip kütüphanelerini de tarayarak `TS6053` hatası veriyordu.
- **Kalıcı Önlem:** `tsconfig.json` dosyasına `"typeRoots": ["./node_modules/@types"]` eklenerek tip çözümlemesi proje içine izole edildi.

### [2026-12-05] El ile yazılmış yardımcı sınıflar yerleşimi bozuyor
- **Bağlam:** Donut merkez etiketi halka altına taşıyor, `lightweight-charts` dar ekranda yatay taşıyordu.
- **Kök Neden:** `globals.css` Tailwind derlemesi değil; `relative` / `absolute` / `sticky` tanımlı değildi. Grafik kabına piksel `width` yazılınca `ResizeObserver` kendi kutusunu izlediği için daralmıyordu.
- **Kalıcı Önlem:** Eksik konum sınıfları ve `kr-chart-host` (`width: 100% !important`) eklendi; gözlemci `contentRect.width` ile `chart.resize` çağırıyor.

### [2026-12-11] `grid-cols-3` sınıfı mobilde 3 kolon üretmiyordu
- **Bağlam:** Yeni İşlem Ekle sekme çubuğu `grid grid-cols-3` taşıyordu; 390px genişlikte sekmeler alt alta düşüyordu.
- **Kök Neden:** `globals.css` elle yazılmış yardımcı sınıflar kullanır. `.grid-cols-3` yalnız `sm:` ve `md:` kırılımlarında vardı; taban kural yoktu. Lejant `h-0.5` / `w-4` de tanımsız olduğu için renk çubukları sıfır boyutluydu.
- **Kalıcı Önlem:** Taban `.grid-cols-3`, `.sm\:text-sm`, `.h-\[3px\]` ve `.w-4` eklendi. Benchmark lejantı SVG `fill`/`stroke` ile çiziliyor.

### [2026-12-11] BES form zamanlayıcısı happy-dom kapanınca `window` arıyor
- **Bağlam:** `npm test` sonunda `tests/bes-devlet-katkisi-ve-anapara.test.ts` yeşil görünürken Vitest unhandled `ReferenceError: window is not defined` ile çıkış kodu 1 veriyordu.
- **Kök Neden:** Devlet katkısı / açılış formları kayıttan 350 ms sonra `setSubmitting(false)` çağırıyor. Test ortamı bu süre dolmadan kapanınca React zamanlayıcısı silinmiş `window` üzerinde çalışıyor.
- **Kalıcı Önlem:** İlgili test `afterEach` içinde 400 ms bekleyip kökleri `unmount` ediyor; zamanlayıcı ortam ayaktayken boşalıyor. Tam paket yükünde Drive popup kapanış bandı 25 ms içinde çizilmeyebildiği için aynı iddia `vi.waitFor` ile bekleniyor.

### [2026-12-08] Otomatik E2EE pull testi Linux CI'da `onPulled` 0
- **Bağlam:** `tests/faz16a-otomatik-e2ee-senkron.test.ts` açılış pull iddiası (`serverVersion > localVersion`).
- **Kök Neden:** `act` yalnızca mikro görevleri boşaltır. `decryptWithKey` tamamlanması Linux runner'da makrotask olduğu için tek `Promise.resolve()` fetch'ten sonra, `onPulled` öncesinde biter. `vi.waitFor` aynı `act` callback'inin içindeyse efekt henüz flush olmadığı için sayaç 0 kalır.
- **Kalıcı Önlem:** Render `act`'i bittikten sonra ayrı `act` içinde `vi.waitFor` ile fetch sayısı ve `onPulled` beklenir.

### [2026-12-12] `happy-dom` ortamında `Origin` ve `Sec-Fetch-Site` başlıkları düşüyor
- **Bağlam:** Fail-closed `originGuard` sonrası `happy-dom` ortamındaki `NextRequest` / `Request` tabanlı sunucu API testleri.
- **Kök Neden:** `happy-dom` tarayıcı Fetch Spec'indeki forbidden request headers kuralını uygulayarak `Origin`, `Referer` ve `Sec-Fetch-*` başlıklarını `Request` yapıcısında sessizce düşürür.
- **Kalıcı Önlem:** `happy-dom` içinden sunucu rota handler'ı çağrılırken gelen HTTP başlıklarını `req.headers.get` üzerinde koruyan `makeSameOriginNextRequest` / `makeIncomingNextRequest` yardımcısı kullanılır veya saf Node test ortamı seçilir.

### [2026-12-16] Geciken piyasa yanıtında kuruşa yuvarlanmış toplamı yeniden ölçekleme tuzağı (`QA-16-AFT-R1`)
- **Bağlam:** 1 pay AFT (`0,79442 TL` → `0,79 TL`) yenilemesi havadayken `+499` pay eklenmesi ve `refreshLockRef` kilidinin yeni yenileme çağrılarını düşürmesi.
- **Kök Neden:** `mergePricedHolding` adet değiştiğinde kuruşa yuvarlanmış `priced.marketValueTry` toplamını (`0.79 / 1 * 500 = 395.00`) ölçekliyor ve yeni `priceAsOf` basarak hatalı değeri geçerli piyasa fiyatı gibi kalıcılaştırıyordu.
- **Kalıcı Önlem:** `marketPriceMerge.ts` yalnızca ham `MarketPriceQuote` + aynı yanıtın kuruyla `computeHoldingMarketValueTry` üzerinden `Decimal` değerleme yapar ve yalnız sonda `ROUND_HALF_UP` yuvarlar; ham bağlam yoksa adet değişiminde eski toplamı ölçeklemez. `useMarketPriceRefresh.ts` tek uçuşlu kilidi korurken bekleyen yenileme hedeflerini sonlu gruplar ve güvenli asenkron devamla birleştirir; geçici işlem tahminleri `priceAsOf: null` ile ayrılırken bellek içi onaylı tarih tabanı (`minPriceAsOfMs`) eski/tarihsiz yanıtları reddeder ve yalnızca kabul edilen kimlikleri kuyruktan düşer.

### [2026-12-17] Sabit tarihli piyasa testleri saat sabitlemeden yazılmaz
- **Belirti:** 16.12.2026 tarihli sabit TEFAS/FUND fiyatları kullanan piyasa testleri 16.12'de 23/23 geçerken ertesi hafta içi gün (17.12.2026) gerçek sistem saatiyle 20/23'e düştü (`raceFetchCount` 2≠1, 5000 ms zaman aşımı ve zincirleme `store` undefined).
- **Kök Neden:** `marketPriceSync.ts` içindeki `isMatchedQuoteStale` hafta içi bir günde fiyatın İstanbul günü bugünden farklıysa fon fiyatını bayat sayıp ek lookup isteği gönderir; testler `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime(...)` kullanmadığı için sistem takvimi değişince belirsizleşti.
- **Kalıcı Önlem:** Sabit ISO `priceAsOf` ile `refreshMarketPrices` veya `syncMarketPricesFromApi` çağıran tüm piyasa testleri yalnızca `Date` saatini `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime(...)` (Playwright'ta `page.clock.setFixedTime`) ile sabitler. `tests/test-saat-determinizmi.test.ts` mimari koruma testi bu kuralı ihlal eden yeni test dosyalarını dosya adıyla birlikte otomatik reddeder.

### [2026-12-18] Aylık nakit akışında sessiz toleranslı eşleştirme tuzağı (`KR-FIN-AY-01` / QA-16 F05)
- **Belirti:** Özet hero aylık net değeri ile Bütçe aylık net değeri farklı çıkıyordu; sonraki aylarda tutarı bir şablona ±1 TL yakın (ör. 100,50 vs 100,00) veya eş tutarlı bağımsız kayıtlar Özet tarafında sessizce yutuluyordu.
- **Kök Neden:** `activeMonthCashflowSummary.ts` içinde bağsız şablonlar için ±1,00 TL toleranslı ve not/kategori bazlı bulanık eşleştirme uygulanırken Bütçe (`mergeManualAndRecurringCashflows`) ve FIRE (`derivePortfolioMetrics`) farklı hesap yollarını kullanıyordu.
- **Kalıcı Önlem:** Özet, Bütçe, Son işlemler, grafik ve FIRE katkısı tek yetkili `src/core/finance/monthCashflowLedger.ts` (`buildMonthCashflowEntries` / `summarizeMonthCashflow` / `buildMonthlyCashflowWindowSummaries`) üzerinden hesaplanır. Sessiz toleranslı veya sonraki ayda tahmini eşleştirme yasaktır; ilk kayıt bağı (`firstOccurrenceCashflowId`) olmayan tekrarlarda başlangıç ayı (`M === startMonth`) eşleşmesi yalnız tam imza (tür, kategori, para birimi, Decimal tutar, not=başlık, `isRecurring === true`) ve aynı imzalı grupta şablon ve aday sayısı eşitliği sağlandığında uygulanır. Bileşik imza anahtarları ayraçla (`|`) birleştirilmez, çakışma önlemek için `JSON.stringify([...])` kullanılır. Yedek/yerel yükleme alanlarında `Boolean(...)` gevşek dönüşümü (`"false"` → `true`) yasaktır; boolean alanlar fail-closed (`typeof === "boolean"`) doğrulanır ve çekirdekte yalnız `=== true` kabul edilir. Otomatik şablon oluşumlarına ayrılan `rec:` kimlik öneki manuel kayıtlarda fail-closed reddedilir ve defterde otomatik oluşumlar manuel kimlik kümesiyle değil yalnız ilgili ay içinde tekilleştirilir.

## 19.12.2026 — Onay ve Asenkron Yazma Akışlarında Benimseme Sinyali (KR-FIN-AY-02)
- **Ders:** Önizleme onayı, açık düzenleme formu veya asenkron yedekleme/geri yükleme akışı başladığı andaki benimseme sinyali (`externalAdoptionSignal`) değerini taşımalı ve onay/yazma anında yeniden denetlemelidir; başka sekmeden veri benimsenmişse yazma iptal edilir ve açık önizleme/formlar kaydetmeden kapanır. Bekleme içeren kaydetme yolu, sayacı eylem başında alır ve yazmadan hemen önce yeniden denetler; form kapanması yeterli değildir. `onRestore(...) === false` (kota hatası) dönüşü her geri yükleme yolunda denetlenir; başarısız geri yüklemede Drive eşitleme meta bilgisi (`dirtyAt`, `lastKnownRemoteFileId`) değiştirilmez. Kimliği kırpılan (`.trim()`) tüm koleksiyonlarda kırpılınca çakışan farklı ham kimlikler fail-closed reddedilir. Sayfa yeniden yüklenen akışta bellek sayacı sıfırlanır; yönlendirme öncesi anlamsal parmak izi saklanır ve dönüşte karşılaştırılır. Koruma için eklenen her yeni bekleme de bir yarış penceresidir: sayaç ve durum ilk beklemeden önce alınır; imza dahil etme değil çıkarma listesiyle kurulur.
- **20.12.2026 (KR-PWA-SURUM-01-EK2):** Envanter form değil yol düzeyinde (`on…` → `store.*` / `actions.*`) çıkarılır; doğrudan `store.*` geçişleri merkezî geri bildirim kapısını atlar.
