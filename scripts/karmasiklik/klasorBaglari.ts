import path from "node:path";
import madge from "madge";
import { assertPositiveScan } from "./ortak";

export interface FolderPairsMeasurement {
  scannedFiles: number;
  pairs: string[];
}

export async function measureFolderPairs(
  root: string,
  targetDir = "src",
  tsConfigRel = "tsconfig.json",
): Promise<FolderPairsMeasurement> {
  const targetAbs = path.join(root, targetDir);
  const tsConfigAbs = path.join(root, tsConfigRel);
  const result = await madge(targetAbs, {
    fileExtensions: ["ts", "tsx"],
    tsConfig: tsConfigAbs,
    detectiveOptions: {
      ts: { skipTypeImports: true },
      tsx: { skipTypeImports: true },
    },
  });

  const graph = result.obj();
  const files = Object.keys(graph);
  assertPositiveScan("F5-KlasorBaglari", files.length);

  const edges = new Set<string>();
  for (const [from, deps] of Object.entries(graph)) {
    const fromDir = path.posix.dirname(from.split("\\").join("/"));
    for (const to of deps) {
      const toDir = path.posix.dirname(to.split("\\").join("/"));
      if (fromDir !== toDir) {
        edges.add(`${fromDir} -> ${toDir}`);
      }
    }
  }

  const pairs = new Set<string>();
  for (const edge of edges) {
    const [a, b] = edge.split(" -> ");
    if (edges.has(`${b} -> ${a}`)) {
      pairs.add([a, b].sort().join(" <-> "));
    }
  }

  return { scannedFiles: files.length, pairs: [...pairs].sort() };
}

export function checkFolderPairs(
  measured: FolderPairsMeasurement,
  allowedPairs: readonly string[],
): string[] {
  assertPositiveScan("F5-KlasorBaglari", measured.scannedFiles);
  const allowed = new Set(allowedPairs);
  const violations: string[] = [];
  for (const pair of measured.pairs) {
    if (!allowed.has(pair)) {
      violations.push(`Yeni karsilikli klasor baglantisi: ${pair}`);
    }
  }
  return violations;
}

export function lowerFolderPairsBaseline(
  baseline: readonly string[],
  measuredPairs: readonly string[],
): { next: string[]; increases: string[] } {
  const allowed = new Set(baseline);
  const increases = measuredPairs.filter((pair) => !allowed.has(pair));
  if (increases.length > 0) {
    return { next: [...baseline], increases };
  }
  const current = new Set(measuredPairs);
  return { next: [...baseline].filter((pair) => current.has(pair)).sort(), increases: [] };
}
