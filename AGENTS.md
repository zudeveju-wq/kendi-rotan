# AGENTS.md — Kendi Rotan Çalışma Rehberi ve Proje Haritası

Kendi Rotan; Next.js PWA + Android TWA tek kod tabanlı, Zero-Knowledge E2EE, reklamsız/ücretsiz, $0 veri mimarili kişisel finans ve FIRE uygulamasıdır.

## Referans Belgeleri (Tek Doğru Kaynak)
- **Mimari Anayasa (bağlayıcı kurallar):** `MIMARI_ANAYASA.md`
- **Ürün Gereksinimleri ve Kapsam:** `PRD.md`
- **Tasarım Sistemi ve Calm Fintech İlkeleri:** `DESIGN.md`
- **Otomatik Kod Haritası:** `KOD_HARITASI.md`
- **Öğrenilmiş Dersler ve Tuzak Kayıtları:** `LESSONS.md`

## Temel Komutlar
- Bağımlılık kurulumu: `npm install` (CI ortamında `npm ci`)
- Geliştirme sunucusu: `npm run dev`
- TypeScript ve Lint: `npm run typecheck` ve `npm run lint`
- Tüm birim/mimari testler: `npm test` (tekil test: `npm test -- tests/mimari-kurallar.test.ts`)
- Cron Python testleri: `$env:PYTHONPATH="."; python -m pytest cron/tests`
- Gizli anahtar taraması: `python scripts/gizli_anahtar_tara.py`
- Kod haritası güncelleme: `python scripts/kod_haritasi_uret.py`
- Bağımlılık güvenlik denetimi: `npm audit --omit=dev --audit-level=high` ve `pip-audit`
- Tam kalite kapısı (iş bitiminde tek komut): `.\scripts\kalite_kapisi.ps1`

## Mimari Sınırlar (Özet — Detay: `MIMARI_ANAYASA.md`)
1. **Saf Finans Çekirdeği (`src/core/finance/`):** Yalnızca saf TypeScript. React, Next, DB istemcisi, `fetch`/`window`/`localStorage`, `Math.random()` veya doğrudan `Date.now()` kullanımı yasaktır.
2. **Parasal Hassasiyet:** Para, lot, kur ve yüzde hesaplarında `number` yasaktır; `src/core/finance/` içinde yalnızca `Decimal` (`decimal.js`), veritabanında `NUMERIC` / `DECIMAL` kullanılır.
3. **Zero-Knowledge E2EE & Mahremiyet:** Portföy, işlem, gelir-gider ve FIRE verileri cihazda `AES-256-GCM` + `Argon2id` ile şifrelenir; Neon'da yalnızca ciphertext ve şifresiz metadata tutulur. Banka şifresi veya screen scraping yasaktır.
4. **$0 Veri Mimarisi ve Poka-Yoke:** İstemci dış REST API'lere doğrudan `fetch` atamaz; piyasa fiyatları GitHub Actions Cron -> Neon DB -> dahili `/api/*` hattından gelir. Sıfır/`NaN`/zaman aşımı yanıtlar geçerli fiyatı ezmez (`stale_since`). Canlı kripto WebSocket koptuğunda Neon önbelleğine düşer.
5. **Etik ve UX Kısıtları:** Paywall, abonelik, reklam SDK'sı, üçüncü parti izleyici/telemetri ve `alert()`/`confirm()`/`prompt()` yasaktır. Grafikler TradingView `lightweight-charts` ile çizilir; Gizlilik Modu (`****`) tüm parasal DOM alanlarını maskeler.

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

## Katman Haritası (Hızlı Bakış)
- `src/core/finance/` — Saf `Decimal` finans motoru (FIFO/WAC, TWR/MWR, FIRE, stopaj)
- `src/core/crypto/` — Zero-Knowledge E2EE (`AES-256-GCM`, `Argon2id`, kurtarma zarfı)
- `src/app/` — Next.js App Router sayfaları, API rotaları (`/api/*`) ve Calm Fintech UI
- `cron/` — Python 3.12 piyasa/kur/TEFAS veri hattı ve `cron/tests/` Poka-Yoke testleri
- `scripts/` — `kalite_kapisi.ps1`, `gizli_anahtar_tara.py`, `kanca_koruma.py`, `kod_haritasi_uret.py`
- `.github/workflows/` — `ci.yml` (CI kilidi) ve `market-prices-cron.yml` (piyasa cron)
