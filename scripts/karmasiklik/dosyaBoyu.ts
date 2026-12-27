import fs from "node:fs";
import path from "node:path";
import { assertPositiveScan, collectFilesWithExt, countLines, normalizeRelPath } from "./ortak";

export const DEFAULT_MAX_FILE_LINES = 400;
export const HARD_MAX_FILE_LINES = 500;

export interface FileSizeException {
  file: string;
  reason: string;
  closingTask: string;
  maxLines: number;
}

export interface FileSizeTarget {
  dir: string;
  extensions: ReadonlySet<string>;
}

export const FILE_SIZE_TARGETS: readonly FileSizeTarget[] = [
  { dir: "src", extensions: new Set([".ts", ".tsx"]) },
  { dir: "tests", extensions: new Set([".ts", ".tsx"]) },
  { dir: "scripts", extensions: new Set([".py", ".ps1", ".ts", ".mjs", ".js"]) },
  { dir: "e2e", extensions: new Set([".ts"]) },
  { dir: "cron", extensions: new Set([".py"]) },
];

export interface FileSizeCheckResult {
  scannedFiles: number;
  violations: string[];
}

function validateExceptionEntry(entry: FileSizeException, index: number): string[] {
  const errs: string[] = [];
  const label = `istisna[${index}]`;
  if (!entry || typeof entry !== "object") {
    return [`${label}: gecersiz kayit`];
  }
  if (typeof entry.file !== "string" || entry.file.trim() === "") {
    errs.push(`${label}: dosya alani bos`);
  }
  if (typeof entry.reason !== "string" || entry.reason.trim() === "") {
    errs.push(`${label} (${entry.file || "?"}): neden alani bos`);
  }
  if (typeof entry.closingTask !== "string" || entry.closingTask.trim() === "") {
    errs.push(`${label} (${entry.file || "?"}): kapanis isi alani bos`);
  }
  if (
    typeof entry.maxLines !== "number" ||
    !Number.isInteger(entry.maxLines) ||
    entry.maxLines <= DEFAULT_MAX_FILE_LINES ||
    entry.maxLines > HARD_MAX_FILE_LINES
  ) {
    errs.push(
      `${label} (${entry.file || "?"}): azami satir ${DEFAULT_MAX_FILE_LINES + 1}..${HARD_MAX_FILE_LINES} araliginda olmalidir (gelen: ${String(entry.maxLines)})`,
    );
  }
  return errs;
}

export function checkFileSizes(
  root: string,
  exceptions: readonly FileSizeException[],
  targets: readonly FileSizeTarget[] = FILE_SIZE_TARGETS,
): FileSizeCheckResult {
  const violations: string[] = [];
  const seenFiles = new Set<string>();
  const exceptionMap = new Map<string, FileSizeException>();

  for (let i = 0; i < exceptions.length; i += 1) {
    const entry = exceptions[i];
    violations.push(...validateExceptionEntry(entry, i));
    if (typeof entry.file !== "string" || entry.file.trim() === "") continue;
    const norm = entry.file.split("\\").join("/").replace(/^\.\//, "");
    if (seenFiles.has(norm)) {
      violations.push(`istisna (${norm}): yinelenen kayit`);
      continue;
    }
    seenFiles.add(norm);
    exceptionMap.set(norm, { ...entry, file: norm });
  }

  const allFiles: string[] = [];
  for (const target of targets) {
    allFiles.push(...collectFilesWithExt(root, target.dir, target.extensions));
  }
  assertPositiveScan("F1-DosyaBoyu", allFiles.length);

  const lineCountByRel = new Map<string, number>();
  for (const fullPath of allFiles) {
    const rel = normalizeRelPath(root, fullPath);
    const lines = countLines(fs.readFileSync(fullPath, "utf8"));
    lineCountByRel.set(rel, lines);

    const ex = exceptionMap.get(rel);
    if (!ex) {
      if (lines > DEFAULT_MAX_FILE_LINES) {
        violations.push(`${rel}: ${lines} satir (sinir <= ${DEFAULT_MAX_FILE_LINES})`);
      }
      continue;
    }
    if (lines > ex.maxLines) {
      violations.push(`${rel}: ${lines} satir (istisna siniri <= ${ex.maxLines})`);
    }
  }

  for (const [norm, ex] of exceptionMap.entries()) {
    const fullPath = path.join(root, norm);
    const lines = lineCountByRel.get(norm);
    if (lines === undefined) {
      if (!fs.existsSync(fullPath)) {
        violations.push(`istisna (${ex.file}): dosya bulunamadi (gereksiz kayit)`);
      } else {
        const diskLines = countLines(fs.readFileSync(fullPath, "utf8"));
        if (diskLines <= DEFAULT_MAX_FILE_LINES) {
          violations.push(`istisna (${ex.file}): ${diskLines} satir <= ${DEFAULT_MAX_FILE_LINES} (gereksiz kayit)`);
        } else if (diskLines > ex.maxLines) {
          violations.push(`${ex.file}: ${diskLines} satir (istisna siniri <= ${ex.maxLines})`);
        }
      }
      continue;
    }
    if (lines <= DEFAULT_MAX_FILE_LINES) {
      violations.push(`istisna (${ex.file}): ${lines} satir <= ${DEFAULT_MAX_FILE_LINES} (gereksiz kayit)`);
    }
  }

  return { scannedFiles: allFiles.length, violations };
}
