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

type OwnerDoc = "PRD.md" | "MIMARI_ANAYASA.md";

export interface AnayasaKuralKaydi {
  pattern: RegExp;
  label: string;
  owner: OwnerDoc;
}

export const REQUIRED_TERMS: ReadonlyArray<AnayasaKuralKaydi> = [
  { pattern: /Vercel/i, label: "Vercel $0 barindirma", owner: "PRD.md" },
  { pattern: /Cloudflare Pages/i, label: "Cloudflare Pages $0 barindirma", owner: "PRD.md" },
  { pattern: /Neon/i, label: "Neon Serverless Postgres", owner: "PRD.md" },
  { pattern: /\bPWA\b/, label: "Next.js PWA", owner: "PRD.md" },
  { pattern: /\bTWA\b/, label: "Android TWA", owner: "PRD.md" },
  { pattern: /Bubblewrap/i, label: "Bubblewrap paketleme", owner: "MIMARI_ANAYASA.md" },
  { pattern: /Projeyi Yaşat \/ Destekle/i, label: "Gonullu bagis modeli", owner: "PRD.md" },
  { pattern: /paywall/i, label: "Paywall yasagi", owner: "PRD.md" },
  { pattern: /AES-256-GCM/, label: "AES-256-GCM E2EE", owner: "MIMARI_ANAYASA.md" },
  { pattern: /Argon2id/, label: "Argon2id anahtar turetimi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /ML-KEM-768/, label: "Post-kuantum ML-KEM-768", owner: "MIMARI_ANAYASA.md" },
  { pattern: /FIPS 203/, label: "FIPS 203 standardi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /kendi-rotan\/recovery\/v1/, label: "Kurtarma semasi v1", owner: "MIMARI_ANAYASA.md" },
  { pattern: /ciphertext/i, label: "Sunucuda yalnizca ciphertext", owner: "MIMARI_ANAYASA.md" },
  { pattern: /screen scraping/i, label: "Screen scraping yasagi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /Banka şifresi/i, label: "Banka sifresi isteme yasagi", owner: "PRD.md" },
  { pattern: /stale_since/, label: "stale_since Poka-Yoke korumasi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /Binance/i, label: "Canli kripto genel WebSocket akisi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /graceful fallback/i, label: "WebSocket kesintisinde Neon fallback", owner: "MIMARI_ANAYASA.md" },
  { pattern: /lightweight-charts/, label: "TradingView lightweight-charts", owner: "MIMARI_ANAYASA.md" },
  { pattern: /1G\/1H\/1A\/1Y\/TÜMÜ/, label: "Grafik zaman araliklari", owner: "PRD.md" },
  { pattern: /Calm Fintech/i, label: "Calm Fintech ilkesi", owner: "PRD.md" },
  { pattern: /Finansal Röntgen/i, label: "Finansal Rontgen", owner: "PRD.md" },
  { pattern: /decimal\.js/, label: "decimal.js hassasiyeti", owner: "MIMARI_ANAYASA.md" },
  { pattern: /NUMERIC/, label: "Postgres NUMERIC kolonlari", owner: "MIMARI_ANAYASA.md" },
  { pattern: /FIFO\/WAC/, label: "FIFO/WAC maliyet yontemi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /\bTWR\b/, label: "TWR getiri olcumu", owner: "MIMARI_ANAYASA.md" },
  { pattern: /390x844/, label: "Mobil E2E cozunurlugu", owner: "MIMARI_ANAYASA.md" },
  { pattern: /1440x900/, label: "Masaustu E2E cozunurlugu", owner: "MIMARI_ANAYASA.md" },
  { pattern: /Playwright/i, label: "Playwright E2E kapisi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /48x48px/, label: "Minimum 48x48px dokunma hedefi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /tabular-nums/, label: "tabular-nums hizalama", owner: "MIMARI_ANAYASA.md" },
  { pattern: /WCAG/, label: "WCAG kontrast standardi", owner: "MIMARI_ANAYASA.md" },
  { pattern: /\*\*\*\*/, label: "Gizlilik Modu ****", owner: "PRD.md" },
];

export function checkAnayasaOwnership(
  terms: ReadonlyArray<Partial<AnayasaKuralKaydi>>,
  docs: Record<OwnerDoc, string>,
): string[] {
  const errors: string[] = [];
  for (const term of terms) {
    if (term.owner !== "PRD.md" && term.owner !== "MIMARI_ANAYASA.md") {
      errors.push(`Sahibi olmayan terim: ${term.label ?? "(isimsiz)"}`);
      continue;
    }
    if (!term.pattern || !term.pattern.test(docs[term.owner])) {
      errors.push(`${term.owner} icinde eksik kural: ${term.label ?? "(isimsiz)"}`);
    }
  }
  return errors;
}

describe("V2 Vizyon, Guvenlik, Veri Mimarisi ve Calm Fintech Anayasa Kilidi", () => {
  it("34 terimin her birinin tek sahip belgesi vardir ve terim sahibinde eksiksiz bulunur", () => {
    expect(REQUIRED_TERMS).toHaveLength(34);
    const docs: Record<OwnerDoc, string> = {
      "PRD.md": readDoc("PRD.md"),
      "MIMARI_ANAYASA.md": readDoc("MIMARI_ANAYASA.md"),
    };
    const errors = checkAnayasaOwnership(REQUIRED_TERMS, docs);
    expect(errors).toEqual([]);
  });

  it("sahibinden terim silinirse veya terimin sahibi yoksa kirmizi doner (K3)", () => {
    const docs: Record<OwnerDoc, string> = {
      "PRD.md": readDoc("PRD.md").replace(/Vercel/gi, ""),
      "MIMARI_ANAYASA.md": readDoc("MIMARI_ANAYASA.md"),
    };
    expect(checkAnayasaOwnership(REQUIRED_TERMS, docs).length).toBeGreaterThan(0);
    expect(
      checkAnayasaOwnership([{ pattern: /Vercel/i, label: "Vercel $0 barindirma" }], docs).length,
    ).toBeGreaterThan(0);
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
