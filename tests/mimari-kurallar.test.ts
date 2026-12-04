import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  calculateFireTarget,
  calculateHistoricalUsdCost,
  calculateSavingsRate,
} from "@/core/finance";

const ROOT = path.resolve(__dirname, "..");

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

describe("Mimari Anayasa Kurallari", () => {
  it("src/core/finance/ saf TS izoledir (React/Next/DB/fetch/DOM yasagi)", () => {
    const financeFiles = collectFiles("src/core/finance", new Set([".ts", ".tsx"]));
    expect(financeFiles.length).toBeGreaterThan(0);

    const forbiddenPatterns: Array<[RegExp, string]> = [
      [/from\s+["']react/i, "react importu"],
      [/from\s+["']next/i, "next importu"],
      [/core\/db|@neondatabase|\bpg\b/i, "DB bagimliligi"],
      [/\bfetch\s*\(/, "fetch cagrisi"],
      [/\b(window|document|localStorage|sessionStorage)\b/, "tarayici DOM/Storage erisimi"],
      [/\b(alert|confirm|prompt)\s*\(/, "native dialog cagrisi"],
    ];

    for (const file of financeFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const [pattern, label] of forbiddenPatterns) {
        expect(pattern.test(content), `${path.relative(ROOT, file)} icinde yasak: ${label}`).toBe(
          false,
        );
      }
    }
  });

  it("src/ icinde native alert/confirm/prompt ve reklam/izleyici yoktur", () => {
    const srcFiles = collectFiles("src", new Set([".ts", ".tsx", ".js", ".jsx"]));
    const forbidden = [
      /\b(alert|confirm|prompt)\s*\(/,
      /google-analytics|googletagmanager|\bgtag\s*\(|mixpanel|amplitude|@sentry\//i,
    ];

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbidden) {
        expect(pattern.test(content), `${path.relative(ROOT, file)} anayasa ihlali`).toBe(false);
      }
    }
  });

  it("istemci bilesenlerinden dis API'lere dogrudan fetch atilmaz", () => {
    const srcFiles = collectFiles("src", new Set([".ts", ".tsx"]));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      const isClient = /^\s*["']use client["']/.test(content);
      if (isClient) {
        expect(
          /\bfetch\s*\(\s*["'`]https?:\/\//i.test(content),
          `${path.relative(ROOT, file)} icinde istemci dis API fetch yasagi ihlali`,
        ).toBe(false);
      }
    }
  });

  it("tum kaynak, test ve betik dosyalari <= 400 satirdir", () => {
    const files = [
      ...collectFiles("src", new Set([".ts", ".tsx"])),
      ...collectFiles("tests", new Set([".ts", ".tsx"])),
      ...collectFiles("scripts", new Set([".py", ".ps1", ".ts"])),
    ];

    for (const file of files) {
      const lineCount = fs.readFileSync(file, "utf8").split(/\r?\n/).length;
      expect(lineCount, `${path.relative(ROOT, file)} 400 satiri asti (${lineCount})`).toBeLessThanOrEqual(400);
    }
  });

  it("AGENTS.md < 150 satirdir", () => {
    const agentsPath = path.join(ROOT, "AGENTS.md");
    const lineCount = fs.readFileSync(agentsPath, "utf8").split(/\r?\n/).length;
    expect(lineCount).toBeLessThan(150);
  });
});

describe("Finans Cekirdegi Birim Testleri (Decimal)", () => {
  it("%4 kurali ile FIRE hedefini dogru hesaplar", () => {
    expect(calculateFireTarget("120000").toFixed(2)).toBe("3000000.00");
    expect(calculateFireTarget("100000", "0.05").toFixed(2)).toBe("2000000.00");
  });

  it("tasarruf oranini kayan nokta hatasi olmadan hesaplar", () => {
    expect(calculateSavingsRate("100000", "65000").toFixed(2)).toBe("35.00");
    expect(calculateSavingsRate("0", "1000").toFixed(2)).toBe("0.00");
  });

  it("tarihsel USD/TRY maliyetini dogru hesaplar", () => {
    expect(calculateHistoricalUsdCost("35000", "35").toFixed(4)).toBe("1000.0000");
  });

  it("gecersiz girdilerde hata firlatir", () => {
    expect(() => calculateFireTarget("-1")).toThrow();
    expect(() => calculateFireTarget("1000", "0")).toThrow();
    expect(() => calculateHistoricalUsdCost("1000", "0")).toThrow();
  });
});
