import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  findFxRateOnOrBefore,
  parsePositiveNumeric,
  recordAssetQuotePokaYoke,
  resolveNeonHttpEndpoint,
  type SqlExecutor,
  type SqlParam,
} from "@/core/db";

const ROOT = path.resolve(__dirname, "..");

describe("Neon Semasi ve DB Poka-Yoke Kurallari", () => {
  it("schema.sql tum 7 zorunlu tabloyu icerir ve yalnizca NUMERIC kullanir", () => {
    const schemaPath = path.join(ROOT, "src", "core", "db", "schema.sql");
    const sql = fs.readFileSync(schemaPath, "utf8");

    const requiredTables = [
      "devices",
      "assets",
      "fx_rates",
      "cpi_rates",
      "transactions",
      "cashflows",
      "fire_settings",
    ];
    for (const table of requiredTables) {
      expect(
        new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+${table}\\b`, "i").test(sql),
        `schema.sql icinde ${table} tablosu eksik`,
      ).toBe(true);
    }

    // FLOAT, REAL, DOUBLE PRECISION kesinlikle yasak (yorum satirlari haric)
    const ddlWithoutComments = sql.replace(/--.*$/gm, "");
    expect(/\b(FLOAT|REAL|DOUBLE\s+PRECISION)\b/i.test(ddlWithoutComments)).toBe(false);
    expect(/\bNUMERIC\s*\(/i.test(ddlWithoutComments)).toBe(true);
    expect(/\bstale_since\b/i.test(ddlWithoutComments)).toBe(true);
  });

  it("parsePositiveNumeric sifir, negatif ve NaN girdileri reddeder", () => {
    expect(parsePositiveNumeric("312.45", 4)).toBe("312.4500");
    expect(parsePositiveNumeric("36,485", 6)).toBe("36.485000");
    expect(parsePositiveNumeric(0)).toBeNull();
    expect(parsePositiveNumeric("0")).toBeNull();
    expect(parsePositiveNumeric("-12.5")).toBeNull();
    expect(parsePositiveNumeric("NaN")).toBeNull();
    expect(parsePositiveNumeric("Infinity")).toBeNull();
    expect(parsePositiveNumeric("")).toBeNull();
  });

  it("recordAssetQuotePokaYoke gecersiz fiyatta last_price kolonuna dokunmaz ve stale_since yazar", async () => {
    const calls: Array<{ sql: string; params: ReadonlyArray<SqlParam> }> = [];
    const mockExec: SqlExecutor = async (sql, params = []) => {
      calls.push({ sql, params });
      return { rows: [], rowCount: 1 };
    };

    const staleRes = await recordAssetQuotePokaYoke(mockExec, {
      symbol: "THYAO.IS",
      market: "BIST",
      currency: "TRY",
      priceSource: "yahoo",
      rawPrice: 0,
      asOfIso: "2026-03-10T09:15:00.000Z",
      errorReason: "zero_price",
    });

    expect(staleRes).toEqual({ updated: false, stale: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/COALESCE\s*\(\s*stale_since/i);
    expect(calls[0].sql).not.toMatch(/last_price\s*=/i);

    const freshRes = await recordAssetQuotePokaYoke(mockExec, {
      symbol: "THYAO.IS",
      market: "BIST",
      currency: "TRY",
      priceSource: "yahoo",
      rawPrice: "318.25",
      asOfIso: "2026-03-10T09:30:00.000Z",
    });

    expect(freshRes).toEqual({ updated: true, stale: false });
    expect(calls).toHaveLength(2);
    expect(calls[1].sql).toMatch(/stale_since\s*=\s*NULL/i);
    expect(calls[1].params[3]).toBe("318.25000000");
  });

  it("findFxRateOnOrBefore eksik tarih icin <= parametreli fallback sorgusu calistirir", async () => {
    const calls: Array<{ sql: string; params: ReadonlyArray<SqlParam> }> = [];
    const mockExec: SqlExecutor = async (sql, params = []) => {
      calls.push({ sql, params });
      return {
        rows: [
          {
            base_currency: "USD",
            quote_currency: "TRY",
            rate_date: "2026-03-06",
            rate: "36.310000",
            source: "tcmb_historical",
            stale_since: null,
            updated_at: "2026-03-06T15:30:00Z",
          } as never,
        ],
        rowCount: 1,
      };
    };

    const row = await findFxRateOnOrBefore(mockExec, "USD", "2026-03-08");
    expect(row?.rate_date).toBe("2026-03-06");
    expect(row?.rate).toBe("36.310000");
    expect(calls[0].sql).toMatch(/rate_date\s*<=\s*\$3::date/i);
    expect(calls[0].params).toEqual(["USD", "TRY", "2026-03-08"]);
  });

  it("resolveNeonHttpEndpoint baglanti dizesini ifsa etmeden HTTP ucunu turetir", () => {
    expect(resolveNeonHttpEndpoint("postgresql://example.invalid/neondb")).toBe(
      "https://example.invalid/sql",
    );
    expect(() => resolveNeonHttpEndpoint("not-a-valid-url")).toThrow(/Gecersiz DATABASE_URL/);
  });

  it("cron Python dosyalari <= 400 satirdir", () => {
    const cronDir = path.join(ROOT, "cron");
    const stack = [cronDir];
    while (stack.length > 0) {
      const current = stack.pop()!;
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else if (entry.name.endsWith(".py")) {
          const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/).length;
          expect(lines, `${path.relative(ROOT, fullPath)} 400 satiri asti`).toBeLessThanOrEqual(400);
        }
      }
    }
  });
});
