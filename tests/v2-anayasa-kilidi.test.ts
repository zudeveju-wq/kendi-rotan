import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");

function readDoc(filename: string): string {
  return fs.readFileSync(path.join(ROOT, filename), "utf8");
}

function collectFiles(dir: string, extensions: Set<string>): string[] {
  const fullDir = path.join(ROOT, dir);
  if (!fs.existsSync(fullDir)) {
    return [];
  }

  const results: string[] = [];
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const fullPath = path.join(fullDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(path.join(dir, entry.name), extensions));
    } else if (extensions.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("V2 Vizyon, Guvenlik, Veri Mimarisi ve Calm Fintech Anayasa Kilidi", () => {
  const requiredTerms: Array<[RegExp, string]> = [
    [/Vercel/i, "Vercel $0 barindirma"],
    [/Cloudflare Pages/i, "Cloudflare Pages $0 barindirma"],
    [/Neon/i, "Neon Serverless Postgres"],
    [/\bPWA\b/, "Next.js PWA"],
    [/\bTWA\b/, "Android TWA"],
    [/Bubblewrap/i, "Bubblewrap paketleme"],
    [/Projeyi Yaşat \/ Destekle/i, "Gonullu bagis modeli"],
    [/paywall/i, "Paywall yasagi"],
    [/AES-256-GCM/, "AES-256-GCM E2EE"],
    [/Argon2id/, "Argon2id anahtar turetimi"],
    [/ML-KEM-768/, "Post-kuantum ML-KEM-768"],
    [/FIPS 203/, "FIPS 203 standardi"],
    [/kendi-rotan\/recovery\/v1/, "Kurtarma semasi v1"],
    [/ciphertext/i, "Sunucuda yalnizca ciphertext"],
    [/screen scraping/i, "Screen scraping yasagi"],
    [/Banka şifresi/i, "Banka sifresi isteme yasagi"],
    [/stale_since/, "stale_since Poka-Yoke korumasi"],
    [/Binance/i, "Canli kripto genel WebSocket akisi"],
    [/graceful fallback/i, "WebSocket kesintisinde Neon fallback"],
    [/lightweight-charts/, "TradingView lightweight-charts"],
    [/1G\/1H\/1A\/1Y\/TÜMÜ/, "Grafik zaman araliklari"],
    [/Calm Fintech/i, "Calm Fintech ilkesi"],
    [/Finansal Röntgen/i, "Finansal Rontgen"],
    [/decimal\.js/, "decimal.js hassasiyeti"],
    [/NUMERIC/, "Postgres NUMERIC kolonlari"],
    [/FIFO\/WAC/, "FIFO/WAC maliyet yontemi"],
    [/TWR\/MWR/, "TWR/MWR getiri olcumu"],
    [/390x844/, "Mobil E2E cozunurlugu"],
    [/1440x900/, "Masaustu E2E cozunurlugu"],
    [/Playwright/i, "Playwright E2E kapisi"],
    [/48x48px/, "Minimum 48x48px dokunma hedefi"],
    [/tabular-nums/, "tabular-nums hizalama"],
    [/WCAG/, "WCAG kontrast standardi"],
    [/\*\*\*\*/, "Gizlilik Modu ****"],
  ];

  it("PRD.md tum V2 ve Faz 0-4 anayasa kurallarini eksiksiz kilitler", () => {
    const prd = readDoc("PRD.md");
    for (const [pattern, label] of requiredTerms) {
      expect(pattern.test(prd), `PRD.md icinde eksik kural: ${label}`).toBe(true);
    }
  });

  it("MIMARI_ANAYASA.md tum V2 ve Faz 0-4 teknik kurallarini eksiksiz kilitler", () => {
    const anayasa = readDoc("MIMARI_ANAYASA.md");
    for (const [pattern, label] of requiredTerms) {
      expect(pattern.test(anayasa), `MIMARI_ANAYASA.md icinde eksik kural: ${label}`).toBe(true);
    }
  });

  it("package.json icinde reklam, izleyici, paywall veya scraping bagimliligi yoktur", () => {
    const pkg = JSON.parse(readDoc("package.json")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const runtimeDeps = Object.keys(pkg.dependencies ?? {});
    const allDeps = [...runtimeDeps, ...Object.keys(pkg.devDependencies ?? {})];

    const forbiddenRuntime =
      /^(google-analytics|mixpanel|amplitude|@sentry\/|react-native-admob|adsense|purchases-js|@stripe\/|stripe|puppeteer|cheerio)/i;
    const forbiddenAnywhere = /(admob|adsense|mixpanel|amplitude|@sentry\/|revenuecat)/i;

    for (const dep of runtimeDeps) {
      expect(forbiddenRuntime.test(dep), `Yasakli runtime bagimlilik: ${dep}`).toBe(false);
    }
    for (const dep of allDeps) {
      expect(forbiddenAnywhere.test(dep), `Yasakli bagimlilik: ${dep}`).toBe(false);
    }
  });

  it("src/ icinde reklam, izleyici, paywall ve banka sifresi/scraping deseni yoktur", () => {
    const srcFiles = collectFiles("src", new Set([".ts", ".tsx", ".js", ".jsx"]));
    const forbiddenPatterns: Array<[RegExp, string]> = [
      [/googlesyndication|doubleclick|adservice\.google|admob/i, "reklam SDK/URL"],
      [/google-analytics|googletagmanager|\bgtag\s*\(|mixpanel|amplitude|@sentry\/|hotjar/i, "izleyici/telemetri"],
      [/paywall|subscriptionTier|revenuecat/i, "paywall/abonelik kapisi"],
      [/bankPassword|internetBankacilikSifre|screenScrape/i, "banka sifresi / screen scraping"],
    ];

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const [pattern, label] of forbiddenPatterns) {
        expect(pattern.test(content), `${path.relative(ROOT, file)} ihlal (${label})`).toBe(false);
      }
    }
  });

  it("SQL semalarinda parasal kolonlarda FLOAT/REAL/DOUBLE kullanilmaz ve stale_since korunur", () => {
    const sqlFiles = collectFiles("src", new Set([".sql"]));
    expect(sqlFiles.length).toBeGreaterThan(0);

    for (const file of sqlFiles) {
      const sqlWithoutComments = fs.readFileSync(file, "utf8").replace(/--.*$/gm, "");
      expect(
        /\b(FLOAT|REAL|DOUBLE\s+PRECISION)\b/i.test(sqlWithoutComments),
        `${path.relative(ROOT, file)} icinde yasakli kayan nokta tipi`,
      ).toBe(false);
    }

    const schemaSql = fs.readFileSync(path.join(ROOT, "src", "core", "db", "schema.sql"), "utf8");
    expect(/\bstale_since\b/i.test(schemaSql)).toBe(true);
    expect(/\bNUMERIC\s*\(/i.test(schemaSql)).toBe(true);
  });
});
