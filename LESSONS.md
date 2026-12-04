# LESSONS.md — Öğrenilen Dersler

Bu dosya geliştirme sırasında karşılaşılan tuzakları, kök nedenleri ve kalıcı önlemleri kaydetmek için kullanılır.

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
