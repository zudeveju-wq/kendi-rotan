import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { assertPositiveScan } from "./ortak";

export interface DuplicateBaseline {
  maxClones: number;
  maxDuplicatedLines: number;
}

export interface DuplicateMeasurement {
  scannedFiles: number;
  clones: number;
  duplicatedLines: number;
}

interface JscpdReport {
  duplicates?: unknown[];
  statistics?: {
    total?: {
      sources?: number;
      duplicatedLines?: number;
    };
  };
}

function resolveJscpdEntry(cwd: string): string {
  const candidates = [
    path.join(cwd, "node_modules", "jscpd", "run-jscpd.js"),
    path.join(process.cwd(), "node_modules", "jscpd", "run-jscpd.js"),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error("node_modules/jscpd/run-jscpd.js bulunamadi.");
  }
  return found;
}

export function measureDuplicates(
  root: string,
  targetDir = "src",
  configPath = path.join(root, ".jscpd.json"),
  outputBaseDir = process.cwd(),
): DuplicateMeasurement {
  const tmpOut = fs.mkdtempSync(path.join(outputBaseDir, ".tmp-jscpd-"));
  try {
    const absTarget = path.join(root, targetDir);
    const entry = resolveJscpdEntry(root);
    const args = [entry, "--config", configPath, "--output", tmpOut, absTarget];
    const run = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: "utf8",
    });
    const reportPath = path.join(tmpOut, "jscpd-report.json");
    if (!fs.existsSync(reportPath)) {
      throw new Error(
        `jscpd raporu uretilemedi (exit ${String(run.status)}): ${run.stderr || run.stdout}`,
      );
    }
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as JscpdReport;
    const scannedFiles = report.statistics?.total?.sources ?? 0;
    assertPositiveScan("F4-KopyaKod", scannedFiles);
    return {
      scannedFiles,
      clones: report.duplicates?.length ?? 0,
      duplicatedLines: report.statistics?.total?.duplicatedLines ?? 0,
    };
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
}

export function checkDuplicates(
  measured: DuplicateMeasurement,
  baseline: DuplicateBaseline,
): string[] {
  assertPositiveScan("F4-KopyaKod", measured.scannedFiles);
  const violations: string[] = [];
  if (measured.clones > baseline.maxClones) {
    violations.push(`Kopya blok sayisi artti (${measured.clones} > ${baseline.maxClones})`);
  }
  if (measured.duplicatedLines > baseline.maxDuplicatedLines) {
    violations.push(
      `Kopya satir sayisi artti (${measured.duplicatedLines} > ${baseline.maxDuplicatedLines})`,
    );
  }
  return violations;
}

export function lowerDuplicatesBaseline(
  baseline: DuplicateBaseline,
  measured: DuplicateMeasurement,
): { next: DuplicateBaseline; increases: string[] } {
  const increases: string[] = [];
  if (measured.clones > baseline.maxClones) {
    increases.push(`clones: ${measured.clones} > ${baseline.maxClones}`);
  }
  if (measured.duplicatedLines > baseline.maxDuplicatedLines) {
    increases.push(`duplicatedLines: ${measured.duplicatedLines} > ${baseline.maxDuplicatedLines}`);
  }
  if (increases.length > 0) {
    return { next: baseline, increases };
  }
  return {
    next: {
      maxClones: Math.min(baseline.maxClones, measured.clones),
      maxDuplicatedLines: Math.min(baseline.maxDuplicatedLines, measured.duplicatedLines),
    },
    increases: [],
  };
}
