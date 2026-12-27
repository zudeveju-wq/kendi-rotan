import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  calculateFireTarget,
  calculateHistoricalUsdCost,
  calculateSavingsRate,
} from "@/core/finance";
import { checkFileSizes, type FileSizeException } from "../scripts/karmasiklik/dosyaBoyu";
import { readJsonFile } from "../scripts/karmasiklik/ortak";
import { BASELINE_FILES } from "../scripts/karmasiklik/sinirDosyalari";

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

  it("tum kaynak, test, e2e, cron ve betik dosyalari <= 400 satirdir (istisna listesi ile)", () => {
    const exceptions = readJsonFile<FileSizeException[]>(
      path.join(ROOT, BASELINE_FILES.fileSizeExceptions),
    );
    const result = checkFileSizes(ROOT, exceptions);
    expect(result.scannedFiles).toBeGreaterThan(0);
    expect(result.violations, result.violations.join("\n")).toEqual([]);
  });

  it("src/ icinde onRestoreRef.current( cagrisi yalnizca tek kapida (driveRestoreGate.ts) bulunur", () => {
    const srcFiles = collectFiles("src", new Set([".ts", ".tsx"]));
    const allowedRel = path.normalize("src/components/backup/driveRestoreGate.ts");
    const callPattern = /\bonRestoreRef\.current\s*\(/;
    const callers: string[] = [];

    for (const file of srcFiles) {
      const content = fs
        .readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      if (callPattern.test(content)) {
        callers.push(path.normalize(path.relative(ROOT, file)));
      }
    }

    expect(callers).toEqual([allowedRel]);
  });

  it("AGENTS.md < 150 satirdir", () => {
    const agentsPath = path.join(ROOT, "AGENTS.md");
    const lineCount = fs.readFileSync(agentsPath, "utf8").split(/\r?\n/).length;
    expect(lineCount).toBeLessThan(150);
  });

  it("store ve action hook'larinda stale-closure ile dogrudan obje yazan state guncellemesi yasaktir", () => {
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

    const extractCallArg = (src: string, openParenIdx: number): string => {
      let depth = 0;
      for (let i = openParenIdx; i < src.length; i += 1) {
        const ch = src[i];
        if (ch === "(") depth += 1;
        else if (ch === ")") {
          depth -= 1;
          if (depth === 0) return src.slice(openParenIdx + 1, i).trim();
        }
      }
      return src.slice(openParenIdx + 1).trim();
    };

    const findNonFunctionalUpdates = (src: string, allowUpdaterPassthrough: boolean): string[] => {
      const clean = stripComments(src);
      const violations: string[] = [];
      const callRe = /(^|[^\w.$])(setState|setUserState|setStateAtomic)\s*\(/g;
      const fnArrowRe = /^(\(\s*[A-Za-z_$][\w$]*\s*(?::[^)]*)?\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/;
      let match: RegExpExecArray | null;
      while ((match = callRe.exec(clean)) !== null) {
        const fnName = match[2];
        const openParenIdx = match.index + match[0].length - 1;
        const arg = extractCallArg(clean, openParenIdx);
        if (fnArrowRe.test(arg)) continue;
        if (allowUpdaterPassthrough && fnName === "setStateAtomic" && arg === "updater") continue;
        violations.push(`${fnName}(${arg.slice(0, 60)})`);
      }
      return violations;
    };

    // Bekcinin kendi kendini dogrulamasi: fonksiyonel olmayan cagrilar yakalanmali
    expect(
      findNonFunctionalUpdates(
        "setState(applyHoldingUpdate(state, id, patch)); setUserState(result.state);",
        false,
      ),
    ).toHaveLength(2);
    expect(
      findNonFunctionalUpdates("setState((prev) => applyHoldingUpdate(prev, id, patch));", false),
    ).toHaveLength(0);

    const storeHookFiles = [
      "src/components/dashboard/usePortfolioStore.ts",
      "src/components/dashboard/useRecordActions.ts",
      "src/components/dashboard/useTradeActions.ts",
      "src/components/dashboard/useCustomPortfolioActions.ts",
      "src/components/dashboard/useBudgetAndTrActions.ts",
      "src/components/dashboard/useBesContractActions.ts",
    ];

    for (const relPath of storeHookFiles) {
      const fullPath = path.join(ROOT, relPath);
      expect(fs.existsSync(fullPath), `${relPath} bulunamadi`).toBe(true);
      const content = fs.readFileSync(fullPath, "utf8");
      const isStoreRoot = relPath.endsWith("usePortfolioStore.ts");
      const violations = findNonFunctionalUpdates(content, isStoreRoot);
      expect(
        violations,
        `${relPath} icinde stale-closure riskli fonksiyonel olmayan state guncellemesi: ${violations.join(", ")}`,
      ).toEqual([]);
      if (!isStoreRoot) {
        expect(
          /\(\s*state\s*:\s*StoredAppState\b/.test(stripComments(content)),
          `${relPath} parametre olarak ham state (StoredAppState) almamalidir; stateRef veya fonksiyonel updater kullanin`,
        ).toBe(false);
      }
    }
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
