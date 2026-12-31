# LESSONS.md — Öğrenilen Dersler

Beklenmedik hatalar önce **teste** çevrilir; çevrilemiyorsa buraya yazılır. Arşiv: `.work/arsiv/2026-12-28/LESSONS-eski.md`.

## Tekrarlama

| Hata türü | Sayaç | Ne zaman oku | Kural | Otomatik kontrol |
|---|---:|---|---|---|
| Bekleme sonrası, yazmadan önce yeniden denetim yok | 5 | Bekleme içeren yazma veya geri yükleme yolu | Bekleme içeren her yazma, yazmadan hemen önce durumu yeniden denetler; sayaç ve durum ilk beklemeden önce alınır, yazmadan hemen önce karşılaştırılır (koruma için eklenen bekleme de yarış penceresidir) | `tests/bekleme-noktasi-benimseme.test.ts` |
| Kural bütün yollara yazılmadı | 8 | Çoklu giriş, nakit akışı, özel kategori veya durum geçişi | Yollar kod aramasıyla çıkarılır; 3+ yol varsa tek kapı ve mimari kilit (ör. özel kategori adı her ekranda `cashflowCategoryLabel` ile çözülür) | `tests/surum-algilama-ek2-drive-ve-yollar.test.ts` |
| Test yanlış nedenle geçiyor | 7 | Yeni birim, entegrasyon veya E2E testi yazarken | Test üretim girişini çağırır; beklenen değer sınanan koddan türetilmez; kontrollü hata üretim satırını bozar; E2E kalıcılık testinde `addInitScript` kullanılmaz (her yenilemede yeniden çalışıp sahte yeşil verir) | — |
| Test makine hızına veya ortama bağlı | 3 | Zamanlayıcı, tarih, Argon2id veya CI paralelliği içeren test | Sabit süre yerine koşul beklenir; gerçek kripto bekleyen test işlemin bittiği koşulu bekler; test makinenin saatine, dalına, hızına bağlı olmaz; birden çok gerçek Argon2id türeten test `15_000` ms alır, genel süre artırılmaz, kripto zayıflatılmaz | `tests/test-saat-determinizmi.test.ts` |
| Playwright `page.route` aktif SW'de isteği kaçırıyor | 1 | Sentetik API yanıtlı E2E testi | İzole E2E bloğunda `test.use({ serviceWorkers: "block" })` kullan; portal için `body > div > [data-testid="..."]` bekle | — |
| El ile yazılmış CSS yardımcı sınıfı eksik (`globals.css`) | 2 | Yeni yerleşim, grid veya boyut sınıfı eklerken | Tailwind derlemesi yok; yeni sınıf `globals.css`'de tanımlanır, grafik kabında `kr-chart-host` korunur | `tests/css-sinif-tanimi.test.ts` |
| `happy-dom` zamanlayıcı ve Fetch başlık sınırı | 1 | `happy-dom` form veya `/api/*` testi | BES form zamanlayıcısı (350 ms) `afterEach` içinde boşalana kadar beklenir (400 ms), sonra kökler `unmount` edilir; asenkron kripto ayrı `act`+`vi.waitFor` bekler; API testinde `node` veya `makeSameOriginNextRequest` kullanılır | — |
| Sahte DB ile FK/kısıt kör noktası | 1 | SQL/şema ve DB yazma testi | Sahte yürütücü gerçek FK/kısıtları atlar; kısıt ihlali (ör. 23503) ayrıca sınanır | — |

## İşe Yarayan

| Yöntem | Ne zaman | Kanıt |
|---|---|---|
| İki farklı model ailesiyle inceleme | Yüksek/Kritik görev ve bağımsız inceleme | `KR-KARMASIKLIK-01`, `KR-DRIVE-FARK-01` |
| Tek çıkış kapısı | 3+ yazma veya hesaplama yolu olduğunda | `monthCashflowLedger.ts` (`KR-FIN-AY-01`) |
| Kontrollü hata | Kritik mantık ve test güvenilirliği doğrulaması | `KR-KARMASIKLIK-01-EK3` (12 tür tek tek bozuldu) |
| Tam kapının gerilemeyi yakalaması | PR öncesi yerel tam doğrulama | `KR-DRIVE-DEVAM-01`, `scripts/kalite_kapisi.ps1` |
| Aynı parçada ikinci yamada yöntemi sorgulamak | Aynı dosyada 2+ düzeltme gerektiğinde | `KR-KARMASIKLIK-01`, `.work/BAS_MIMAR_REHBERI.md` §4 |
| Süreyi hesapla değil dış sınırla sağlamak | Zamanlanmış görev ve dış API sözleşmesi | `timeout-minutes: 3` (`market-prices-cron.yml`) |
