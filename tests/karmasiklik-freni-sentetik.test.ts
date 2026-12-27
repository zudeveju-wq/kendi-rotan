import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkFileSizes, type FileSizeException } from "../scripts/karmasiklik/dosyaBoyu";
import {
  checkComplexity,
  extractComplexityValuesFromResult,
  lowerComplexityBaseline,
  measureComplexity,
  UPDATE_CMD,
} from "../scripts/karmasiklik/karmasiklikOlcum";
import { checkFolderPairs, measureFolderPairs } from "../scripts/karmasiklik/klasorBaglari";
import { checkDuplicates, measureDuplicates } from "../scripts/karmasiklik/kopyaKod";
import { readJsonFile, writeJsonFile } from "../scripts/karmasiklik/ortak";
import { checkLineRules, measureLineRules } from "../scripts/karmasiklik/satirDuzeni";
import { applyMonotonicBaselineUpdate, BASELINE_FILES } from "../scripts/karmasiklik/sinirDosyalari";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeRel(root: string, rel: string, content: string): void {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function makeLines(count: number): string {
  return Array.from({ length: count }, (_, i) => `export const v${i} = ${i};`).join("\n");
}

function makeComplexFn(name: string, branches: number): string {
  const ifs = Array.from({ length: branches }, (_, i) => `  if (x === ${i}) return ${i};`).join("\n");
  return `export function ${name}(x: number): number {\n${ifs}\n  return -1;\n}\n`;
}

function makeArrowBody(branches: number): string {
  const ifs = Array.from({ length: branches }, (_, i) => `  if (x === ${i}) return ${i};`).join("\n");
  return `(x: number): number => {\n${ifs}\n  return -1;\n}`;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("KR-KARMASIKLIK-01 — Sentetik Kabul Testleri (K1–K6, EK6)", () => {
  it("K1: F1 dosya boyu istisna kuralları", () => {
    const root = makeTempDir("kr-f1-");
    const targets = [{ dir: "src", extensions: new Set([".ts"]) }];

    writeRel(root, "src/unlisted.ts", makeLines(401));
    expect(checkFileSizes(root, [], targets).violations.length).toBeGreaterThan(0);

    fs.rmSync(path.join(root, "src/unlisted.ts"));
    writeRel(root, "src/ok450.ts", makeLines(450));
    const validEx: FileSizeException[] = [
      { file: "src/ok450.ts", reason: "Gecici bolme", closingTask: "KR-BOL-01", maxLines: 450 },
    ];
    expect(checkFileSizes(root, validEx, targets).violations).toEqual([]);

    const over500: FileSizeException[] = [
      { file: "src/ok450.ts", reason: "Gecici", closingTask: "KR-BOL-01", maxLines: 501 },
    ];
    expect(checkFileSizes(root, over500, targets).violations.length).toBeGreaterThan(0);

    const emptyReason: FileSizeException[] = [
      { file: "src/ok450.ts", reason: "   ", closingTask: "KR-BOL-01", maxLines: 450 },
    ];
    expect(checkFileSizes(root, emptyReason, targets).violations.length).toBeGreaterThan(0);

    writeRel(root, "src/ok450.ts", makeLines(400));
    expect(checkFileSizes(root, validEx, targets).violations.length).toBeGreaterThan(0);
  });

  it("K2 (EK6): dosya başına büyükten küçüğe karmaşıklık listesi kuralları", async () => {
    const root = makeTempDir("kr-f2-");

    // kayitsiz dosyada 20 -> yesil, 21 -> kirmizi (artis)
    writeRel(root, "src/a.ts", makeComplexFn("fn20", 19));
    expect(checkComplexity(await measureComplexity(root), {})).toEqual([]);
    writeRel(root, "src/a.ts", makeComplexFn("fn21", 20));
    expect(checkComplexity(await measureComplexity(root), {}).join("\n")).toMatch(/Artis/);

    // [29] -> [29] yesil; [30] ve [29, 21] kirmizi (artis)
    writeRel(root, "src/a.ts", makeComplexFn("fn29", 28));
    expect(checkComplexity(await measureComplexity(root), { "src/a.ts": [29] })).toEqual([]);
    writeRel(root, "src/a.ts", makeComplexFn("fn30", 29));
    expect(checkComplexity(await measureComplexity(root), { "src/a.ts": [29] }).join("\n")).toMatch(/Artis/);
    writeRel(root, "src/a.ts", `${makeComplexFn("fn29", 28)}\n${makeComplexFn("fn21", 20)}`);
    expect(checkComplexity(await measureComplexity(root), { "src/a.ts": [29] }).join("\n")).toMatch(/Artis/);

    // [29, 22] -> [28] ve [24, 22] -> [23, 22]: kirmizi (dusus, komut adi iletide); komut sonrasi yesil
    writeRel(root, "src/a.ts", makeComplexFn("fn28", 27));
    const m28 = await measureComplexity(root);
    const vDrop1 = checkComplexity(m28, { "src/a.ts": [29, 22] });
    expect(vDrop1.join("\n")).toContain(UPDATE_CMD);
    const l1 = lowerComplexityBaseline({ "src/a.ts": [29, 22] }, m28.files);
    expect(l1.increases).toEqual([]);
    expect(checkComplexity(m28, l1.next)).toEqual([]);

    writeRel(root, "src/a.ts", `${makeComplexFn("fn23", 22)}\n${makeComplexFn("fn22", 21)}`);
    const m2322 = await measureComplexity(root);
    expect(checkComplexity(m2322, { "src/a.ts": [24, 22] }).join("\n")).toContain(UPDATE_CMD);
    const l2 = lowerComplexityBaseline({ "src/a.ts": [24, 22] }, m2322.files);
    expect(l2.increases).toEqual([]);
    expect(checkComplexity(m2322, l2.next)).toEqual([]);

    // [57] -> 57'lik 20'ye iner, komut kosar, sonra yeni 56 -> kirmizi (artis)
    writeRel(root, "src/a.ts", makeComplexFn("old57", 19));
    const m20 = await measureComplexity(root);
    const lAfter57 = lowerComplexityBaseline({ "src/a.ts": [57] }, m20.files);
    expect(lAfter57.increases).toEqual([]);
    expect(lAfter57.next).toEqual({});
    writeRel(root, "src/a.ts", makeComplexFn("new56", 55));
    expect(checkComplexity(await measureComplexity(root), lAfter57.next).join("\n")).toMatch(/Artis/);

    // [29, 22] -> [25, 24] (toplam dusmus, ikinci deger buyumus): kirmizi (artis), komut yazmaz
    writeRel(root, "src/a.ts", `${makeComplexFn("f25", 24)}\n${makeComplexFn("f24", 23)}`);
    const m2524 = await measureComplexity(root);
    expect(checkComplexity(m2524, { "src/a.ts": [29, 22] }).join("\n")).toMatch(/Artis/);
    const lBlocked = lowerComplexityBaseline({ "src/a.ts": [29, 22] }, m2524.files);
    expect(lBlocked.increases.length).toBeGreaterThan(0);
    expect(lBlocked.next).toEqual({ "src/a.ts": [29, 22] });

    // islevlerin dosyadaki yeri degisir -> yesil
    writeRel(root, "src/a.ts", `${makeComplexFn("f24", 23)}\n${makeComplexFn("f25", 24)}`);
    expect(checkComplexity(await measureComplexity(root), { "src/a.ts": [25, 24] })).toEqual([]);
  }, 60_000);

  it("EK6: private ok alanı, parantezli ok özelliği, useCallback çifti, kurucu ve get doğru değerle ölçülür", async () => {
    const root = makeTempDir("kr-ek6-syntax-");
    const ifs = (n: number) => Array.from({ length: n }, (_, i) => `    if (x === ${i}) return ${i};`).join("\n");
    writeRel(
      root,
      "src/forms.ts",
      [
        "const useCallback = <T>(f: T): T => f;",
        "export class Box {",
        `  private arrowField = ${makeArrowBody(20)};`,
        `  constructor(x: number) {\n${Array.from({ length: 21 }, (_, i) => `    if (x === ${i}) this.v = ${i};`).join("\n")}\n  }`,
        "  v = 0;",
        `  get value() { const x = this.v;\n${ifs(22)}\n    return -1;\n  }`,
        "}",
        `export const obj = { parenArrow: (${makeArrowBody(23)}) };`,
        `export function Hooks() {`,
        `  const c1 = useCallback(${makeArrowBody(24)});`,
        `  const c2 = useCallback(${makeArrowBody(25)});`,
        "  return [c1, c2];",
        "}",
        "",
      ].join("\n"),
    );
    const measured = await measureComplexity(root);
    // Elle hesaplanan beklenen degerler (branches + 1): 26, 25, 24, 23, 22, 21
    expect(measured.files).toEqual({ "src/forms.ts": [26, 25, 24, 23, 22, 21] });
  }, 60_000);

  it("K3: F3 tek satırda iki ifade, 161 karakterlik kod satırı ve uzun metin dizesi", async () => {
    const root = makeTempDir("kr-f3-");
    writeRel(root, "src/two.ts", "export function f() { const a = 1; const b = 2; return a + b; }\n");
    expect(checkLineRules(await measureLineRules(root, ["src/**/*.ts"]), {}).length).toBeGreaterThan(0);

    fs.rmSync(path.join(root, "src/two.ts"));
    const longCode = `export const sum = ${Array.from({ length: 40 }, (_, i) => `v${i}`).join(" + ")}; // 161+\n`;
    expect(longCode.length).toBeGreaterThan(160);
    writeRel(root, "src/long.ts", longCode);
    expect(checkLineRules(await measureLineRules(root, ["src/**/*.ts"]), {}).length).toBeGreaterThan(0);

    fs.rmSync(path.join(root, "src/long.ts"));
    writeRel(root, "src/str.ts", `export const msg = "${"a".repeat(200)}";\n`);
    expect(checkLineRules(await measureLineRules(root, ["src/**/*.ts"]), {})).toEqual([]);
  }, 60_000);

  it("K4: F4 src içine eklenen kopya blok kırmızı verir", () => {
    const root = makeTempDir("kr-f4-");
    const block = [
      "export function computeSample(inputValue: number, factorValue: number): number {",
      "  const stepOne = inputValue * factorValue + 1;",
      "  const stepTwo = stepOne * factorValue + 2;",
      "  const stepThree = stepTwo * factorValue + 3;",
      "  const stepFour = stepThree * factorValue + 4;",
      "  const stepFive = stepFour * factorValue + 5;",
      "  const stepSix = stepFive * factorValue + 6;",
      "  const stepSeven = stepSix * factorValue + 7;",
      "  const stepEight = stepSeven * factorValue + 8;",
      "  const stepNine = stepEight * factorValue + 9;",
      "  return stepNine + stepOne + stepTwo;",
      "}",
      "",
    ].join("\n");
    writeRel(root, ".jscpd.json", fs.readFileSync(path.resolve(__dirname, "..", ".jscpd.json"), "utf8"));
    writeRel(root, "src/orig.ts", block);
    const base = measureDuplicates(root, "src", undefined, path.resolve(__dirname, ".."));
    expect(base.clones).toBe(0);

    writeRel(root, "src/copy.ts", block.replace("computeSample", "computeSampleCopy"));
    const after = measureDuplicates(root, "src", undefined, path.resolve(__dirname, ".."));
    expect(checkDuplicates(after, { maxClones: base.clones, maxDuplicatedLines: base.duplicatedLines }).length).toBeGreaterThan(0);
  }, 60_000);

  it("K5: F5 ters yönde değer importu kırmızı, yalnız import type yeşil", async () => {
    const root = makeTempDir("kr-f5-");
    writeRel(root, "tsconfig.json", JSON.stringify({ compilerOptions: { target: "ES2022", moduleResolution: "bundler" } }));
    writeRel(root, "src/a/one.ts", "import { bVal } from '../b/two';\nexport type AType = { n: number };\nexport const aVal = bVal + 1;\n");
    writeRel(root, "src/b/two.ts", "import type { AType } from '../a/one';\nexport const bVal = 1;\nexport const typed: AType = { n: 1 };\n");
    expect(checkFolderPairs(await measureFolderPairs(root), [])).toEqual([]);

    writeRel(root, "src/b/two.ts", "import { aVal } from '../a/one';\nexport const bVal = 1;\nexport const sum = aVal + 1;\n");
    expect(checkFolderPairs(await measureFolderPairs(root), []).length).toBeGreaterThan(0);
  }, 60_000);

  it("K6: güncelleme işlevi yalnız düşürür, artışta dosyayı değiştirmez", () => {
    const root = makeTempDir("kr-f6-");
    writeJsonFile(path.join(root, BASELINE_FILES.complexity), { "src/x.ts": [25] });
    writeJsonFile(path.join(root, BASELINE_FILES.lineRules), { "src/x.ts": { maxLen: 2, maxStatementsPerLine: 1 } });
    writeJsonFile(path.join(root, BASELINE_FILES.duplicates), { maxClones: 10, maxDuplicatedLines: 100 });
    writeJsonFile(path.join(root, BASELINE_FILES.folderPairs), ["a <-> b"]);

    const ok = applyMonotonicBaselineUpdate(root, {
      complexity: { scannedFiles: 1, files: { "src/x.ts": [22] } },
      lineRules: { scannedFiles: 1, files: { "src/x.ts": { maxLen: 1, maxStatementsPerLine: 0 } } },
      duplicates: { scannedFiles: 1, clones: 8, duplicatedLines: 80 },
      folderPairs: { scannedFiles: 1, pairs: [] },
    });
    expect(ok.updated).toBe(true);
    expect(readJsonFile<Record<string, number[]>>(path.join(root, BASELINE_FILES.complexity))).toEqual({
      "src/x.ts": [22],
    });

    const rejected = applyMonotonicBaselineUpdate(root, {
      complexity: { scannedFiles: 1, files: { "src/x.ts": [23] } },
      lineRules: { scannedFiles: 1, files: { "src/x.ts": { maxLen: 1, maxStatementsPerLine: 0 } } },
      duplicates: { scannedFiles: 1, clones: 8, duplicatedLines: 80 },
      folderPairs: { scannedFiles: 1, pairs: [] },
    });
    expect(rejected.updated).toBe(false);
    expect(rejected.increases.length).toBeGreaterThan(0);
    expect(readJsonFile<Record<string, number[]>>(path.join(root, BASELINE_FILES.complexity))).toEqual({
      "src/x.ts": [22],
    });
  });

  it("D2: ayrıştırılamayan karmaşıklık iletisi ve fatal parse hatası kırmızı verir", async () => {
    expect(() =>
      extractComplexityValuesFromResult("src/x.ts", [
        { ruleId: "complexity", line: 1, column: 1, message: "Tanimsiz ileti bicimi" },
      ]),
    ).toThrow(/Ayristirilamayan karmasiklik iletisi/);

    const root = makeTempDir("kr-d2-");
    writeRel(root, "src/broken.ts", "export function ( {");
    await expect(measureComplexity(root)).rejects.toThrow(/Ayristirma hatasi/);
    await expect(measureLineRules(root, ["src/**/*.ts"])).rejects.toThrow(/Ayristirma hatasi/);
  }, 60_000);

  it("D6: guncelle.ts alt süreç olarak düşüşte 0 + indirir, artışta ≠0 + dosyaları değiştirmez", () => {
    const repoRoot = path.resolve(__dirname, "..");
    const viteNode = path.join(repoRoot, "node_modules", "vite-node", "vite-node.mjs");
    const script = path.join(repoRoot, "scripts", "karmasiklik", "guncelle.ts");
    const root = makeTempDir("kr-d6-");
    writeRel(root, "tsconfig.json", JSON.stringify({ compilerOptions: { target: "ES2022", moduleResolution: "bundler" } }));
    writeRel(root, ".jscpd.json", fs.readFileSync(path.join(repoRoot, ".jscpd.json"), "utf8"));
    writeRel(root, "src/fn.ts", makeComplexFn("alpha", 21));
    writeRel(root, "tests/t.test.ts", "export const t = 1;\n");
    writeRel(root, "e2e/e.spec.ts", "export const e = 1;\n");
    writeJsonFile(path.join(root, BASELINE_FILES.complexity), { "src/fn.ts": [25] });
    writeJsonFile(path.join(root, BASELINE_FILES.lineRules), {});
    writeJsonFile(path.join(root, BASELINE_FILES.duplicates), { maxClones: 0, maxDuplicatedLines: 0 });
    writeJsonFile(path.join(root, BASELINE_FILES.folderPairs), []);

    const downRun = spawnSync(process.execPath, [viteNode, script, "--root", root], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    expect(downRun.status, downRun.stderr).toBe(0);
    expect(readJsonFile<Record<string, number[]>>(path.join(root, BASELINE_FILES.complexity))).toEqual({
      "src/fn.ts": [22],
    });

    writeRel(root, "src/fn.ts", makeComplexFn("alpha", 23));
    const jsonPaths = [
      BASELINE_FILES.complexity,
      BASELINE_FILES.lineRules,
      BASELINE_FILES.duplicates,
      BASELINE_FILES.folderPairs,
    ].map((rel) => path.join(root, rel));
    const before = jsonPaths.map((p) => fs.readFileSync(p, "utf8"));
    const upRun = spawnSync(process.execPath, [viteNode, script, "--root", root], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const after = jsonPaths.map((p) => fs.readFileSync(p, "utf8"));
    expect(upRun.status).not.toBe(0);
    expect(after).toEqual(before);
  }, 60_000);

  it("0 dosya taranırsa kontroller kırmızı verir", () => {
    const empty = makeTempDir("kr-empty-");
    expect(() => checkFileSizes(empty, [], [{ dir: "src", extensions: new Set([".ts"]) }])).toThrow(/0 dosya/);
    expect(() => checkComplexity({ scannedFiles: 0, files: {} }, {})).toThrow(/0 dosya/);
    expect(() => checkLineRules({ scannedFiles: 0, files: {} }, {})).toThrow(/0 dosya/);
    expect(() => checkDuplicates({ scannedFiles: 0, clones: 0, duplicatedLines: 0 }, { maxClones: 0, maxDuplicatedLines: 0 })).toThrow(/0 dosya/);
    expect(() => checkFolderPairs({ scannedFiles: 0, pairs: [] }, [])).toThrow(/0 dosya/);
  });
});
