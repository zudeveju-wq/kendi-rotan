import path from "node:path";
import {
  lowerComplexityBaseline,
  measureComplexity,
  type ComplexityMeasurement,
} from "./karmasiklikOlcum";
import {
  lowerLineRulesBaseline,
  measureLineRules,
  type FileLineCounts,
  type LineRulesMeasurement,
} from "./satirDuzeni";
import {
  lowerDuplicatesBaseline,
  measureDuplicates,
  type DuplicateBaseline,
  type DuplicateMeasurement,
} from "./kopyaKod";
import {
  lowerFolderPairsBaseline,
  measureFolderPairs,
  type FolderPairsMeasurement,
} from "./klasorBaglari";
import { readJsonFile, writeJsonFile } from "./ortak";

export const BASELINE_FILES = {
  fileSizeExceptions: "scripts/karmasiklik/dosya-boyu-istisnalari.json",
  complexity: "scripts/karmasiklik/karmasiklik-sinirlari.json",
  lineRules: "scripts/karmasiklik/satir-duzeni-sinirlari.json",
  duplicates: "scripts/karmasiklik/kopya-kod-sinirlari.json",
  folderPairs: "scripts/karmasiklik/klasor-baglari-sinirlari.json",
} as const;

export interface UpdateBaselineInput {
  complexity: ComplexityMeasurement;
  lineRules: LineRulesMeasurement;
  duplicates: DuplicateMeasurement;
  folderPairs: FolderPairsMeasurement;
}

export interface UpdateBaselineResult {
  updated: boolean;
  increases: string[];
}

export function applyMonotonicBaselineUpdate(
  root: string,
  measured: UpdateBaselineInput,
): UpdateBaselineResult {
  const cPath = path.join(root, BASELINE_FILES.complexity);
  const lPath = path.join(root, BASELINE_FILES.lineRules);
  const dPath = path.join(root, BASELINE_FILES.duplicates);
  const fPath = path.join(root, BASELINE_FILES.folderPairs);

  const cBase = readJsonFile<Record<string, number[]>>(cPath);
  const lBase = readJsonFile<Record<string, FileLineCounts>>(lPath);
  const dBase = readJsonFile<DuplicateBaseline>(dPath);
  const fBase = readJsonFile<string[]>(fPath);

  const cRes = lowerComplexityBaseline(cBase, measured.complexity.files);
  const lRes = lowerLineRulesBaseline(lBase, measured.lineRules.files);
  const dRes = lowerDuplicatesBaseline(dBase, measured.duplicates);
  const fRes = lowerFolderPairsBaseline(fBase, measured.folderPairs.pairs);

  const increases = [
    ...cRes.increases.map((m) => `F2: ${m}`),
    ...lRes.increases.map((m) => `F3: ${m}`),
    ...dRes.increases.map((m) => `F4: ${m}`),
    ...fRes.increases.map((m) => `F5: ${m}`),
  ];

  if (increases.length > 0) {
    return { updated: false, increases };
  }

  writeJsonFile(cPath, cRes.next);
  writeJsonFile(lPath, lRes.next);
  writeJsonFile(dPath, dRes.next);
  writeJsonFile(fPath, fRes.next);
  return { updated: true, increases: [] };
}

export async function runBaselineUpdate(root: string): Promise<UpdateBaselineResult> {
  const [complexity, lineRules, folderPairs] = await Promise.all([
    measureComplexity(root),
    measureLineRules(root),
    measureFolderPairs(root),
  ]);
  const duplicates = measureDuplicates(root);
  return applyMonotonicBaselineUpdate(root, {
    complexity,
    lineRules,
    duplicates,
    folderPairs,
  });
}
