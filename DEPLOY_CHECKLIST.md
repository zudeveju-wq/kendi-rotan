# Kendi Rotan — $0/ay Canlıya Alma Kontrol Listesi

Bu rehber, Kendi Rotan uygulamasını $0/ay maliyet hedefiyle canlıya almak için gereken minimum adımları özetler.

## 1. Neon Serverless Postgres Şemasını Uygulama
1. Neon üzerinde ücretsiz (`$0/ay`) bir proje oluşturun ve `DATABASE_URL` bağlantı dizesini alın.
2. `src/core/db/schema.sql` dosyasını Neon SQL Editor veya `psql "$DATABASE_URL" -f src/core/db/schema.sql` ile çalıştırın.
3. `assets`, `fx_rates`, `cpi_rates` ve `encrypted_vault_records` tablolarının oluştuğunu doğrulayın.

## 2. Vercel Ortam Değişkenlerini Ekleme
1. Vercel projesinde **Settings → Environment Variables** bölümünü açın.
2. Şu değişkenleri tanımlayın (Production & Preview):
   - `DATABASE_URL`: Neon Postgres bağlantı dizesi (yalnızca sunucu tarafı)
   - `NEXT_PUBLIC_DONATION_URL`: Geçerli `https://` gönüllü destek sayfası adresi (opsiyonel; boş bırakılırsa güvenli durum metni gösterilir)
   - `TWA_PACKAGE_NAME`: Android paket adı (ör. `com.kendirotan.app`, TWA yoksa boş bırakılabilir)
   - `TWA_SHA256_FINGERPRINTS`: Play Store / imza anahtarı SHA-256 parmak izleri (virgülle ayrılmış)
3. Deploy sonrası `GET /api/health` ucunun `"db": "connected"` ve `"status": "ok"` döndüğünü doğrulayın.

## 3. GitHub Actions Fiyat Cron Secret Ekleme
1. GitHub deposunda **Settings → Secrets and variables → Actions** bölümüne gidin.
2. `DATABASE_URL` adlı Repository Secret ekleyin.
3. **Actions → Kendi Rotan Market Prices Cron → Run workflow** (`workflow_dispatch`) ile manuel ilk senkronizasyonu test edin.
4. İş akışı hafta içi piyasa saatlerinde saatlik ve TCMB/TEFAS kapanışında otomatik çalışır; hafta sonu gereksiz kota tüketmez.

## 4. Android TWA (Bubblewrap) Parmak İzi Güncelleme
1. Bubblewrap ile TWA paketini (`twa-manifest.json`) oluşturduktan sonra imzalama keystore SHA-256 parmak izini alın (Play App Signing kullanıyorsanız Play Console'daki App Signing SHA-256 değerini de ekleyin).
2. `TWA_PACKAGE_NAME` ve `TWA_SHA256_FINGERPRINTS` (gerekirse virgülle birden fazla) değişkenlerini Vercel ortam değişkenlerine girip yeniden yayınlayın.
3. `https://<alan-adiniz>/.well-known/assetlinks.json` adresinin HTTP 200 ve doğru `package_name` + `sha256_cert_fingerprints` dizisi döndüğünü doğrulayın.
