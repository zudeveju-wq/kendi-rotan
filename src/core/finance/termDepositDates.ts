import { isValidIsoDate } from "./cashflowEngine";

/**
 * Howard Hinnant'ın takvim algoritması ile YYYY-MM-DD tarihini gün sayısına çevirir.
 * Saat dilimi kayması ve Date.now() bağımlılığı olmadan saf aritmetik üretir.
 */
function isoToEpochDay(isoDate: string): number {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Geçersiz tarih biçimi: ${isoDate}`);
  }
  const [yStr, mStr, dStr] = isoDate.split("-");
  let y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function epochDayToIso(zInput: number): string {
  const z = zInput + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  let y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  y += m <= 2 ? 1 : 0;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function diffIsoDays(startDate: string, endDate: string): number {
  return isoToEpochDay(endDate) - isoToEpochDay(startDate);
}

export function addIsoDays(isoDate: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new Error("Gün sayısı tam sayı olmalıdır.");
  }
  return epochDayToIso(isoToEpochDay(isoDate) + days);
}
