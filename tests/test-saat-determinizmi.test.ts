import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TESTS_DIR = path.resolve(process.cwd(), "tests");
const SELF_FILE = "test-saat-determinizmi.test.ts";

const MARKET_SYNC_CALL_RE = /\b(?:refreshMarketPrices|syncMarketPricesFromApi)\s*\(/;
const PRICE_AS_OF_RE = /\bpriceAsOf\b/;
const ISO_TIMESTAMP_LITERAL_RE = /["']\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z["']/;
const SET_SYSTEM_TIME_RE = /\bsetSystemTime\s*\(/;

export function findClockDependentTestsWithoutFixedTime(testsDir: string): string[] {
  const entries = fs.readdirSync(testsDir, { withFileTypes: true });
  const offenders: string[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".test.ts") || entry.name === SELF_FILE) {
      continue;
    }
    const fullPath = path.join(testsDir, entry.name);
    const content = fs.readFileSync(fullPath, "utf8");

    const usesMarketSync = MARKET_SYNC_CALL_RE.test(content);
    const usesFixedPriceAsOf = PRICE_AS_OF_RE.test(content) && ISO_TIMESTAMP_LITERAL_RE.test(content);
    if (usesMarketSync && usesFixedPriceAsOf && !SET_SYSTEM_TIME_RE.test(content)) {
      offenders.push(`tests/${entry.name}`);
    }
  }

  return offenders.sort();
}

describe("Mimari koruma · Sabit tarihli piyasa testlerinde saat determinizmi", () => {
  it("refreshMarketPrices/syncMarketPricesFromApi ve ISO priceAsOf kullanan her test setSystemTime içermelidir", () => {
    const offenders = findClockDependentTestsWithoutFixedTime(TESTS_DIR);
    expect(
      offenders,
      offenders.length > 0
        ? `Saat sabitlemesi (setSystemTime) eksik piyasa test dosyaları: ${offenders.join(", ")}`
        : undefined,
    ).toEqual([]);
  });
});
