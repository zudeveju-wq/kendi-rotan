import { ESLint } from "eslint";
import { createRequire } from "node:module";
import { assertPositiveScan, normalizeRelPath } from "./ortak";

export const MAX_NEW_COMPLEXITY = 20;
export const UPDATE_CMD = "npm run karmasiklik:guncelle";

const require = createRequire(import.meta.url);
const tsParser = require("@typescript-eslint/parser") as ESLint.Options["overrideConfig"];

export interface ComplexityMeasurement {
  scannedFiles: number;
  files: Record<string, number[]>;
}

export function parseComplexityValue(message: string): number | null {
  const valueMatch = message.match(/complexity of (\d+)/);
  if (!valueMatch) return null;
  return Number(valueMatch[1]);
}

export function extractComplexityValuesFromResult(
  rel: string,
  messages: ReadonlyArray<{ ruleId: string | null; fatal?: boolean; line: number; column: number; message: string }>,
  parser: typeof parseComplexityValue = parseComplexityValue,
): number[] {
  const fatal = messages.find((m) => m.fatal);
  if (fatal) {
    throw new Error(`[F2-Karmasiklik] Ayristirma hatasi (${rel}:${fatal.line}:${fatal.column}): ${fatal.message}`);
  }
  const values: number[] = [];
  for (const m of messages) {
    if (m.ruleId !== "complexity") continue;
    const value = parser(m.message);
    if (value === null) {
      throw new Error(
        `[F2-Karmasiklik] Ayristirilamayan karmasiklik iletisi (${rel}:${m.line}:${m.column}): ${m.message}`,
      );
    }
    values.push(value);
  }
  return values.sort((a, b) => b - a);
}

export async function measureComplexity(
  root: string,
  patterns: readonly string[] = ["src/**/*.{ts,tsx}"],
): Promise<ComplexityMeasurement> {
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
          complexity: ["error", { max: MAX_NEW_COMPLEXITY }],
        },
      },
    ],
  });

  const results = await eslint.lintFiles([...patterns]);
  assertPositiveScan("F2-Karmasiklik", results.length);

  const raw: Record<string, number[]> = {};
  for (const res of results) {
    const rel = normalizeRelPath(root, res.filePath);
    const values = extractComplexityValuesFromResult(rel, res.messages);
    if (values.length > 0) {
      raw[rel] = values;
    }
  }

  const files: Record<string, number[]> = {};
  for (const key of Object.keys(raw).sort()) {
    files[key] = raw[key];
  }
  return { scannedFiles: results.length, files };
}

function compareSortedLists(
  allowed: readonly number[],
  actual: readonly number[],
): { increased: boolean; decreased: boolean } {
  let increased = false;
  let decreased = false;
  const len = Math.max(allowed.length, actual.length);
  for (let i = 0; i < len; i += 1) {
    const a = allowed[i];
    const b = actual[i];
    if (a === undefined && b !== undefined) {
      increased = true;
    } else if (b === undefined && a !== undefined) {
      decreased = true;
    } else if (a !== undefined && b !== undefined) {
      if (b > a) increased = true;
      else if (b < a) decreased = true;
    }
  }
  return { increased, decreased };
}

export function checkComplexity(
  measured: ComplexityMeasurement,
  baseline: Record<string, number[]>,
): string[] {
  assertPositiveScan("F2-Karmasiklik", measured.scannedFiles);
  const violations: string[] = [];
  const allFiles = Array.from(new Set([...Object.keys(baseline), ...Object.keys(measured.files)])).sort();

  for (const rel of allFiles) {
    const allowed = Object.hasOwn(baseline, rel) ? [...baseline[rel]].sort((a, b) => b - a) : [];
    const actual = Object.hasOwn(measured.files, rel) ? [...measured.files[rel]].sort((a, b) => b - a) : [];
    const { increased, decreased } = compareSortedLists(allowed, actual);
    if (increased) {
      violations.push(
        `Artis ${rel}: [${actual.join(", ")}] > kayitli [${allowed.join(", ")}] (yeni sinir <= ${MAX_NEW_COMPLEXITY})`,
      );
    } else if (decreased) {
      violations.push(
        `Dusus / gevsek kayit ${rel}: [${actual.join(", ")}] < kayitli [${allowed.join(", ")}] (${UPDATE_CMD} calistirin)`,
      );
    }
  }
  return violations;
}

export function lowerComplexityBaseline(
  baseline: Record<string, number[]>,
  measured: Record<string, number[]>,
): { next: Record<string, number[]>; increases: string[] } {
  const increases: string[] = [];
  for (const rel of Object.keys(measured).sort()) {
    const allowed = Object.hasOwn(baseline, rel) ? [...baseline[rel]].sort((a, b) => b - a) : [];
    const actual = [...measured[rel]].sort((a, b) => b - a);
    if (compareSortedLists(allowed, actual).increased) {
      increases.push(`${rel}: [${actual.join(", ")}] > kayitli [${allowed.join(", ")}]`);
    }
  }
  if (increases.length > 0) {
    return { next: baseline, increases };
  }
  const next: Record<string, number[]> = {};
  for (const rel of Object.keys(measured).sort()) {
    const vals = [...measured[rel]].sort((a, b) => b - a);
    if (vals.length > 0) {
      next[rel] = vals;
    }
  }
  return { next, increases: [] };
}
