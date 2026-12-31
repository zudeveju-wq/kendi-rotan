# DESIGN.md — Kendi Rotan Calm Fintech Tasarım Sistemi (V2.2)

> **Standart:** `google-labs-code/design.md` uyumlu, tek doğruluk kaynağı (SSOT) tasarım sözleşmesi.  
> **Felsefe:** **Calm Fintech** — finansal kaygıyı azaltan, düşük göz yorgunluğu sunan, reklam/paywall/neon/kumarhane efektlerinden arındırılmış sade, güvenilir ve erişilebilir arayüz.

---

## 1. Renk Paleti ve Yüzey Tokenları (OLED Koyu & Yüksek Okunabilirlikli Açık)

Tüm yüzey, metin ve vurgu renkleri semantik CSS değişkenleridir. Bileşenler ham `#000` / `#FFF` veya neon hex taşımaz; `--kr-*` adları bu token'lara takma addır.

| Token | Koyu OLED (`data-theme="dark"`) | Açık (`data-theme="light"`) | Kullanım |
| --- | --- | --- | --- |
| `--bg-canvas` | `#000000` | `#F3F6FA` | Ana zemin |
| `--bg-surface-1` | `#0E1217` | `#FFFFFF` | Birincil kart, grafik alanı |
| `--bg-surface-2` | `#161C24` | `#E8EDF4` | Yükseltilmiş / hover yüzeyi |
| `--border-subtle` | `rgba(255, 255, 255, 0.11)` | `rgba(15, 23, 42, 0.11)` | İnce kenarlık |
| `--text-primary` | `#F3F5F7` | `#0F172A` | Birincil başlık ve tutar |
| `--text-secondary` | `#94A0B2` | `#475569` | İkincil metin, eksen |
| `--accent-primary` | `#4C8BF5` | `#2563EB` | CTA ve odak halkası |
| `--accent-gold` / `--warning` | `#F59E0B` | `#F59E0B` | Uyarı, önbellek, ikincil vurgu |
| `--positive` | `#10B981` | `#059669` | Pozitif getiri, yükselen seri |
| `--negative` | `#F43F5E` | `#E11D48` | Negatif getiri, düşen seri |
| `--on-accent` / `--on-positive` | `#000000` | `#FFFFFF` | Vurgu zemini üstündeki metin |

CSS yüzey token'ları OKLCH (`oklch(L C H)`) ile boyanır; tablodaki hex değerler `lightweight-charts` tuvali ve ilk boyama betiği için kilitli eşlemedir. Varsayılan tercih **Koyu (OLED) Tema**dır. `Koyu` / `Açık` / `Sistem` seçici Ayarlar görünümündedir (üst çubukta tema düğmesi yoktur), en az `48x48px` dokunma hedefi, `aria-label` ve `focus-visible` halkası taşır. Seçim `localStorage` anahtarı `kendi_rotan_theme` ile kalır. İlk boyamadan önce çalışan engelleyici betik `data-theme` ve `<meta name="theme-color">` değerini (`#000000` veya `#F3F6FA`) yazar; koyu tercihte beyaz flaş oluşmaz.

---

## 2. Tipografi ve Sayısal Hizalama

- **Ana Yazı Tipi (Sans-Serif):** `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`
- **Kod / Kurtarma Anahtarı (Monospace):** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- **Zorunlu Sayısal Kural (`tabular-nums`):**
  - Tüm parasal değerler, adetler, yüzdeler, fiyat rozetleri, tarih/saat eksenleri ve tablo hücreleri **zorunlu olarak** `font-variant-numeric: tabular-nums` (`.kr-tabular`) kullanır.
  - Canlı fiyat değişimlerinde rakam genişliklerinin kayması (layout shift) engellenir; sütunlar dikeyde milimetrik hizalanır.

---

## 3. Erişilebilirlik (`a11y`) ve Dokunma Hedefleri (`48x48px`)

- **Minimum Dokunma Hedefi:** Tüm etkileşimli öğeler (düğmeler, sekme çubukları, zaman aralığı seçiciler, grafik mod düğmeleri, bağlantılar) minimum `48x48px` (`min-width: 48px; min-height: 48px`) dokunma hedefine (`touch-target` / `.kr-touch-target`) sahiptir.
- **WCAG AA / AAA Kontrast:** Normal metinlerde minimum **4.5:1**, büyük metin ve UI bileşenlerinde minimum **3:1** kontrast oranı zorunludur. Açık temada küçük metin rozetleri ve uyarı yazıları `--positive-text` (`#047857`) ve `--warning-text` (`#B45309`) ile `>= 4.5:1` kontrastını korur.
- **Klavye Odağı (`focus-visible`):** Tüm etkileşimli elemanlarda görünür, yüksek kontrastlı `2px solid var(--accent-primary)` odak halkası bulunur. `--kr-accent`, `--accent-primary` takma adıdır.
- **Viewport Koruması:** Mobil (`390x844`) ve masaüstü (`1440x900`) çözünürlüklerde yatay taşma (`overflow-x`) olmamalıdır.
- **Aylık işlemde tarih hatası** [PROJE İÇ KANITI] 14.12.2026 kullanıcı kararı, PRD.md §4. İlk bağlı kayıt başka aya taşınmak istendiğinde form açık kalır, girilen değerler korunur. Tarih alanıyla ilişkili erişilebilir uyarı izin verilen ay ve yılı belirtir. “Bu işlem aylık tekrarın ilk kaydı. Lütfen Aralık 2026 içinde bir tarih seçin.” örneğindeki ay ve yıl şablondan gelir. Tarih düzeltilince ilgili uyarı kalkar. Hatalı kayıtta başarı mesajı gösterilmez.

---

## 4. Gizlilik Modu (`****`) Maskeleme Kuralları

- Gizlilik Modu aktifken (`isPrivacyMode === true`):
  - Tüm parasal tutarlar, adetler, grafik eksen etiketleri (`priceFormat`), tooltip/crosshair değerleri ve Finansal Röntgen tutarları **`****`** olarak maskelenir.
  - Ham sayısal değerler DOM'a, `aria-label` özniteliklerine veya grafik tooltip metinlerine **sızdırılmaz**.
  - Maskelenmiş değerler sabit genişlik/düzen yapısını korur, sayfa düzenini bozmaz.
  - İlk boyamada (hydration öncesi) `html[data-privacy="1"]` ile FOUC koruması uygulanır.

---

## 5. Grafik Renk Semantiği (`lightweight-charts`)

Tema değişince grafik yok edilmez. Arka plan, ızgara, eksen yazısı, crosshair ve alan/çizgi/mum boyası `applyOptions(...)` ile aktif token'lara geçer.

| Semantik | Koyu OLED | Açık | Token |
| --- | --- | --- | --- |
| Grafik zemini | `#0E1217` | `#FFFFFF` | `--bg-surface-1` |
| Izgara ve eksen çizgisi | `rgba(255, 255, 255, 0.11)` | `rgba(15, 23, 42, 0.11)` | `--border-subtle` |
| Eksen yazısı ve crosshair | `#94A0B2` | `#475569` | `--text-secondary` |
| Pozitif / alan / çizgi / yükselen mum | `#10B981` | `#059669` | `--positive` |
| Negatif / düşen mum | `#F43F5E` | `#E11D48` | `--negative` |

- **Zaman Aralıkları:** `1G` / `1H` / `1A` / `1Y` / `TÜMÜ`
- **Görünüm Modları:** `Alan` / `Çizgi` / `Mum`
- **Canlı Kripto Akışı:** Binance genel WebSocket akışı koparsa otomatik `graceful fallback` ile Neon önbellek fiyatına düşer ve sakin bir durum rozeti (`Canlı` / `Önbellek`) gösterir.

---

## 6. Responsive Navigasyon, Drawer / Bottom Sheet ve Katman Mimarisi (V2.1 / V2.2)

### 6.1 Responsive Navigasyon ve Özet Görsel Kimliği (KR03-A · 15.12.2026)
- **Masaüstü (`>= 1024px`, `>= 768px` tablet uyumu korunur):** 4 ana sekme (`Özet`, `Varlıklarım`, `Bütçe & Hedef`, `Ayarlar`) sabit `252px` koyu çam kenar çubuğunda (`#0B3429` / `#07120E`, el yapımı topografik `topo.svg` ve pusula gülü marka işaretiyle) dikey olarak konumlanır; üstte `72px` yapışkan üst çubukta tarih çizgisi, rehber, piyasa yenileme, Drive durumu, gizlilik ve `+ Ekle` yer alır. Tablet (`768px–1023px`) aralığında yatay üst gezinme korunur.
- **Mobil (`< 768px`):** Sabit koyu çam alt sekme çubuğu (`Özet`, `Varlıklarım`, ortada `+`, `Bütçe & Hedef`, `Ayarlar`) alt kenara oturur ve `env(safe-area-inset-bottom, 0px)` ile çentik/hareket çubuğu koruması sağlar.
- **Özet Ekranı (KR03-A-02B Pano Düzeni):** Sıcak kâğıt yüzeyi (`#F2EDE2` / `#FBF8F0` açık; `#0B1612` / `#12231D` koyu) ve ortak `.kr-surface` katmanı (`kr03-primitives.css`) üzerinde serif başlık/tutar tipografisi (sistem serif yığını, dış font yok), koyu çam Net Varlık hero kartı ve yanında gerçek FIRE hedef ilerlemesini gösteren dairesel pusula kartı yer alır. Alt bölümde hero yorumlarını taşıyan **Rota notları** kart dizisi, iki sütunlu **Borç Özeti** (`OverviewDebtCard`) ve **Dağılım** şeridi (`PortfolioAllocationStrip` + "Varlıklarıma git →"), ardından tam genişlikte **Son işlemler** (Özet Son işlemler her zaman bugüne çapalıdır; Bütçe ilk açılışta son veri bulunan aya açılabilir (`cashflowLabels.ts:194–201`), bu yüzden pencereler farklı olabilir. Şablon birleştirici Bütçe ile aynıdır; ancak Bütçe seçili ayın ileri tarihli kayıtlarını da gösterir, Özet Son işlemler yalnız bugüne kadar gerçekleşmiş kayıtları gösterir) sunulur (`kr03-overview-cards.css`). **Bu ay** kartı `KR-FIN-AY-01` sonrası Özet'e eklenecektir.
- **Varlıklarım Performans Bölümü (KR03-A-02B):** **Portföy Değer Eğrisi**, sadeleştirilmiş **Benchmark Kıyaslaması** (dönem satırı görünür; kategori ve kıyas seçicileri `aria-expanded` ve `48px` dokunma hedefli açılır bölümde), **Gerçek Performans & Enflasyon** ve **Varlık Sınıfı Dağılımı** kartları **Varlıklarım** sekmesinde `PortfolioManagerCard` sonrasında "PERFORMANS" eyebrow + serif başlık altında konumlanır (`PortfolioPerformanceSection`).
- Tüm sekme düğmeleri en az `48x48px` dokunma hedefine ve `aria-current="page"` / `data-active` durumuna sahiptir.

### 6.2 Drawer & Bottom Sheet Kuralı
- **Portal Render:** Çekmeceler `BottomSheetShell` üzerinden istemcide `createPortal(..., document.body)` ile render edilir (SSR için güvenli fallback korunur).
- **Mobil (`< 640px`):** Alt kenara oturan bottom sheet (`max-h-[88dvh]`, üstte sade tutamaç).
- **Masaüstü (`>= 640px`):** Ekranda ortalanmış diyalog (`sm:items-center`, `sm:max-w-lg`).
- **Yapı:** Sabit başlıkta tek `×` kapatma (`aria-label="Kapat"`), kaydırılabilir gövde (`overflow-y-auto`), verilen footer sabit flex (`shrink-0`) alt bölümüdür. Alt boşluk `env(safe-area-inset-bottom)` ile korunur. `pb-28` ve `sticky bottom-0` kullanılmaz. Yüzey rengi `var(--bg-surface)` token'ıdır.
- **Erişilebilirlik & Kapatma:** Açıldığında `document.body.style.overflow = "hidden"` ile arka plan kaydırması kilitlenir; kapat düğmesine başlangıç odağı verilir; `Escape` tuşu veya backdrop tıklamasıyla kapanır ve tetikleyici öğeye odak döndürülür (focus return).
- **Hesap Açıklama Paneli:** Beş kartın bilgi düğmesi (`48x48px`, Enter/Boşluk, hover ipucu yok) aynı ortak `BottomSheetShell` panelini açar: tek cümle anlam → en çok 5 hesap satırı (kartla aynı sonuç değeri) → kapsam/kuruş notu. Gizlilik modunda tüm tutarlar `****` maskelenir ve P3 hedef ilerlemesi ile süresi de gizlenir.
- **Hareket Hassasiyeti:** Geçiş animasyonu sakin ve kısadır (`160ms`); `prefers-reduced-motion: reduce` ortamında animasyon devre dışı bırakılır.

### 6.3 Z-Index Katman Skalası ve Semantik Ton Sınıfları
- **Z-Index Skalası:**
  - `--z-nav: 40` (Ana navigasyon çubuğu)
  - `--z-toast: 45` (Geri al / bildirim şeridi)
  - `--z-sheet: 50` (Drawer & Bottom Sheet katmanı)
- **Semantik Ton Sınıfları:** Bileşenlerde ham Tailwind renk sınıfları yerine her iki temada WCAG AA (`>= 4.5:1`) kontrast garantili semantik token sınıfları kullanılır:
  - `.kr-tone-positive` (`--positive-text` / `--positive-soft`)
  - `.kr-tone-negative` (`--negative` / `--negative-soft`)
  - `.kr-tone-accent` (`--accent-primary` / `--kr-accent-soft`)
  - `.kr-tone-gold` (`--warning-text` / `--gold-soft`)
  - `.kr-input-readonly` (`--bg-surface-2` salt okunur / devre dışı girdi yüzeyi)
- **Yeni Sürüm Bildirim Bandı (`VersionUpdateBanner`):** Eski sürümde kalan sekmede `StorageProtectionBanner` yerleşiminde ve koruma kilidi bandının **üstünde** gösterilir; kapatılamaz, `role="status"` (`aria-live="polite"`), tutar içermez ve alarm rengi kullanmaz. Metin: *"Uygulamanın yeni sürümü hazır. Verilerinizin güvenliği için bu sekmede değişiklikler kaydedilmiyor."* + `>= 48x48px` **Yenile** düğmesi. Açık form/çekmece/önizleme varken ilk dokunuş yenilemez; bant içinde *"Açık formdaki yazdıklarınız kaybolacak."* ve **Yine de yenile** görünür (`confirm()` yasak).
- **Hitap Dili ("Siz"):** İlk açılış rehberi, boş ekranlar, güven vaatleri ve yedekleme bildirimleri kullanıcıya tutarlı biçimde **"siz"** diliyle hitap eder; *"sen"* kipi kullanılmaz.
- **Yerel Yedek Hatırlatma Bandı (`LocalBackupReminderBar`):** En az 3 etkin kayıt varken, gerçek yedek yokken, ilk açılış kartı gizlenmişken ve başka bir uyarı bandı açık değilken `role="status"` ve sakin tonla (alarm rengi ve tutar olmadan) gösterilir; **Daha sonra** seçimi bandı 7 gün susturur.

---

## 7. Yasaklı Tasarım Desenleri (Anayasa Kilidi)

- **KESİNLİKLE YASAK:** Reklam SDK'ları, paywall, abonelik/pro rozeti, üçüncü taraf izleyici/telemetri, Atmospheric Glass (ağır cam/bulanıklık), ağır gölge, neon parlama veya kumarhane tarzı yanıp sönen animasyonlar.
- **Tek Destek Modeli:** Alt bilgide deneyimi bozmayan, sade ve gönüllü **"Projeyi Yaşat / Destekle"** bağlantısı.
