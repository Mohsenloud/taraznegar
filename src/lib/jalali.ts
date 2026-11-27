/**
 * Pure Jalali (Shamsi) calendar utilities shared across server and client.
 */

export function toEnglishDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function isJalaliLeapYear(jy: number): boolean {
  const breaks = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
    2192, 2262, 2324, 2394, 2456, 3178,
  ];
  let jp = breaks[0];
  let jump = 0;
  for (let i = 1; i < breaks.length; i++) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    jp = jm;
  }
  let n = jy - jp;
  if (jump - n < 6) {
    n = n - jump + Math.floor((jump + 4) / 33) * 33;
  }
  let leap = (((n + 1) % 33) - 1) % 4;
  if (leap === -1) leap = 4;
  return leap === 0;
}

export function getJalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  const jy2 = jy - 979;
  const jm2 = jm - 1;
  const jd2 = jd - 1;

  let jDayNo =
    365 * jy2 + Math.floor(jy2 / 33) * 8 + Math.floor(((jy2 % 33) + 3) / 4);
  for (let i = 0; i < jm2; ++i) {
    jDayNo += i < 6 ? 31 : 30;
  }
  jDayNo += jd2;

  let gDayNo = jDayNo + 79;

  let gy = 1600 + 400 * Math.floor(gDayNo / 146097);
  gDayNo %= 146097;

  let leap = true;
  if (gDayNo >= 36525) {
    gDayNo--;
    gy += 100 * Math.floor(gDayNo / 36524);
    gDayNo %= 36524;

    if (gDayNo >= 365) {
      gDayNo++;
    } else {
      leap = false;
    }
  }

  gy += 4 * Math.floor(gDayNo / 1461);
  gDayNo %= 1461;

  if (gDayNo >= 366) {
    leap = false;
    gDayNo--;
    gy += Math.floor(gDayNo / 365);
    gDayNo %= 365;
  }

  const gDaysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (let i = 0; i < 12; i++) {
    if (gDayNo < gDaysInMonth[i]) {
      gm = i + 1;
      break;
    }
    gDayNo -= gDaysInMonth[i];
  }
  const gd = gDayNo + 1;
  return [gy, gm, gd];
}

export function gregorianToJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const gDaysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const jDaysInMonth = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29];

  const gy2 = gy - 1600;
  const gm2 = gm - 1;
  const gd2 = gd - 1;

  let gDayNo =
    365 * gy2 +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400);

  for (let i = 0; i < gm2; ++i) gDayNo += gDaysInMonth[i];
  if (gm2 > 1 && ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0)) {
    gDayNo++;
  }
  gDayNo += gd2;

  let jDayNo = gDayNo - 79;
  const jNp = Math.floor(jDayNo / 12053);
  jDayNo %= 12053;

  let jy = 979 + 33 * jNp + 4 * Math.floor(jDayNo / 1461);
  jDayNo %= 1461;

  if (jDayNo >= 366) {
    jy += Math.floor((jDayNo - 1) / 365);
    jDayNo = (jDayNo - 1) % 365;
  }

  let jm = 0;
  let jd = 0;
  for (let i = 0; i < 11 && jDayNo >= jDaysInMonth[i]; ++i) {
    jDayNo -= jDaysInMonth[i];
    jm = i + 1;
  }
  jm = jm + 1;
  jd = jDayNo + 1;

  return [jy, jm, jd];
}

export function getTodayJalali(): [number, number, number] {
  const now = new Date();
  return gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function formatJalaliString(jy: number, jm: number, jd: number): string {
  return `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
}

export function getTodayJalaliString(): string {
  const [jy, jm, jd] = getTodayJalali();
  return formatJalaliString(jy, jm, jd);
}

/**
 * Normalizes a date value (Jalali string with Persian/English digits,
 * single-digit months/days, `-` separator, or Gregorian Date/string)
 * into a canonical zero-padded `YYYY/MM/DD` Jalali date string.
 * Returns `fallback` (default: empty string) if unparseable.
 */
export function normalizeJalaliDate(raw: unknown, fallback = ''): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const [jy, jm, jd] = gregorianToJalali(
      raw.getFullYear(),
      raw.getMonth() + 1,
      raw.getDate()
    );
    return formatJalaliString(jy, jm, jd);
  }

  const rawStr = toEnglishDigits(String(raw ?? '').trim());
  if (!rawStr) return fallback;

  // Match YYYY/M/D or YYYY-M-D (optionally followed by time)
  const match = rawStr.match(/^(\d{2,4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?:[\sT].*)?$/);
  if (match) {
    let year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    if (year < 100) {
      year = year >= 80 ? 1300 + year : 1400 + year;
    }

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (year >= 1900 && year <= 2200) {
        const [jy, jm, jd] = gregorianToJalali(year, month, day);
        return formatJalaliString(jy, jm, jd);
      }
      if (year >= 1200 && year <= 1600) {
        const maxDay = getJalaliMonthLength(year, month);
        const safeDay = Math.min(day, maxDay);
        return formatJalaliString(year, month, safeDay);
      }
    }
  }

  // Fallback: keep cleaned string with `/` instead of `-`
  return rawStr.replace(/-/g, '/');
}

/**
 * Converts a Jalali date string to a numeric YYYYMMDD key for accurate chronological sorting.
 */
export function jalaliDateSortKey(raw: string | null | undefined): number {
  const normalized = normalizeJalaliDate(raw, '');
  if (!normalized) return 0;
  const parts = normalized.split('/');
  if (parts.length !== 3) return 0;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return 0;
  return y * 10000 + m * 100 + d;
}

/**
 * Chronological comparator for Jalali date strings (ascending: a < b -> negative).
 */
export function compareJalaliDates(a: string | null | undefined, b: string | null | undefined): number {
  const ka = jalaliDateSortKey(a);
  const kb = jalaliDateSortKey(b);
  if (ka !== kb) return ka - kb;
  return String(a || '').localeCompare(String(b || ''));
}

export function getJalaliWeekdayOffset(jy: number, jm: number, jd: number): number {
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  const date = new Date(gy, gm - 1, gd);
  return (date.getDay() + 1) % 7;
}
