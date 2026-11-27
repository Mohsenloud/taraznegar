import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Calendar, ChevronRight, ChevronLeft, Check } from 'lucide-react';
import { toEnglishDigits, toPersianDigits } from '../lib/financial-processing.ts';

export const JALALI_MONTH_NAMES = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

const WEEKDAY_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const;
const WEEKDAY_FULL = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
  'جمعه',
] as const;

function jalaliTotalDays(jy: number): number {
  const jy1 = jy + 1595;
  return (
    -355668 +
    365 * jy1 +
    Math.floor(jy1 / 33) * 8 +
    Math.floor(((jy1 % 33) + 3) / 4)
  );
}

export function isLeapJalaliYear(jy: number): boolean {
  return jalaliTotalDays(jy + 1) - jalaliTotalDays(jy) === 366;
}

export function getJalaliMonthLength(jy: number, jm: number): number {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  return isLeapJalaliYear(jy) ? 30 : 29;
}

export function jalaliToGregorian(
  jy: number,
  jm: number,
  jd: number
): [number, number, number] {
  const jy1 = jy + 1595;
  let days =
    -355668 +
    365 * jy1 +
    Math.floor(jy1 / 33) * 8 +
    Math.floor(((jy1 % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const isGregLeap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const sal_a = [0, 31, isGregLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) {
    gd -= sal_a[gm];
  }
  return [gy, gm, gd];
}

export function gregorianToJalali(
  gy: number,
  gm: number,
  gd: number
): [number, number, number] {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    g_d_m[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}

/**
 * Returns 0 for Saturday (شنبه) up to 6 for Friday (جمعه)
 */
export function getJalaliWeekday(jy: number, jm: number, jd: number): number {
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  const jsDay = new Date(gy, gm - 1, gd).getDay();
  return (jsDay + 1) % 7;
}

export function formatJalaliString(jy: number, jm: number, jd: number): string {
  const y = String(jy).padStart(4, '0');
  const m = String(jm).padStart(2, '0');
  const d = String(jd).padStart(2, '0');
  return `${y}/${m}/${d}`;
}

export function parseJalaliString(
  raw: string | null | undefined
): [number, number, number] | null {
  if (!raw) return null;
  const cleaned = toEnglishDigits(raw).trim();
  const match = cleaned.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (!match) return null;
  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12) return null;
  const maxDay = getJalaliMonthLength(jy, jm);
  if (jd < 1 || jd > maxDay) return null;
  return [jy, jm, jd];
}

export function getTodayJalali(): [number, number, number] {
  const now = new Date();
  return gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

interface PersianDatePickerProps {
  value: string;
  onChange: (newDate: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
}

export const PersianDatePicker: React.FC<PersianDatePickerProps> = ({
  value,
  onChange,
  placeholder = '1405/08/07',
  required = false,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const todayJalali = useMemo(() => getTodayJalali(), []);
  const parsedValue = useMemo(() => parseJalaliString(value), [value]);

  const [viewYear, setViewYear] = useState<number>(() =>
    parsedValue ? parsedValue[0] : todayJalali[0]
  );
  const [viewMonth, setViewMonth] = useState<number>(() =>
    parsedValue ? parsedValue[1] : todayJalali[1]
  );

  useEffect(() => {
    if (parsedValue) {
      setViewYear(parsedValue[0]);
      setViewMonth(parsedValue[1]);
    }
  }, [parsedValue]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const daysInMonth = getJalaliMonthLength(viewYear, viewMonth);
  const firstDayWeekday = getJalaliWeekday(viewYear, viewMonth, 1);

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    const formatted = formatJalaliString(viewYear, viewMonth, day);
    onChange(formatted);
    setIsOpen(false);
  };

  const handleSelectToday = () => {
    const [ty, tm, td] = todayJalali;
    setViewYear(ty);
    setViewMonth(tm);
    onChange(formatJalaliString(ty, tm, td));
    setIsOpen(false);
  };

  const handleSelectFirstOfMonth = () => {
    onChange(formatJalaliString(viewYear, viewMonth, 1));
    setIsOpen(false);
  };

  const handleSelectEndOfMonth = () => {
    const lastDay = getJalaliMonthLength(viewYear, viewMonth);
    onChange(formatJalaliString(viewYear, viewMonth, lastDay));
    setIsOpen(false);
  };

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = 1395; y <= 1410; y++) {
      years.push(y);
    }
    if (!years.includes(viewYear)) {
      years.push(viewYear);
      years.sort((a, b) => a - b);
    }
    return years;
  }, [viewYear]);

  const readableSelectedDate = useMemo(() => {
    if (!parsedValue) return null;
    const [jy, jm, jd] = parsedValue;
    const weekday = WEEKDAY_FULL[getJalaliWeekday(jy, jm, jd)];
    const monthName = JALALI_MONTH_NAMES[jm - 1];
    return `${weekday} ${toPersianDigits(jd)} ${monthName} ${toPersianDigits(jy)}`;
  }, [parsedValue]);

  return (
    <div ref={containerRef} className="relative w-full" dir="rtl">
      <div className="relative flex items-center">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          required={required}
          dir="ltr"
          className={
            className ||
            'w-full pl-3 pr-9 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 tabular-nums text-left bg-white text-slate-800'
          }
        />
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="absolute right-1.5 p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors cursor-pointer"
          title="انتخاب تاریخ از تقویم شمسی"
        >
          <Calendar className="w-4 h-4" />
        </button>
      </div>

      {isOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsOpen(false);
            }
          }}
          className="fixed inset-0 z-[70] bg-slate-900/45 sm:bg-transparent flex items-end sm:block justify-center p-3 sm:p-0 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-1.5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm sm:w-72 bg-white border border-slate-200 rounded-2xl sm:rounded-xl shadow-2xl p-3.5 sm:p-3 select-none animate-in fade-in zoom-in-95 duration-100"
            dir="rtl"
          >
            {/* Calendar Header: Month & Year Navigation */}
            <div className="flex items-center justify-between gap-1 pb-2.5 mb-2 border-b border-slate-100">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="p-2 sm:p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                title="ماه قبل"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1.5">
                <select
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  className="px-2 py-1.5 sm:py-1 text-xs font-bold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-600 cursor-pointer"
                >
                  {JALALI_MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>

                <select
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  className="px-2 py-1.5 sm:py-1 text-xs font-bold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-600 tabular-nums cursor-pointer"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {toPersianDigits(y)}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleNextMonth}
                className="p-2 sm:p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                title="ماه بعد"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            {/* Weekday Headers */}
            <div className="grid grid-cols-7 gap-1 text-center mb-1">
              {WEEKDAY_SHORT.map((dayName, idx) => (
                <div
                  key={dayName}
                  className={`text-[11px] font-bold py-1 ${
                    idx === 6 ? 'text-rose-600' : 'text-slate-400'
                  }`}
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstDayWeekday }).map((_, idx) => (
                <div key={`empty-${idx}`} className="h-10 sm:h-8" />
              ))}

              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const dayNumber = idx + 1;
                const isSelected =
                  parsedValue !== null &&
                  parsedValue[0] === viewYear &&
                  parsedValue[1] === viewMonth &&
                  parsedValue[2] === dayNumber;
                const isToday =
                  todayJalali[0] === viewYear &&
                  todayJalali[1] === viewMonth &&
                  todayJalali[2] === dayNumber;
                const isFriday = (firstDayWeekday + idx) % 7 === 6;

                return (
                  <button
                    key={dayNumber}
                    type="button"
                    onClick={() => handleSelectDay(dayNumber)}
                    className={`h-10 sm:h-8 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center justify-center cursor-pointer ${
                      isSelected
                        ? 'bg-teal-700 text-white shadow-xs ring-2 ring-teal-600/30'
                        : isToday
                        ? 'bg-teal-50 text-teal-800 border border-teal-400'
                        : isFriday
                        ? 'text-rose-600 hover:bg-rose-50'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {toPersianDigits(dayNumber)}
                  </button>
                );
              })}
            </div>

            {/* Selected Date Readable Preview */}
            {readableSelectedDate && (
              <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
                <span>تاریخ انتخابی:</span>
                <span className="font-bold text-teal-800 flex items-center gap-1">
                  <Check className="w-3 h-3 text-teal-600" />
                  {readableSelectedDate}
                </span>
              </div>
            )}

            {/* Quick Shortcuts Footer */}
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={handleSelectToday}
                className="flex-1 py-2 sm:py-1.5 px-2 text-xs sm:text-[11px] font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer"
              >
                امروز
              </button>
              <button
                type="button"
                onClick={handleSelectFirstOfMonth}
                className="flex-1 py-2 sm:py-1.5 px-2 text-xs sm:text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                اول ماه
              </button>
              <button
                type="button"
                onClick={handleSelectEndOfMonth}
                className="flex-1 py-2 sm:py-1.5 px-2 text-xs sm:text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                آخر ماه
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
