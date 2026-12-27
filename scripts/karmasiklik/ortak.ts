import fs from "node:fs";
import path from "node:path";

export function normalizeRelPath(root: string, filePath: string): string {
  return path.relative(root, filePath).split(path.sep).join("/");
}

export function countLines(content: string): number {
  return content.split(/\r?\n/).length;
}

export function collectFilesWithExt(
  root: string,
  dir: string,
  extensions: ReadonlySet<string>,
): string[] {
  const fullDir = path.join(root, dir);
  if (!fs.existsSync(fullDir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const fullPath = path.join(fullDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesWithExt(root, path.join(dir, entry.name), extensions));
    } else if (extensions.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results.sort((a, b) => normalizeRelPath(root, a).localeCompare(normalizeRelPath(root, b)));
}

export function readJsonFile<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

export function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function assertPositiveScan(label: string, count: number): void {
  if (count <= 0) {
    throw new Error(`[${label}] Hic dosya taranamadi (0 dosya = kirmizi).`);
  }
}
