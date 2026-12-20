/**
 * SW-T3-TIMER statik önbellek yazma denetimi.
 * Kapsam sınırı: doğrudan `.put(...)`, `["put"]`, `caches.open` ve `caches["open"]`/`caches['open']`
 * erişimlerini yakalar; yardımcı fonksiyon üzerinden dolaylı yazma statik denetimin sınırıdır.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SW_PATH = path.resolve(process.cwd(), "public/sw.js");
const NAVIGATE_HANDLERS = ["handleNavigateRequest", "readNavigateFallbackFromCache"] as const;

function stripJsComments(source: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function extractFunctionBody(source: string, fnName: string): string {
  const clean = stripJsComments(source);
  const pattern = new RegExp(`(?:async\\s+)?function\\s+${fnName}\\s*\\([^)]*\\)\\s*\\{`);
  const match = pattern.exec(clean);
  if (!match) {
    throw new Error(`Fonksiyon bulunamadı: ${fnName}`);
  }
  const openBraceIdx = match.index + match[0].length - 1;
  let depth = 0;
  let quote: string | null = null;
  for (let i = openBraceIdx; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quote) {
      if (ch === "\\" && i + 1 < clean.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return clean.slice(openBraceIdx + 1, i);
      }
    }
  }
  throw new Error(`Fonksiyon gövdesi kapanmadı: ${fnName}`);
}

function assertNavigateHandlersDoNotWriteCache(swSource: string): void {
  for (const fnName of NAVIGATE_HANDLERS) {
    const body = extractFunctionBody(swSource, fnName);
    if (/(\.put\s*\(|\[\s*["']put["']\s*\]\s*\()/.test(body)) {
      throw new Error(`${fnName} gövdesinde yasaklı .put( / ["put"]( önbellek yazması bulundu.`);
    }
    if (/\bcaches\s*(\.\s*open\b|\[\s*["']open["']\s*\])/.test(body)) {
      throw new Error(`${fnName} gövdesinde yasaklı caches.open / caches["open"] çağrısı bulundu.`);
    }
  }
}

describe("SW-T3-TIMER · public/sw.js gezinme dalları statik önbellek yazma denetimi", () => {
  const swSource = fs.readFileSync(SW_PATH, "utf8");

  it("public/sw.js içinde handleNavigateRequest ve readNavigateFallbackFromCache önbelleğe yazmaz; handleMarketPricesRequest meşru put içerir", () => {
    expect(() => assertNavigateHandlersDoNotWriteCache(swSource)).not.toThrow();

    const marketBody = extractFunctionBody(swSource, "handleMarketPricesRequest");
    expect(marketBody).toMatch(/\.put\s*\(/);
    expect(marketBody).toMatch(/\bcaches\s*\.\s*open\b/);
  });

  it("bellekteki kopyada handleNavigateRequest içine gecikmeli veya zincirli cache.put eklenince denetim kalır", () => {
    const target = /if\s*\(response\s*&&\s*typeof response\.status === "number"\s*&&\s*response\.status < 500\)\s*\{\r?\n\s*return response;/;
    expect(swSource).toMatch(target);
    const mutated = swSource.replace(
      target,
      (m) =>
        m.replace(
          "return response;",
          "void caches.open(CACHE_NAME).then((c) => c.put(request, response.clone()));\n      return response;",
        ),
    );
    expect(mutated).not.toBe(swSource);
    expect(() => assertNavigateHandlersDoNotWriteCache(mutated)).toThrow(
      /handleNavigateRequest gövdesinde yasaklı/,
    );
  });

  it("bellekteki kopyada readNavigateFallbackFromCache içine caches.open eklenince denetim kalır", () => {
    const mutated = swSource.replace(
      "const exact = await caches.match(request);",
      "const cache = await caches.open(CACHE_NAME); const exact = await cache.match(request);",
    );
    expect(mutated).not.toBe(swSource);
    expect(() => assertNavigateHandlersDoNotWriteCache(mutated)).toThrow(
      /readNavigateFallbackFromCache gövdesinde yasaklı/,
    );
  });

  it("bellekteki kopyada köşeli erişimle caches['open'], caches[\"open\"] veya cache[\"put\"] kullanılınca denetim kalır", () => {
    const mutatedOpenSingle = swSource.replace(
      "const exact = await caches.match(request);",
      "const cache = await caches['open'](CACHE_NAME); const exact = await cache.match(request);",
    );
    expect(mutatedOpenSingle).not.toBe(swSource);
    expect(() => assertNavigateHandlersDoNotWriteCache(mutatedOpenSingle)).toThrow(
      /readNavigateFallbackFromCache gövdesinde yasaklı/,
    );

    const mutatedOpenDouble = swSource.replace(
      "const exact = await caches.match(request);",
      'const cache = await caches["open"](CACHE_NAME); const exact = await cache.match(request);',
    );
    expect(mutatedOpenDouble).not.toBe(swSource);
    expect(() => assertNavigateHandlersDoNotWriteCache(mutatedOpenDouble)).toThrow(
      /readNavigateFallbackFromCache gövdesinde yasaklı/,
    );

    const mutatedPutDouble = swSource.replace(
      "const exact = await caches.match(request);",
      'await cache["put"](request, response.clone()); const exact = await caches.match(request);',
    );
    expect(mutatedPutDouble).not.toBe(swSource);
    expect(() => assertNavigateHandlersDoNotWriteCache(mutatedPutDouble)).toThrow(
      /readNavigateFallbackFromCache gövdesinde yasaklı/,
    );

    const mutatedWhitespace = swSource.replace(
      "const exact = await caches.match(request);",
      "const cache = await caches[ 'open' ](CACHE_NAME); await cache[ \"put\" ](request, response.clone()); const exact = await cache.match(request);",
    );
    expect(mutatedWhitespace).not.toBe(swSource);
    expect(() => assertNavigateHandlersDoNotWriteCache(mutatedWhitespace)).toThrow(
      /readNavigateFallbackFromCache gövdesinde yasaklı/,
    );
  });
});
