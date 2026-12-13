import { resolveDueDateInMonth } from "./debtSchedule";
import type { DebtRecord } from "./debtTypes";
import { shiftYearMonth } from "./recurringCashflowEngine";

/**
 * RFC 5545 metin kacisi: backslash, noktali virgul, virgul ve satir sonlarini (CRLF injection) kacislar.
 */
export function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\r\n/g, "\\n")
    .replace(/\r/g, "\\n")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function toIcsCompactDate(isoDate: string): string {
  return isoDate.replace(/-/g, "");
}

function toIcsUtcStamp(nowIso: string): string {
  const parsed = Date.parse(nowIso);
  const d = Number.isNaN(parsed) ? new Date(0) : new Date(parsed);
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${day}T${hh}${mm}${ss}Z`;
}

function sanitizeUidPart(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "debt";
}

function buildDebtVEventLines(
  debt: DebtRecord,
  asOfIsoDate: string,
  dtStamp: string,
): string[] {
  if (!debt.dueDay || debt.status !== "active" || debt.deletedAt) return [];

  const currentYm = asOfIsoDate.slice(0, 7);
  const currentDue = resolveDueDateInMonth(currentYm, debt.dueDay);
  const startIso =
    currentDue >= asOfIsoDate && !debt.processedMonths.includes(currentYm)
      ? currentDue
      : resolveDueDateInMonth(shiftYearMonth(currentYm, 1), debt.dueDay);

  const countSuffix =
    typeof debt.remainingInstallments === "number" && debt.remainingInstallments > 0
      ? `;COUNT=${debt.remainingInstallments}`
      : "";

  // Kilit ekrani gizliligi: SUMMARY ve DESCRIPTION alanlarinda ASLA parasal tutar yazilmaz.
  const summary = escapeIcsText(`Ödeme günü: ${debt.title}`);
  const description = escapeIcsText(
    "Kendi Rotan hatırlatıcısı. Gizlilik nedeniyle tutar bilgisi takvim etkinliğinde yer almaz.",
  );

  return [
    "BEGIN:VEVENT",
    `UID:kendi-rotan-debt-${sanitizeUidPart(debt.id)}@kendirotan.local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;VALUE=DATE:${toIcsCompactDate(startIso)}`,
    `RRULE:FREQ=MONTHLY;BYMONTHDAY=${debt.dueDay}${countSuffix}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    "BEGIN:VALARM",
    "TRIGGER:-P3D",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText("Ödeme gününe 3 gün kaldı.")}`,
    "END:VALARM",
    "BEGIN:VALARM",
    "TRIGGER:PT9H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText("Bugün planlı ödeme günü.")}`,
    "END:VALARM",
    "END:VEVENT",
  ];
}

/**
 * Bir veya daha fazla borc kaydi icin RFC 5545 uyumlu, tutar sizdirmayan .ics icerigi uretir.
 */
export function buildDebtIcsCalendar(
  debts: DebtRecord | ReadonlyArray<DebtRecord>,
  options: { asOfIsoDate: string; nowIso?: string },
): string {
  const list = Array.isArray(debts) ? debts : [debts];
  const dtStamp = toIcsUtcStamp(options.nowIso ?? `${options.asOfIsoDate}T00:00:00.000Z`);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kendi Rotan//Borc Hatirlatici//TR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const debt of list) {
    lines.push(...buildDebtVEventLines(debt, options.asOfIsoDate, dtStamp));
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
