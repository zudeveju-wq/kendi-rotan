import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkFileSizes, type FileSizeException } from "../scripts/karmasiklik/dosyaBoyu";
import { checkComplexity, measureComplexity } from "../scripts/karmasiklik/karmasiklikOlcum";
import { checkFolderPairs, measureFolderPairs } from "../scripts/karmasiklik/klasorBaglari";
import {
  checkDuplicates,
  measureDuplicates,
  type DuplicateBaseline,
} from "../scripts/karmasiklik/kopyaKod";
import { readJsonFile } from "../scripts/karmasiklik/ortak";
import {
  checkLineRules,
  measureLineRules,
  type FileLineCounts,
} from "../scripts/karmasiklik/satirDuzeni";
import { BASELINE_FILES } from "../scripts/karmasiklik/sinirDosyalari";

const ROOT = path.resolve(__dirname, "..");

describe("KR-KARMASIKLIK-01 — Depo Karmaşıklık Freni (F1–F5)", () => {
  it("F1: dosya boyu sınırı (src, tests, scripts, e2e, cron)", () => {
    const exceptions = readJsonFile<FileSizeException[]>(
      path.join(ROOT, BASELINE_FILES.fileSizeExceptions),
    );
    const result = checkFileSizes(ROOT, exceptions);
    expect(result.scannedFiles).toBeGreaterThan(0);
    expect(result.violations, result.violations.join("\n")).toEqual([]);
  });

  it("F2: src fonksiyon karmaşıklığı kayıtlı sınırları aşamaz", async () => {
    const baseline = readJsonFile<Record<string, number[]>>(
      path.join(ROOT, BASELINE_FILES.complexity),
    );
    const measured = await measureComplexity(ROOT);
    expect(measured.scannedFiles).toBeGreaterThan(0);
    const violations = checkComplexity(measured, baseline);
    expect(violations, violations.join("\n")).toEqual([]);
  }, 120_000);

  it("F3: satır düzeni (tek ifade ve 160 karakter) artamaz", async () => {
    const baseline = readJsonFile<Record<string, FileLineCounts>>(
      path.join(ROOT, BASELINE_FILES.lineRules),
    );
    const measured = await measureLineRules(ROOT);
    expect(measured.scannedFiles).toBeGreaterThan(0);
    const violations = checkLineRules(measured, baseline);
    expect(violations, violations.join("\n")).toEqual([]);
  }, 120_000);

  it("F4: jscpd kopya blok ve satır sayısı artamaz", () => {
    const baseline = readJsonFile<DuplicateBaseline>(
      path.join(ROOT, BASELINE_FILES.duplicates),
    );
    const measured = measureDuplicates(ROOT);
    expect(measured.scannedFiles).toBeGreaterThan(0);
    const violations = checkDuplicates(measured, baseline);
    expect(violations, violations.join("\n")).toEqual([]);
  }, 120_000);

  it("F5: madge karşılıklı klasör çiftleri artamaz (import type hariç)", async () => {
    const baseline = readJsonFile<string[]>(
      path.join(ROOT, BASELINE_FILES.folderPairs),
    );
    const measured = await measureFolderPairs(ROOT);
    expect(measured.scannedFiles).toBeGreaterThan(0);
    const violations = checkFolderPairs(measured, baseline);
    expect(violations, violations.join("\n")).toEqual([]);
  }, 120_000);
});
