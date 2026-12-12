const WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

interface ZonedClock {
  weekday: string;
  minutes: number;
  hhmm: string;
}

interface ContinuousVenue {
  timeZone: string;
  openMin: number;
  closeMin: number;
}

const EUROPE_VENUES: Readonly<Record<string, ContinuousVenue>> = {
  DE: { timeZone: "Europe/Berlin", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  F: { timeZone: "Europe/Berlin", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  PA: { timeZone: "Europe/Paris", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  AS: { timeZone: "Europe/Amsterdam", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  BR: { timeZone: "Europe/Brussels", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  MC: { timeZone: "Europe/Madrid", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  MI: { timeZone: "Europe/Rome", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  VI: { timeZone: "Europe/Vienna", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  AT: { timeZone: "Europe/Vienna", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  HE: { timeZone: "Europe/Helsinki", openMin: 10 * 60, closeMin: 18 * 60 + 30 },
  SW: { timeZone: "Europe/Zurich", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  L: { timeZone: "Europe/London", openMin: 8 * 60, closeMin: 16 * 60 + 30 },
  IL: { timeZone: "Europe/London", openMin: 8 * 60, closeMin: 16 * 60 + 30 },
  LS: { timeZone: "Europe/Lisbon", openMin: 8 * 60, closeMin: 16 * 60 + 30 },
  ST: { timeZone: "Europe/Stockholm", openMin: 9 * 60, closeMin: 17 * 60 + 30 },
  CO: { timeZone: "Europe/Copenhagen", openMin: 9 * 60, closeMin: 17 * 60 },
  OL: { timeZone: "Europe/Oslo", openMin: 9 * 60, closeMin: 16 * 60 + 20 },
};

const SPLIT_VENUES: Readonly<Record<string, { timeZone: string; windows: ReadonlyArray<readonly [number, number]> }>> = {
  T: { timeZone: "Asia/Tokyo", windows: [[9 * 60, 11 * 60 + 30], [12 * 60 + 30, 15 * 60]] },
  HK: { timeZone: "Asia/Hong_Kong", windows: [[9 * 60 + 30, 12 * 60], [13 * 60, 16 * 60]] },
  SS: { timeZone: "Asia/Shanghai", windows: [[9 * 60 + 30, 11 * 60 + 30], [13 * 60, 15 * 60]] },
  SZ: { timeZone: "Asia/Shanghai", windows: [[9 * 60 + 30, 11 * 60 + 30], [13 * 60, 15 * 60]] },
  KS: { timeZone: "Asia/Seoul", windows: [[9 * 60, 15 * 60 + 30]] },
  KQ: { timeZone: "Asia/Seoul", windows: [[9 * 60, 15 * 60 + 30]] },
  TW: { timeZone: "Asia/Taipei", windows: [[9 * 60, 13 * 60 + 30]] },
  AX: { timeZone: "Australia/Sydney", windows: [[10 * 60, 16 * 60]] },
  TO: { timeZone: "America/Toronto", windows: [[9 * 60 + 30, 16 * 60]] },
};

function zonedClock(now: Date, timeZone: string): ZonedClock | null {
  if (Number.isNaN(now.getTime())) return null;
  const bag = new Map(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const weekday = bag.get("weekday") ?? "";
  const hour = Number(bag.get("hour"));
  const minute = Number(bag.get("minute"));
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return {
    weekday,
    minutes: hour * 60 + minute,
    hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

function isWeekdayWindow(now: Date, timeZone: string, openMin: number, closeMin: number): boolean {
  const clock = zonedClock(now, timeZone);
  if (!clock || !WEEKDAYS.has(clock.weekday)) return false;
  return clock.minutes >= openMin && clock.minutes <= closeMin;
}

function isWeekdayWindows(
  now: Date,
  timeZone: string,
  windows: ReadonlyArray<readonly [number, number]>,
): boolean {
  const clock = zonedClock(now, timeZone);
  if (!clock || !WEEKDAYS.has(clock.weekday)) return false;
  return windows.some(([openMin, closeMin]) => clock.minutes >= openMin && clock.minutes <= closeMin);
}

export function formatIstanbulHhmm(now: Date): string {
  return zonedClock(now, "Europe/Istanbul")?.hhmm ?? "--:--";
}

/** BIST nakit seansi: Europe/Istanbul hafta ici 09:55–18:15. */
export function isBistSessionOpen(now: Date): boolean {
  return isWeekdayWindow(now, "Europe/Istanbul", 9 * 60 + 55, 18 * 60 + 15);
}

/** NYSE/NASDAQ: America/New_York hafta ici 09:30–16:00, yaz/kis saati Intl ile. */
export function isUsCashSessionOpen(now: Date): boolean {
  return isWeekdayWindow(now, "America/New_York", 9 * 60 + 30, 16 * 60);
}

export function isCryptoAlwaysOpen(): boolean {
  return true;
}

/** Europe/Istanbul saat diliminde hafta ici (Pzt-Cum) mi? */
export function isIstanbulWeekday(now: Date): boolean {
  const clock = zonedClock(now, "Europe/Istanbul");
  return clock !== null && WEEKDAYS.has(clock.weekday);
}

function exchangeSuffix(symbol: string): string | null {
  const match = /\.([A-Z]{1,4})$/.exec(symbol.trim().toUpperCase());
  return match ? match[1] : null;
}

function indexSessionOpen(symbol: string, now: Date): boolean | null {
  if (symbol === "^GSPC" || symbol === "^DJI" || symbol === "^IXIC" || symbol === "^NDX" || symbol === "^RUT") {
    return isUsCashSessionOpen(now);
  }
  if (symbol === "^XU100" || symbol === "^XU030") return isBistSessionOpen(now);
  if (symbol === "^FTSE") return isWeekdayWindow(now, "Europe/London", 8 * 60, 16 * 60 + 30);
  if (symbol === "^GDAXI" || symbol === "^STOXX50E" || symbol === "^FCHI") {
    return isWeekdayWindow(now, "Europe/Berlin", 9 * 60, 17 * 60 + 30);
  }
  if (symbol === "^AEX") return isWeekdayWindow(now, "Europe/Amsterdam", 9 * 60, 17 * 60 + 30);
  if (symbol === "^N225") return isWeekdayWindows(now, "Asia/Tokyo", SPLIT_VENUES.T.windows);
  if (symbol === "^HSI") return isWeekdayWindows(now, "Asia/Hong_Kong", SPLIT_VENUES.HK.windows);
  if (symbol.startsWith("^")) return isUsCashSessionOpen(now);
  return null;
}

/** Sembol ekine gore ABD, Avrupa veya Asya nakit seansi. */
export function isListedSessionOpen(symbol: string, now: Date): boolean {
  const clean = symbol.trim().toUpperCase();
  const index = indexSessionOpen(clean, now);
  if (index !== null) return index;
  const suffix = exchangeSuffix(clean);
  if (suffix === "IS") return isBistSessionOpen(now);
  const europe = suffix ? EUROPE_VENUES[suffix] : undefined;
  if (europe) return isWeekdayWindow(now, europe.timeZone, europe.openMin, europe.closeMin);
  const split = suffix ? SPLIT_VENUES[suffix] : undefined;
  if (split) return isWeekdayWindows(now, split.timeZone, split.windows);
  if (/^[A-Z][A-Z0-9.-]{0,14}$/.test(clean)) return isUsCashSessionOpen(now);
  return false;
}
