# Kendi Rotan — Ürün Gereksinim Belgesi (PRD)

## 1. Vizyon ve $0/ay Maliyet Kuralları
**Kendi Rotan**, bireysel yatırımcıların portföy takibini, nakit akışını ve finansal özgürlük (FIRE) yolculuğunu **$0/ay** sabit altyapı maliyetiyle yönetmesini sağlayan bir Next.js PWA uygulamasıdır.

- **Barındırma ve Çalıştırma:** Next.js App Router (Vercel Hobby ücretsiz katman uyumlu) + PWA.
- **Veritabanı:** Neon Postgres ücretsiz katman (cold-start ve bağlantı havuzu dostu serverless erişim).
- **Zamanlanmış Görevler:** Ücretli cron servisi yok; kur, enflasyon (TÜFE) ve piyasa kapanış verileri **GitHub Actions Cron** üzerinden çekilip Neon DB'ye yazılır.
- **Harici API Bütçesi:** $0/ay. İstemciden dış API'lere doğrudan istek atılmaz; yalnızca ücretsiz/açık veri kaynakları sunucu veya cron tarafında önbelleklenerek kullanılır.

## 2. Anonim Cihaz ve Kurtarma Kodu İlkesi
- E-posta, telefon numarası, şifre veya zorunlu OAuth girişi **yoktur**.
- İlk kullanımda cihazda kriptografik rastgele bir cihaz kimliği (`deviceId`) ve kullanıcıya bir kez gösterilen **Kurtarma Kodu** üretilir.
- Sunucuda yalnızca kurtarma kodunun tek yönlü hash'i saklanır; kullanıcı yeni bir cihazda kurtarma kodunu girerek portföyünü geri yükleyebilir.

## 3. Çekirdek Ürün Özellikleri
1. **Tarihsel USD/TRY Maliyet Takibi:** Her alım işlemi kendi işlem tarihindeki USD/TRY kuruyla kaydedilir; nominal TL kârı ile USD bazlı reel kâr/zarar ve kur etkisi ayrı ayrı raporlanır.
2. **FIRE (%4 Kuralı):** Yıllık harcama hedefinin 25 katı (`yıllık_gider / 0.04`) FIRE hedefi olarak hesaplanır; mevcut net varlık, aylık tasarruf ve beklenen reel getiriye göre ilerleme yüzdesi ve tahmini ulaşım süresi gösterilir.
3. **Gelir-Gider ve Tasarruf Oranı:** Aylık gelir, sabit/değişken giderler ve `(Gelir - Gider) / Gelir` tasarruf oranı (%) takip edilir.
4. **Gizlilik Modu (`****`):** Tek dokunuşla tüm parasal tutarları `****` olarak maskeler (toplu taşıma, ekran paylaşımı ve yan göz koruması); oran ve yüzdeler isteğe bağlı görünür kalabilir.
5. **Temettü Takibi:** Hisse/ETF temettü ödemeleri, yıllık temettü verimi, aylık ortalama pasif gelir projeksiyonu ve FIRE hedefine katkısı izlenir.
6. **BES %30 Devlet Katkısı:** Bireysel Emeklilik katkı payları üzerinden %30 devlet katkısı, yıllık brüt asgari ücret tavanı ve hak ediş oranları hesaplanır.
7. **TÜFE Reel Getiri:** Nominal portföy getirisi, dönemsel TÜFE verileriyle arındırılarak gerçek satın alma gücü değişimi (reel getiri) gösterilir.
8. **CSV / Excel Toplu Aktarım:** Banka ve aracı kurum işlem ekstrelerinin CSV/XLSX formatında içe aktarılması (önizleme + doğrulama) ve portföyün dışa aktarılması desteklenir.
9. **Halka Arz Tavan Hesaplayıcı:** Dağıtım adedi, halka arz fiyatı ve T+1..T+N tavan serisi senaryoları için net kâr, tavan bozma başabaş noktası ve portföy etkisi hesaplanır.

## 4. Faz Planı (Faz 0 – Faz 5)
- **Faz 0 — Anayasa ve Kalite Kapısı:** Git dal disiplini, `PRD.md`, `MIMARI_ANAYASA.md`, `AGENTS.md`, hook korumaları, kod haritası üreticisi, temiz Next.js iskeleti ve mimari kural testleri.
- **Faz 1 — Saf Finans Çekirdeği (`src/core/finance/`):** `decimal.js` tabanlı tarihsel USD/TRY maliyet, FIRE %4, tasarruf oranı, temettü, BES %30, TÜFE reel getiri ve halka arz tavan hesaplama modülleri + kapsamlı birim testler.
- **Faz 2 — Veritabanı ve Anonim Oturum:** Neon Postgres şeması (`NUMERIC` kolonlar), cihaz/kurtarma kodu akışı ve `/api/*` doğrulamalı uç noktalar.
- **Faz 3 — Temel Arayüz ve Gizlilik Modu:** Portföy özeti, işlem girişi, gelir-gider/tasarruf oranı, FIRE göstergesi ve küresel `****` Gizlilik Modu.
- **Faz 4 — İleri Modüller:** Temettü takvimi, BES %30 simülatörü, TÜFE reel getiri grafiği, Halka Arz tavan hesaplayıcı ve CSV/Excel toplu aktarım sihirbazı.
- **Faz 5 — Otomasyon ve PWA Sertleştirme:** GitHub Actions Cron (kur/TÜFE/fiyat güncelleme), offline PWA manifest/service worker, performans ve son güvenlik denetimi.
