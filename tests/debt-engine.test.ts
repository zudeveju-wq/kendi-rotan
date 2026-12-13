import { describe, expect, it } from "vitest";
import {
  DEBT_INSTITUTION_MAX_LEN,
  DEBT_MAX_RECORDS,
  applyDebtPayment,
  buildDebtIcsCalendar,
  closeDebtEarly,
  createDebtRecord,
  daysUntilDebtDue,
  daysUntilNextDueDay,
  deriveInstallmentAmounts,
  escapeIcsText,
  projectDebtLoadSixMonths,
  resolveNextDueDateIso,
  sanitizeDebts,
} from "@/core/finance";

describe("Saf borç ve taksit motoru (decimal.js)", () => {
  it("10000 / 3 taksit kuruş yuvarlamasında hayalet 0.01 TL bırakmadan paid_off kapanır", () => {
    const derived = deriveInstallmentAmounts({ totalAmount: "10000", installmentCount: 3 });
    expect(derived.totalAmount).toBe("10000.00");
    expect(derived.monthlyPayment).toBe("3333.33");

    const debt = createDebtRecord({
      id: "d-1",
      title: "Telefon Taksiti",
      kind: "installment",
      currency: "TRY",
      remainingAmount: derived.totalAmount,
      monthlyPayment: derived.monthlyPayment,
      totalInstallments: 3,
      remainingInstallments: 3,
      dueDay: 15,
      updatedAt: "2026-01-01T10:00:00.000Z",
    });

    // Varsayılan opt-in güvenlik kilitleri
    expect(debt.includeInNetWorth).toBe(true);
    expect(debt.autoPayEnabled).toBe(false);
    expect(debt.autoPostToCashflow).toBe(false);

    const p1 = applyDebtPayment(debt, debt.monthlyPayment!, {
      yearMonth: "2026-01",
      nowIso: "2026-01-15T10:00:00.000Z",
    });
    expect(p1.effectivePayment).toBe("3333.33");
    expect(p1.record.remainingAmount).toBe("6666.67");
    expect(p1.record.remainingInstallments).toBe(2);
    expect(p1.paidOff).toBe(false);

    const p2 = applyDebtPayment(p1.record, p1.record.monthlyPayment!, {
      yearMonth: "2026-02",
      nowIso: "2026-02-15T10:00:00.000Z",
    });
    expect(p2.effectivePayment).toBe("3333.33");
    expect(p2.record.remainingAmount).toBe("3333.34");
    expect(p2.record.remainingInstallments).toBe(1);
    expect(p2.paidOff).toBe(false);

    // Son taksit: 3333.33 değil tam kalan 3333.34 tahsil edilir
    const p3 = applyDebtPayment(p2.record, p2.record.monthlyPayment!, {
      yearMonth: "2026-03",
      nowIso: "2026-03-15T10:00:00.000Z",
    });
    expect(p3.effectivePayment).toBe("3333.34");
    expect(p3.record.remainingAmount).toBe("0.00");
    expect(p3.record.remainingInstallments).toBe(0);
    expect(p3.record.status).toBe("paid");
    expect(p3.record.closedReason).toBe("paid_off");
    expect(p3.record.processedMonths).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(p3.paidOff).toBe(true);
  });

  it("daysUntilNextDueDay ay sonu 28/29/30/31 kelepçeleme ve yıl geçişini doğru hesaplar", () => {
    expect(daysUntilNextDueDay(31, "2026-02-28")).toBe(0);
    expect(daysUntilNextDueDay(31, "2026-02-27")).toBe(1);
    // Artık yıl 2024 Şubat -> 29
    expect(daysUntilNextDueDay(31, "2024-02-28")).toBe(1);
    expect(daysUntilNextDueDay(31, "2024-02-29")).toBe(0);
    // Nisan 30 gün
    expect(daysUntilNextDueDay(31, "2026-04-30")).toBe(0);
    // Yıl geçişi: 2026-12-20 için ödeme günü 5 -> 2027-01-05 (16 gün)
    expect(daysUntilNextDueDay(5, "2026-12-20")).toBe(16);
  });

  it("6 aylık yük projeksiyonu taksiti biten borcu sonraki ayda düşürür ve freedMonthlyTry hesaplar", () => {
    const shortDebt = createDebtRecord({
      id: "d-short",
      title: "Kulaklık",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "2000.00",
      monthlyPayment: "1000.00",
      totalInstallments: 2,
      remainingInstallments: 2,
      dueDay: 10,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const longDebt = createDebtRecord({
      id: "d-long",
      title: "İhtiyaç Kredisi",
      kind: "loan",
      currency: "TRY",
      remainingAmount: "50000.00",
      monthlyPayment: "5000.00",
      dueDay: 20,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const proj = projectDebtLoadSixMonths([shortDebt, longDebt], "2026-01-05");
    expect(proj.months).toHaveLength(6);
    expect(proj.months[0]?.yearMonth).toBe("2026-01");
    expect(proj.months[0]?.totalMonthlyLoadTry).toBe("6000.00");
    expect(proj.months[1]?.yearMonth).toBe("2026-02");
    expect(proj.months[1]?.totalMonthlyLoadTry).toBe("6000.00");
    expect(proj.months[1]?.finishingDebts).toEqual([
      { id: "d-short", title: "Kulaklık", monthlyPaymentTry: "1000.00" },
    ]);
    expect(proj.months[1]?.freedMonthlyTry).toBe("1000.00");
    expect(proj.months[2]?.totalMonthlyLoadTry).toBe("5000.00");
    expect(proj.totalSixMonthLoadTry).toBe("32000.00");
    expect(proj.hasAnyFinishing).toBe(true);
  });

  it("closeDebtEarly('refunded') kalanı sıfırlar, gelecek yükten düşer ve processedMonths geçmişini korur", () => {
    const active = createDebtRecord({
      id: "d-ref",
      title: "Ceket",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "1500.00",
      monthlyPayment: "500.00",
      totalInstallments: 4,
      remainingInstallments: 3,
      processedMonths: ["2026-01"],
      updatedAt: "2026-01-10T00:00:00.000Z",
    });
    const closed = closeDebtEarly(active, "refunded", "2026-02-01T12:00:00.000Z");
    expect(closed.status).toBe("paid");
    expect(closed.closedReason).toBe("refunded");
    expect(closed.remainingAmount).toBe("0.00");
    expect(closed.remainingInstallments).toBe(0);
    expect(closed.processedMonths).toEqual(["2026-01"]);

    const proj = projectDebtLoadSixMonths([closed], "2026-02-02");
    expect(proj.totalSixMonthLoadTry).toBe("0.00");
  });

  it("debtIcsExport RFC 5545 biçimindedir, CRLF injection kaçışlar ve tutar sızdırmaz", () => {
    expect(escapeIcsText("A;B,C\r\nD\\E")).toBe("A\\;B\\,C\\nD\\\\E");
    const debt = createDebtRecord({
      id: "d-ics",
      title: "Ev Kredisi\r\nSUMMARY:SAHTE;X,Y",
      kind: "loan",
      currency: "TRY",
      remainingAmount: "987654.32",
      monthlyPayment: "12345.67",
      totalInstallments: 10,
      remainingInstallments: 4,
      dueDay: 15,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const ics = buildDebtIcsCalendar(debt, {
      asOfIsoDate: "2026-01-05",
      nowIso: "2026-01-05T08:00:00.000Z",
    });
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=15;COUNT=4\r\n");
    expect(ics).toContain("TRIGGER:-P3D\r\n");
    expect(ics).toContain("TRIGGER:PT9H\r\n");
    // CRLF injection önlenmiş olmalı
    expect(ics).not.toContain("\r\nSUMMARY:SAHTE");
    // Gizlilik: tutarlar .ics içinde asla yer almamalı
    expect(ics).not.toContain("987654");
    expect(ics).not.toContain("12345");
    expect(ics).not.toContain("TL");
  });

  it("negatif/bozuk girdiyi reddeder ve DEBT_MAX_RECORDS tavanını uygular", () => {
    expect(() =>
      createDebtRecord({
        id: "bad-1",
        title: "Negatif",
        kind: "loan",
        currency: "TRY",
        remainingAmount: "-100",
      }),
    ).toThrow();
    expect(() =>
      createDebtRecord({
        id: "bad-2",
        title: "Taksit",
        kind: "installment",
        currency: "TRY",
        remainingAmount: "100",
        totalInstallments: 3,
        remainingInstallments: 5,
      }),
    ).toThrow();

    const oversized = Array.from({ length: DEBT_MAX_RECORDS + 25 }, (_, i) => ({
      id: `d-${i}`,
      title: `Borç ${i}`,
      kind: "loan",
      currency: "TRY",
      remainingAmount: "100.00",
    }));
    const sanitized = sanitizeDebts([
      ...oversized,
      { id: "bad", title: "Eksik", kind: "loan", currency: "TRY", remainingAmount: -5 },
    ]);
    expect(sanitized).toHaveLength(DEBT_MAX_RECORDS);
  });

  it("firstDueDate: 2027-01-10 (bugün 2026-12-13) dueDay türetir, projeksiyon ve ICS takvimini Ocak 2027'den başlatır", () => {
    const debt = createDebtRecord({
      id: "d-future",
      title: "Koltuk Takımı",
      institution: "  Garanti BBVA  ",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "10000.00",
      monthlyPayment: "3333.33",
      totalInstallments: 3,
      remainingInstallments: 3,
      firstDueDate: "2027-01-10",
      updatedAt: "2026-12-13T09:00:00.000Z",
    });

    expect(debt.dueDay).toBe(10);
    expect(debt.firstDueDate).toBe("2027-01-10");
    expect(debt.institution).toBe("Garanti BBVA");
    expect(daysUntilDebtDue(debt, "2026-12-13")).toBe(28);
    expect(resolveNextDueDateIso(debt, "2026-12-13")).toBe("2027-01-10");

    const proj = projectDebtLoadSixMonths([debt], "2026-12-13");
    expect(proj.months[0]?.yearMonth).toBe("2026-12");
    expect(proj.months[0]?.totalMonthlyLoadTry).toBe("0.00");
    expect(proj.months[1]?.yearMonth).toBe("2027-01");
    expect(proj.months[1]?.totalMonthlyLoadTry).toBe("3333.33");
    expect(proj.months[2]?.totalMonthlyLoadTry).toBe("3333.33");
    expect(proj.months[3]?.totalMonthlyLoadTry).toBe("3333.34");
    expect(proj.totalSixMonthLoadTry).toBe("10000.00");

    const ics = buildDebtIcsCalendar(debt, {
      asOfIsoDate: "2026-12-13",
      nowIso: "2026-12-13T09:00:00.000Z",
    });
    expect(ics).toContain("DTSTART;VALUE=DATE:20270110\r\n");
    expect(ics).not.toContain("10000");
    expect(ics).not.toContain("3333");
  });

  it("firstDueDate geçmiş/cari ay (2026-12-10, bugün 2026-12-13) olduğunda 2026-12 dahil edilir ve institution tavanı uygulanır", () => {
    const debt = createDebtRecord({
      id: "d-current",
      title: "Tablet",
      institution: "A".repeat(DEBT_INSTITUTION_MAX_LEN + 20),
      kind: "installment",
      currency: "TRY",
      remainingAmount: "6000.00",
      monthlyPayment: "3000.00",
      totalInstallments: 2,
      remainingInstallments: 2,
      firstDueDate: "2026-12-10",
      updatedAt: "2026-12-13T09:00:00.000Z",
    });

    expect(debt.institution).toHaveLength(DEBT_INSTITUTION_MAX_LEN);
    expect(debt.dueDay).toBe(10);

    const proj = projectDebtLoadSixMonths([debt], "2026-12-13");
    expect(proj.months[0]?.yearMonth).toBe("2026-12");
    expect(proj.months[0]?.totalMonthlyLoadTry).toBe("3000.00");
    expect(proj.months[1]?.yearMonth).toBe("2027-01");
    expect(proj.months[1]?.totalMonthlyLoadTry).toBe("3000.00");

    // sanitizeDebts: 60 karakteri aşan institution elenir, firstDueDate/institution olmayan eski kayıt korunur
    const sanitized = sanitizeDebts([
      { id: "legacy", title: "Eski Borç", kind: "loan", currency: "TRY", remainingAmount: "500.00" },
      {
        id: "too-long-inst",
        title: "Uzun Kurum",
        institution: "B".repeat(DEBT_INSTITUTION_MAX_LEN + 1),
        kind: "loan",
        currency: "TRY",
        remainingAmount: "500.00",
      },
    ]);
    expect(sanitized.map((d) => d.id)).toEqual(["legacy"]);
  });

  it("deriveInstallmentAmounts son taksit kuruş farkını doğru hesaplar", () => {
    const res = deriveInstallmentAmounts({ totalAmount: "10000", installmentCount: 3 });
    expect(res.monthlyPayment).toBe("3333.33");
    expect(res.finalInstallmentAmount).toBe("3333.34");
  });

  it("daysUntilDebtDue cari ay processedMonths içindeyse veya firstDueDate gelecek aydaysa 0 yerine 31 döner", () => {
    const paidThisMonth = createDebtRecord({
      id: "d-paid-cur",
      title: "Aylık Taksit",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "3000.00",
      monthlyPayment: "1000.00",
      dueDay: 13,
      processedMonths: ["2026-12"],
      updatedAt: "2026-12-13T09:00:00.000Z",
    });
    expect(daysUntilDebtDue(paidThisMonth, "2026-12-13")).toBe(31);
    expect(resolveNextDueDateIso(paidThisMonth, "2026-12-13")).toBe("2027-01-13");

    const futureFirstDue = createDebtRecord({
      id: "d-next-month",
      title: "Kart Ekstresi",
      kind: "credit_card",
      currency: "TRY",
      remainingAmount: "15000.00",
      firstDueDate: "2027-01-13",
      processedMonths: [],
      updatedAt: "2026-12-13T09:00:00.000Z",
    });
    expect(daysUntilDebtDue(futureFirstDue, "2026-12-13")).toBe(31);
  });
});
