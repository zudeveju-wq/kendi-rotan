# Kendi Rotan — Mimari Anayasa

Bu belge projedeki tüm geliştirme kararlarını bağlayan teknik anayasadır. İhlaller `tests/mimari-kurallar.test.ts` ve `scripts/kalite_kapisi.ps1` tarafından reddedilir.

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
- Veritabanı şemasında tüm parasal tutarlar, adetler ve kurlar **`NUMERIC` / `DECIMAL`** olarak tanımlanır (`FLOAT`, `REAL`, `DOUBLE PRECISION` yasaktır).

## 3. Ağ ve İstemci Güvenliği
- **İstemciden Dış API'ye Doğrudan İstek Yasağı:** Tarayıcı/istemci bileşenleri (`"use client"` veya `src/app/**/components`) harici finans/kur/borsa API'lerine doğrudan `fetch` atamaz. Tüm dış veriler GitHub Actions Cron -> Neon DB -> dahili `/api/*` hattından gelir.
- **Gizli Anahtar Hijyeni:** `.env*`, API anahtarları ve Neon bağlantı dizeleri asla repoya veya istemci paketine (`NEXT_PUBLIC_*`) konmaz.
- **Veri Doğrulama:** Tüm API girdileri ve CSV/Excel içe aktarımları sunucu sınırında şema doğrulamasından geçirilir; SQL sorguları yalnızca parametreli çalıştırılır.

## 4. Dosya Boyutu ve Modülerlik Sınırı (`<= 400` Satır)
- Hiçbir kaynak, test veya betik dosyası **400 satırı aşamaz** (otomatik üretilen `KOD_HARITASI.md` hariç).
- 400 satıra yaklaşan modüller tek sorumluluk ilkesiyle alt modüllere bölünür.

## 5. Kullanıcı Deneyimi ve Etik Kısıtlar
- **Reklam Yasağı:** Hiçbir reklam ağı, sponsorlu kart veya affiliate SDK eklenmez.
- **İzleyici / Telemetri Yasağı:** Google Analytics, Mixpanel, Sentry oturum kaydı veya üçüncü parti izleme pikselleri eklenmez.
- **Native Dialog Yasağı:** `window.alert`, `window.confirm`, `window.prompt` (veya çıplak `alert(...)`, `confirm(...)`, `prompt(...)`) kullanımı yasaktır; geri bildirimler uygulama içi erişilebilir bileşenlerle verilir.
- **Gizlilik Varsayılanı:** Gizlilik Modu (`****`) etkinleştirildiğinde tüm parasal alanlar DOM'da maskeli render edilir.
