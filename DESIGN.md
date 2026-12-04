# DESIGN.md — Kendi Rotan Calm Fintech Tasarım Sistemi

> **Standart:** `google-labs-code/design.md` uyumlu, tek doğruluk kaynağı (SSOT) tasarım sözleşmesi.  
> **Felsefe:** **Calm Fintech** — finansal kaygıyı azaltan, düşük göz yorgunluğu sunan, reklam/paywall/neon/kumarhane efektlerinden arındırılmış sade, güvenilir ve erişilebilir arayüz.

---

## 1. Renk Paleti ve Yüzey Tokenları (Light & Dark)

Kendi Rotan tek odaklı bir vurgu rengi (**Sakin Deniz Yeşili / Deep Teal**) ve yüksek kontrastlı nötr yüzeyler kullanır.

### Açık Tema (Varsayılan — Calm Paper)
| Token | Değer | Kullanım Alanı | Kontrast |
| --- | --- | --- | --- |
| `--kr-bg` | `#F8FAFC` | Ana sayfa zemini | — |
| `--kr-surface` | `#FFFFFF` | Kartlar, tablolar, grafik alanı | — |
| `--kr-surface-muted` | `#F1F5F9` | İkincil paneller, alt sekmeler | — |
| `--kr-border` | `#E2E8F0` | Kart ve tablo ayırıcıları | — |
| `--kr-border-strong` | `#CBD5E1` | Etkileşimli düğme/girdi kenarlığı | — |
| `--kr-text-primary` | `#0F172A` | Ana başlıklar, parasal tutarlar | **17.4:1 (AAA)** |
| `--kr-text-secondary` | `#475569` | Açıklamalar, alt etiketler | **7.5:1 (AAA)** |
| `--kr-text-muted` | `#64748B` | Zaman damgaları, yardımcı metin | **4.7:1 (AA)** |
| `--kr-accent` | `#0F766E` | Tek odaklı birincil vurgu (CTA, aktif grafik) | **5.4:1 (AA+)** |
| `--kr-accent-hover` | `#115E59` | Vurgu hover durumu | **7.3:1 (AAA)** |
| `--kr-accent-soft` | `#CCFBF1` | Vurgu rozeti / aktif seçim zemini | — |

### Koyu Tema (`prefers-color-scheme: dark` / `[data-theme="dark"]`)
| Token | Değer | Kullanım Alanı | Kontrast |
| --- | --- | --- | --- |
| `--kr-bg` | `#0B111A` | Koyu ana sayfa zemini | — |
| `--kr-surface` | `#111827` | Koyu kart yüzeyi | — |
| `--kr-surface-muted` | `#1E293B` | Koyu ikincil panel | — |
| `--kr-border` | `#1E293B` | Koyu kenarlık | — |
| `--kr-border-strong` | `#334155` | Koyu girdi/düğme kenarlığı | — |
| `--kr-text-primary` | `#F8FAFC` | Koyu ana metin | **16.8:1 (AAA)** |
| `--kr-text-secondary` | `#CBD5E1` | Koyu ikincil metin | **11.5:1 (AAA)** |
| `--kr-text-muted` | `#94A3B8` | Koyu yardımcı metin | **6.4:1 (AA+)** |
| `--kr-accent` | `#14B8A6` | Koyu tek odaklı vurgu | **7.8:1 (AAA)** |

---

## 2. Tipografi ve Sayısal Hizalama

- **Ana Yazı Tipi (Sans-Serif):** `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`
- **Kod / Kurtarma Anahtarı (Monospace):** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- **Zorunlu Sayısal Kural (`tabular-nums`):**
  - Tüm parasal tutarlar, yüzdeler, oranlar, tarih/saat eksenleri ve tablo hücreleri **zorunlu olarak** `font-variant-numeric: tabular-nums` (`.kr-tabular`) kullanır.
  - Rakam genişliklerinin kayması (layout shift) engellenir; sütunlar dikeyde milimetrik hizalanır.

---

## 3. Erişilebilirlik (`a11y`) ve Dokunma Hedefleri (`48x48px`)

- **Minimum Dokunma Hedefi:** Tüm etkileşimli öğeler (düğmeler, sekme çubukları, zaman aralığı seçiciler, grafik mod düğmeleri, bağlantılar) minimum `48x48px` (`min-width: 48px; min-height: 48px`) dokunma hedefine (`touch-target` / `.kr-touch-target`) sahiptir.
- **WCAG AA / AAA Kontrast:** Normal metinlerde minimum **4.5:1**, büyük metin ve UI bileşenlerinde minimum **3:1** kontrast oranı zorunludur.
- **Klavye Odağı (`focus-visible`):** Tüm etkileşimli elemanlarda görünür, yüksek kontrastlı `2px solid var(--kr-accent)` odak halkası bulunur.
- **Viewport Koruması:** Mobil (`390x844`) ve masaüstü (`1440x900`) çözünürlüklerde yatay taşma (`overflow-x`) olmamalıdır.

---

## 4. Gizlilik Modu (`****`) Maskeleme Kuralları

- Gizlilik Modu aktifken (`isPrivacyMode === true`):
  - Tüm parasal tutarlar, grafik eksen etiketleri (`priceFormat`), tooltip/crosshair değerleri ve Finansal Röntgen tutarları **`****`** olarak maskelenir.
  - Ham sayısal değerler DOM'a, `aria-label` özniteliklerine veya grafik tooltip metinlerine **sızdırılmaz**.
  - İlk boyamada (hydration öncesi) `html[data-privacy="1"]` ile FOUC koruması uygulanır.

---

## 5. Grafik Renk Semantiği (`lightweight-charts`)

| Semantik | Açık Tema | Koyu Tema | Kullanım |
| --- | --- | --- | --- |
| Pozitif / Büyüme | `#0F766E` | `#14B8A6` | Alan/Çizgi ana seri, yükselen mum |
| Negatif / Düşüş | `#BE123C` | `#FB7185` | Düşen mum, reel kayıp vurgusu |
| Alan Dolgusu (Üst/Alt) | `rgba(15, 118, 110, 0.22)` / `0.02` | `rgba(20, 184, 166, 0.24)` / `0.02` | Yumuşak alan dolgusu |
| Izgara (Grid) | `#F1F5F9` | `#1E293B` | Sakin arka plan ızgarası |
| Crosshair | `#94A3B8` | `#64748B` | Etkileşimli kesikli imleç |

- **Zaman Aralıkları:** `1G` / `1H` / `1A` / `1Y` / `TÜMÜ`
- **Görünüm Modları:** `Alan` / `Çizgi` / `Mum`
- **Canlı Kripto Akışı:** Binance genel WebSocket akışı koparsa otomatik `graceful fallback` ile Neon önbellek fiyatına düşer ve sakin bir durum rozeti (`Canlı Akış` / `Önbellek (Fallback)`) gösterir.

---

## 6. Yasaklı Tasarım Desenleri (Anayasa Kilidi)

- **KESİNLİKLE YASAK:** Reklam SDK'ları, paywall, abonelik/pro rozeti, üçüncü taraf izleyici/telemetri, Atmospheric Glass (ağır cam/bulanıklık), neon parlama veya kumarhane tarzı yanıp sönen animasyonlar.
- **Tek Destek Modeli:** Alt bilgide deneyimi bozmayan, sade ve gönüllü **"Projeyi Yaşat / Destekle"** bağlantısı.
