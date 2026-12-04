import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import {
  PRIVACY_MASK,
  buildImportFileFingerprint,
  buildQuickHolding,
  buildVaultImportPlan,
  createNetWorthSnapshot,
  formatMoney,
  importTransactionsFromCsv,
  mergeNetWorthSnapshot,
  parseCsvToImportRows,
  type ImportBatchResult,
} from "@/core/finance";

function messagesOf(result: ImportBatchResult): string[] {
  return result.invalidRows.flatMap((row) => row.issues.map((issue) => issue.message));
}

describe("Satır/sütun kaynak izi", () => {
  it("bozuk hücrenin dosya satırını, sütununu, başlığını ve ham değerini yazar", () => {
    const csv = ["Tarih;Sembol;Birim Fiyat;Islem Tipi;Adet", ...Array.from({ length: 12 }, () => ""), "2026-03-01;THYAO;abc;ALIS;1"].join("\n");
    const parsed = parseCsvToImportRows(csv);
    expect(parsed[0]?.fileRowNumber).toBe(14);
    expect(parsed[0]?.cells?.[2]).toMatchObject({
      rowNumber: 14,
      columnIndex: 3,
      columnHeader: "Birim Fiyat",
      rawValue: "abc",
    });

    const result = importTransactionsFromCsv(csv);
    expect(result.summary.importedCount).toBe(0);
    expect(result.invalidRows[0]?.rowNumber).toBe(1);
    expect(messagesOf(result)).toContain("Satır 14, Sütun 3 (Birim Fiyat): Geçersiz sayısal değer 'abc'");
  });

  it("tarih, miktar, fiyat, para birimi ve eksik alanı koordinatla raporlar", () => {
    const csv = [
      "Tarih;Sembol;Birim Fiyat;Islem Tipi;Adet;Para Birimi",
      "2026-13-01;THYAO;10;ALIS;1;TRY",
      "2026-03-02;ASELS;10;ALIS;0;TRY",
      "2026-03-03;GARAN;-4;ALIS;1;TRY",
      "2026-03-04;AKBNK;10;ALIS;1;GBP",
      "2026-03-05;;10;ALIS;1;TRY",
    ].join("\n");
    const found = messagesOf(importTransactionsFromCsv(csv));
    expect(found).toContain("Satır 2, Sütun 1 (Tarih): Geçersiz tarih '2026-13-01'");
    expect(found).toContain("Satır 3, Sütun 5 (Adet): Geçersiz miktar '0'");
    expect(found).toContain("Satır 4, Sütun 3 (Birim Fiyat): Geçersiz fiyat '-4'");
    expect(found).toContain("Satır 5, Sütun 6 (Para Birimi): Desteklenmeyen para birimi 'GBP'");
    expect(found).toContain("Satır 6, Sütun 2 (Sembol): Eksik zorunlu alan");
  });

  it("şüpheli tutarı satırı silmeden uyarı olarak bırakır", () => {
    const csv = ["Tarih;Sembol;Islem Tipi;Adet;Birim Fiyat", "2026-03-01;THYAO;ALIS;1;1000000000000"].join("\n");
    const result = importTransactionsFromCsv(csv);
    expect(result.summary.importedCount).toBe(1);
    expect(result.summary.invalidCount).toBe(0);
    expect(result.imported[0]?.warnings[0]?.message).toContain("Şüpheli tutar");
    expect(result.imported[0]?.warnings[0]?.rawValue).toBe("1000000000000");
  });
});

describe("İçe aktarma idempotensi ve kasa planı", () => {
  it("aynı dosya ikinci kez yüklenince kayıt çoğaltmaz ve atlanan satırı raporlar", () => {
    const lf = ["Tarih;Sembol;Islem Tipi;Adet;Birim Fiyat", "2026-04-01;THYAO;ALIS;2;10,50", "2026-04-02;ASELS;ALIS;-1;8"].join("\n");
    const crlf = lf.replace(/\n/g, "\r\n");
    expect(buildImportFileFingerprint(lf)).toBe(buildImportFileFingerprint(crlf));

    const first = importTransactionsFromCsv(lf);
    expect(first.summary.importedCount).toBe(1);
    expect(first.summary.invalidCount).toBe(1);
    const ledger = new Set(first.imported.map((tx) => tx.fingerprint));

    const second = importTransactionsFromCsv(crlf, {
      existingFileFingerprints: [first.fileFingerprint ?? ""],
    });
    expect(second.summary.importedCount).toBe(0);
    expect(second.summary.duplicateCount).toBe(1);
    expect(second.skippedDuplicates[0]?.reason).toBe("DUPLICATE_FILE");
    expect(second.summary.invalidCount).toBe(1);

    const plan = buildVaultImportPlan(second);
    expect(plan.transactions).toHaveLength(0);
    expect(plan.acceptedCount).toBe(0);
    expect(plan.skippedCount).toBe(1);
    expect(plan.blockedInvalidCount).toBe(1);
    for (const tx of buildVaultImportPlan(first).transactions) {
      expect(ledger.has(tx.fingerprint)).toBe(true);
      expect(tx.symbol).not.toBe("ASELS");
    }
  });
});

describe("decimal.js hassasiyeti ve gizlilik maskesi", () => {
  it("0.1 x 0.2 notional değerini ikili kayan nokta olmadan üretir ve maskeler", () => {
    const csv = ["Tarih;Sembol;Islem Tipi;Adet;Birim Fiyat", "2026-05-01;THYAO;ALIS;0.1;0.2"].join("\n");
    const tx = importTransactionsFromCsv(csv).imported[0];
    expect(tx?.notional).toBe("0.02000000");
    expect(formatMoney(tx?.notional ?? "0", "TRY", true)).toBe(PRIVACY_MASK);
    expect(formatMoney(buildQuickHolding("CASH_ADD", "0,30").marketValueTry, "TRY", false)).toBe("0,30 TL");
  });

  it("aynı aylık snapshot parmak izini ikinci kez eklemez", () => {
    const snap = createNetWorthSnapshot("2026-12", "1234,50");
    const merged = mergeNetWorthSnapshot([snap], createNetWorthSnapshot("2026-12", "1234,50"));
    expect(merged.skipped).toBe(true);
    expect(merged.snapshots).toHaveLength(1);
    expect(formatMoney(snap.netWorth, "TRY", true)).toBe(PRIVACY_MASK);
  });

  it("gizlilik modunda hızlı giriş tutarını DOM'a sızdırmaz", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(QuickEntryPanel, {
          initialKind: "NET_WORTH_SNAPSHOT",
          initialSnapshots: [createNetWorthSnapshot("2026-12", "123456.78")],
        }),
      ),
    );
    expect(html).toContain(PRIVACY_MASK);
    expect(html).toContain("kr-touch-target");
    expect(html).toContain("kr-tabular");
    expect(html).not.toContain("123456");
    expect(html).not.toContain("123.456,78");
  });

  it("içe aktarma önizlemesi hatalı satırı koordinat ve ham değerle listeler", () => {
    const html = renderToStaticMarkup(createElement(TrCalculatorsPanel, { initialTab: "CSV" }));
    expect(html).toContain("Satır 4, Sütun 5 (Adet): Geçersiz miktar");
    expect(html).toContain("-5");
    expect(html).toContain('data-testid="csv-commit-button"');
  });
});
