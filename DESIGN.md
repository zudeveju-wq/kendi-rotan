# DESIGN.md — Kendi Rotan Calm Fintech Tasarım Sistemi

> **Standart:** `google-labs-code/design.md` uyumlu, tek doğruluk kaynağı (SSOT) tasarım sözleşmesi.  
> **Felsefe:** **Calm Fintech** — finansal kaygıyı azaltan, düşük göz yorgunluğu sunan, reklam/paywall/neon/kumarhane efektlerinden arındırılmış sade, güvenilir ve erişilebilir arayüz.

---

## 1. Renk Paleti ve Yüzey Tokenları (Warm Paper & Deep Obsidian)

Tüm yüzey, metin ve vurgu renkleri semantik CSS değişkenleridir. Bileşenler `#000` / `#FFF` veya neon hex taşımaz; `--kr-*` adları bu token'lara takma addır.

| Token | Deep Obsidian (`data-theme="dark"`) | Warm Paper (`data-theme="light"`) | Kullanım |
| --- | --- | --- | --- |
| `--bg-canvas` | `#0B0F14` | `#F6F5F0` | Ana zemin |
| `--bg-surface-1` | `#121821` | `#FFFFFF` | Kart, grafik alanı |
| `--bg-surface-2` | `#1A222E` | `#EFECE4` | İkincil panel |
| `--border-subtle` | `#243041` | `#E5E2D9` | İnce kenarlık |
| `--text-primary` | `#E6EDF3` | `#1C2430` | Başlık ve tutar |
| `--text-secondary` | `#8B98A9` | `#5C6675` | Açıklama, eksen |
| `--accent-primary` | `#4C8BF5` | `#2563EB` | CTA ve odak halkası |
| `--accent-gold` | `#D4A853` | `#7A5A1E` | İkincil vurgu (açıkta AA bronz) |
| `--positive` | `#2FB380` | `#047857` | Yumuşak zümrüt, yükselen seri |
| `--negative` | `#E06C75` | `#B91C1C` | Mat mercan, düşen seri |
| `--on-accent` / `--on-positive` | `#0B0F14` | `#FFFFFF` | Vurgu zemini üstündeki metin |

Varsayılan tercih **Koyu Tema**dır. Üst çubuktaki `Koyu` / `Açık` / `Sistem` kontrolü en az `48x48px` dokunma hedefi, `aria-label` ve `focus-visible` halkası taşır. Seçim `localStorage` anahtarı `kendi_rotan_theme` ile kalır. İlk boyamadan önce çalışan engelleyici betik `data-theme` ve `<meta name="theme-color">` değerini (`#0B0F14` veya `#F6F5F0`) yazar; koyu tercihte beyaz flaş oluşmaz.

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
- **Klavye Odağı (`focus-visible`):** Tüm etkileşimli elemanlarda görünür, yüksek kontrastlı `2px solid var(--accent-primary)` odak halkası bulunur. `--kr-accent`, `--accent-primary` takma adıdır.
- **Viewport Koruması:** Mobil (`390x844`) ve masaüstü (`1440x900`) çözünürlüklerde yatay taşma (`overflow-x`) olmamalıdır.

---

## 4. Gizlilik Modu (`****`) Maskeleme Kuralları

- Gizlilik Modu aktifken (`isPrivacyMode === true`):
  - Tüm parasal tutarlar, grafik eksen etiketleri (`priceFormat`), tooltip/crosshair değerleri ve Finansal Röntgen tutarları **`****`** olarak maskelenir.
  - Ham sayısal değerler DOM'a, `aria-label` özniteliklerine veya grafik tooltip metinlerine **sızdırılmaz**.
  - İlk boyamada (hydration öncesi) `html[data-privacy="1"]` ile FOUC koruması uygulanır.

---

## 5. Grafik Renk Semantiği (`lightweight-charts`)

Tema değişince grafik yok edilmez. Arka plan, ızgara, eksen yazısı, crosshair ve alan/çizgi/mum boyası `applyOptions(...)` ile aktif token'lara geçer.

| Semantik | Deep Obsidian | Warm Paper | Token |
| --- | --- | --- | --- |
| Grafik zemini | `#121821` | `#FFFFFF` | `--bg-surface-1` |
| Izgara ve eksen çizgisi | `#243041` | `#E5E2D9` | `--border-subtle` |
| Eksen yazısı ve crosshair | `#8B98A9` | `#5C6675` | `--text-secondary` |
| Pozitif / alan / çizgi / yükselen mum | `#2FB380` | `#047857` | `--positive` |
| Negatif / düşen mum | `#E06C75` | `#B91C1C` | `--negative` |

- **Zaman Aralıkları:** `1G` / `1H` / `1A` / `1Y` / `TÜMÜ`
- **Görünüm Modları:** `Alan` / `Çizgi` / `Mum`
- **Canlı Kripto Akışı:** Binance genel WebSocket akışı koparsa otomatik `graceful fallback` ile Neon önbellek fiyatına düşer ve sakin bir durum rozeti (`Canlı Akış` / `Önbellek (Fallback)`) gösterir.

---

## 6. Yasaklı Tasarım Desenleri (Anayasa Kilidi)

- **KESİNLİKLE YASAK:** Reklam SDK'ları, paywall, abonelik/pro rozeti, üçüncü taraf izleyici/telemetri, Atmospheric Glass (ağır cam/bulanıklık), neon parlama veya kumarhane tarzı yanıp sönen animasyonlar.
- **Tek Destek Modeli:** Alt bilgide deneyimi bozmayan, sade ve gönüllü **"Projeyi Yaşat / Destekle"** bağlantısı.
