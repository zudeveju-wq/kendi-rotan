import { ESLint } from "eslint";
import { createRequire } from "node:module";
import { assertPositiveScan, normalizeRelPath } from "./ortak";

export const MAX_LINE_LENGTH = 160;
const require = createRequire(import.meta.url);
const tsParser = require("@typescript-eslint/parser") as ESLint.Options["overrideConfig"];

export interface FileLineCounts {
  maxLen: number;
  maxStatementsPerLine: number;
}

export interface LineRulesMeasurement {
  scannedFiles: number;
  files: Record<string, FileLineCounts>;
}

export async function measureLineRules(
  root: string,
  patterns: readonly string[] = [
    "src/**/*.{ts,tsx}",
    "tests/**/*.{ts,tsx}",
    "e2e/**/*.{ts,tsx}",
  ],
): Promise<LineRulesMeasurement> {
  const eslint = new ESLint({
    cwd: root,
    allowInlineConfig: false,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ["**/*.ts", "**/*.tsx"],
        languageOptions: {
          parser: tsParser,
          parserOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            ecmaFeatures: { jsx: true },
          },
        },
        rules: {
          "max-statements-per-line": ["error", { max: 1 }],
          "max-len": [
            "error",
            {
              code: MAX_LINE_LENGTH,
              ignoreStrings: true,
              ignoreTemplateLiterals: true,
              ignoreUrls: true,
            },
          ],
        },
      },
    ],
  });

  const results = await eslint.lintFiles([...patterns]);
  assertPositiveScan("F3-SatirDuzeni", results.length);

  const files: Record<string, FileLineCounts> = {};
  for (const res of results) {
    const rel = normalizeRelPath(root, res.filePath);
    const fatal = res.messages.find((m) => m.fatal);
    if (fatal) {
      throw new Error(`[F3-SatirDuzeni] Ayristirma hatasi (${rel}:${fatal.line}:${fatal.column}): ${fatal.message}`);
    }
    let maxLen = 0;
    let maxStatementsPerLine = 0;
    for (const msg of res.messages) {
      if (msg.ruleId === "max-len") maxLen += 1;
      else if (msg.ruleId === "max-statements-per-line") maxStatementsPerLine += 1;
    }
    if (maxLen > 0 || maxStatementsPerLine > 0) {
      files[rel] = { maxLen, maxStatementsPerLine };
    }
  }

  const sorted: Record<string, FileLineCounts> = {};
  for (const key of Object.keys(files).sort()) {
    sorted[key] = files[key];
  }
  return { scannedFiles: results.length, files: sorted };
}

export function checkLineRules(
  measured: LineRulesMeasurement,
  baseline: Record<string, FileLineCounts>,
): string[] {
  assertPositiveScan("F3-SatirDuzeni", measured.scannedFiles);
  const violations: string[] = [];

  for (const [rel, counts] of Object.entries(measured.files)) {
    const base = Object.hasOwn(baseline, rel)
      ? baseline[rel]
      : { maxLen: 0, maxStatementsPerLine: 0 };
    if (counts.maxLen > base.maxLen) {
      violations.push(`${rel}: max-len ihlali artti (${counts.maxLen} > ${base.maxLen})`);
    }
    if (counts.maxStatementsPerLine > base.maxStatementsPerLine) {
      violations.push(
        `${rel}: max-statements-per-line ihlali artti (${counts.maxStatementsPerLine} > ${base.maxStatementsPerLine})`,
      );
    }
  }
  return violations;
}

export function lowerLineRulesBaseline(
  baseline: Record<string, FileLineCounts>,
  measured: Record<string, FileLineCounts>,
): { next: Record<string, FileLineCounts>; increases: string[] } {
  const increases: string[] = [];
  for (const [rel, counts] of Object.entries(measured)) {
    const base = Object.hasOwn(baseline, rel)
      ? baseline[rel]
      : { maxLen: 0, maxStatementsPerLine: 0 };
    if (counts.maxLen > base.maxLen) {
      increases.push(`${rel} maxLen: ${counts.maxLen} > ${base.maxLen}`);
    }
    if (counts.maxStatementsPerLine > base.maxStatementsPerLine) {
      increases.push(
        `${rel} maxStatementsPerLine: ${counts.maxStatementsPerLine} > ${base.maxStatementsPerLine}`,
      );
    }
  }
  if (increases.length > 0) {
    return { next: baseline, increases };
  }
  const next: Record<string, FileLineCounts> = {};
  for (const rel of Object.keys(measured).sort()) {
    const base = Object.hasOwn(baseline, rel)
      ? baseline[rel]
      : { maxLen: 0, maxStatementsPerLine: 0 };
    const maxLen = Math.min(base.maxLen, measured[rel].maxLen);
    const maxStatementsPerLine = Math.min(
      base.maxStatementsPerLine,
      measured[rel].maxStatementsPerLine,
    );
    if (maxLen > 0 || maxStatementsPerLine > 0) {
      next[rel] = { maxLen, maxStatementsPerLine };
    }
  }
  return { next, increases: [] };
}
