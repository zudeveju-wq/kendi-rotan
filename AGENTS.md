# AGENTS.md — Kendi Rotan Çalışma Rehberi

## Komutlar
- Bağımlılık kurulumu: `npm install`
- Geliştirme sunucusu: `npm run dev`
- Tekil mimari/birim test: `npm test -- tests/mimari-kurallar.test.ts`
- Kod haritası üretimi: `python scripts/kod_haritasi_uret.py`
- Tam kalite kapısı (iş bitiminde tek komut): `.\scripts\kalite_kapisi.ps1`

## Kritik Tuzaklar
- **Antigravity Hooks CWD:** `.agents/hooks.json` komutları `.agents/` dizininden çalışır; script yolu `../scripts/kanca_koruma.py` olarak verilmelidir.
- **Kayan Nokta Tuzağı:** Finansal hesaplarda `number` kullanma; `src/core/finance/` içinde yalnızca `Decimal` (`decimal.js`) kullan.
- **İstemci Fetch Tuzağı:** İstemciden dış API'ye `fetch` atma; veri yalnızca Neon DB / dahili `/api/*` üzerinden okunur.
- **Next.js Sınırları:** `src/core/finance/` içine React, Next veya DB importu sızarsa mimari test anında kırılır.

## Kurallar (2-Soruluk Diyet)
1. Tüm işleri özellik dalında yap; `main` dalına doğrudan commit veya force-push atma.
2. Her kaynak/test dosyasını `<= 400` satırda tut; sınırı aşan dosyayı böl.
3. `.env*`, gizli anahtar veya canlı bağlantı bilgisi üretme/okuma/commit etme.
4. `alert()`, `confirm()`, `prompt()`, reklam SDK'sı ve üçüncü parti izleyici ekleme.
5. `.\scripts\kalite_kapisi.ps1` yeşil yanmadan görevi tamamlanmış sayma.
6. Mimari veya araç kaynaklı beklenmedik bir hata çözdüğünde `LESSONS.md` dosyasına kısa bir kayıt ekle.
