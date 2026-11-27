import { PersianTransactionDTO, TransactionInputPayload } from '../db/transactions.ts';
import {
  compareJalaliDates,
  getTodayJalaliString,
  normalizeJalaliDate,
  toEnglishDigits as jalaliToEnglishDigits,
} from './jalali.ts';

export { compareJalaliDates, normalizeJalaliDate, getTodayJalaliString };

/**
 * Exact columns matching /public/assets/aistudio/testcsv_d946d4e6.csv + 'نام فایل' (Source File):
 * ردیف, تاریخ, نوع تراکنش, حساب/صندوق, دسته‌بندی, شخص / محل, مبلغ (ریال/تومان), توضیحات, نام فایل
 */
export const PERSIAN_COLUMNS = [
  'ردیف',
  'تاریخ',
  'نوع تراکنش',
  'حساب/صندوق',
  'دسته‌بندی',
  'شخص / محل',
  'مبلغ (ریال/تومان)',
  'توضیحات',
  'نام فایل',
] as const;

export type PersianColumnKey = (typeof PERSIAN_COLUMNS)[number];

export interface PersonReportItem {
  personName: string; // شخص / محل
  transactionCount: number;
  totalAmount: number; // مجموع مبلغ (ریال/تومان)
  totalDeposits: number; // مجموع واریزی‌ها (> 0)
  totalWithdrawals: number; // مجموع برداشت‌ها (< 0)
  lastDate: string;
}

export interface FinancialSummaryMetrics {
  totalRecords: number;
  totalDeposits: number;
  totalWithdrawals: number;
  netFlow: number;
}

export type PersonsReportScope =
  | 'all' // شامل اشخاص و تمامی واریزها
  | 'deposits_only' // فقط واریزها
  | 'withdrawals_only' // فقط برداشت‌ها
  | 'persons_category' // فقط دسته‌بندی اشخاص
  | 'all_categories'; // همه دسته‌بندی‌ها به تفکیک شخص/محل

export type DepositPaymentMethod = '' | 'نقدی' | 'بیعانه' | 'چک';

export type CheckStatusType =
  | 'در جریان وصول'
  | 'وصول شده'
  | 'برگشتی'
  | 'واگذار شده';

export interface PaymentDetailsData {
  payerOrDeliverer?: string; // تحویل‌دهنده / واریزکننده
  receiptNumber?: string; // شماره رسید / پیگیری
  contractOrOrder?: string; // بابت قرارداد / سفارش
  settlementDueDate?: string; // مهلت تسویه باقی‌مانده
  checkNumber?: string; // شماره چک
  sayadId?: string; // شناسه صیادی
  checkBank?: string; // بانک صادرکننده
  checkDueDate?: string; // تاریخ سررسید چک
  checkOwner?: string; // صادرکننده / صاحب چک
  checkStatus?: CheckStatusType; // وضعیت چک
  detailsNote?: string; // توضیحات تکمیلی جزییات پرداخت
}

/**
 * Normalizes Persian/Arabic text for consistent matching & grouping:
 * converts Arabic ی/ک variants, replaces ZWNJ (\u200c) with space,
 * collapses consecutive whitespace, trims, and lowercases.
 */
export function normalizePersianText(val: string | null | undefined): string {
  if (!val) return '';
  return String(val)
    .replace(/[\u064A\u0649]/g, 'ی') // Arabic yeh / alef maksura -> Persian yeh
    .replace(/\u0643/g, 'ک') // Arabic kaf -> Persian kaf
    .replace(/\u0629/g, 'ه') // Arabic teh marbuta -> Persian heh
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizePaymentMethod(val: unknown): DepositPaymentMethod {
  const s = normalizePersianText(String(val ?? ''));
  if (s === 'نقدی' || s === 'نقد') return 'نقدی';
  if (s === 'بیعانه' || s === 'پیش پرداخت') return 'بیعانه';
  if (s === 'چک') return 'چک';
  return '';
}

export function parsePaymentDetails(
  raw: string | PaymentDetailsData | null | undefined
): PaymentDetailsData {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  const trimmed = String(raw).trim();
  if (!trimmed) return {};
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        return parsed as PaymentDetailsData;
      }
    } catch {
      // Fallback as plain text note
    }
  }
  return { detailsNote: trimmed };
}

export function serializePaymentDetails(details: PaymentDetailsData): string {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(details || {})) {
    if (typeof v === 'string' && v.trim()) {
      cleaned[k] = v.trim();
    }
  }
  if (Object.keys(cleaned).length === 0) return '';
  return JSON.stringify(cleaned);
}

export function formatPaymentDetailsSummary(
  method: string,
  detailsRaw: string | PaymentDetailsData | null | undefined
): string {
  const d = parsePaymentDetails(detailsRaw);
  const parts: string[] = [];
  if (method === 'چک') {
    if (d.checkNumber) parts.push(`چک ش: ${toPersianDigits(d.checkNumber)}`);
    if (d.sayadId) parts.push(`صیادی: ${toPersianDigits(d.sayadId)}`);
    if (d.checkBank) parts.push(`بانک ${d.checkBank}`);
    if (d.checkDueDate) parts.push(`سررسید: ${toPersianDigits(d.checkDueDate)}`);
    if (d.checkOwner) parts.push(`صاحب چک: ${d.checkOwner}`);
    if (d.checkStatus) parts.push(`وضعیت: ${d.checkStatus}`);
  } else if (method === 'بیعانه') {
    if (d.contractOrOrder) parts.push(`بابت: ${d.contractOrOrder}`);
    if (d.settlementDueDate) parts.push(`مهلت تسویه: ${toPersianDigits(d.settlementDueDate)}`);
    if (d.receiptNumber) parts.push(`رسید: ${toPersianDigits(d.receiptNumber)}`);
    if (d.payerOrDeliverer) parts.push(`پرداخت‌کننده: ${d.payerOrDeliverer}`);
  } else if (method === 'نقدی') {
    if (d.payerOrDeliverer) parts.push(`تحویل‌دهنده: ${d.payerOrDeliverer}`);
    if (d.receiptNumber) parts.push(`شماره رسید: ${toPersianDigits(d.receiptNumber)}`);
  }
  if (d.detailsNote) parts.push(d.detailsNote);
  return parts.join(' | ');
}

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

/** Shared Intl.Collator for fast Persian string sorting across large datasets */
export const PERSIAN_COLLATOR = new Intl.Collator('fa');

/**
 * Converts Persian/Arabic digits in a string to English ASCII digits for numeric parsing.
 */
export function toEnglishDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  return jalaliToEnglishDigits(String(input));
}

/**
 * Converts any ASCII digits in a string or number to authentic Persian digits (۰-۹).
 */
export function toPersianDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

/**
 * Formats a solar hijri date (e.g. 1403/08/15) with Persian digits.
 */
export function formatPersianDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  return toPersianDigits(String(dateStr).trim());
}

/**
 * Safely parses a currency / numeric value (handling commas, decimals like .00, Persian digits, parentheses, minus signs).
 */
export function parsePersianNumber(val: unknown): number {
  if (typeof val === 'number' && !Number.isNaN(val)) {
    return Math.round(val);
  }
  const normalized = toEnglishDigits(String(val ?? '')).trim();
  if (!normalized) return 0;

  // Handle scientific notation (e.g. 1.25E+08 or -5e6)
  const noSpaces = normalized.replace(/[,،\s]/g, '');
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(noSpaces)) {
    const sciParsed = Math.round(Number(noSpaces));
    return Number.isNaN(sciParsed) ? 0 : sciParsed;
  }

  const isNegative =
    normalized.includes('-') ||
    (normalized.startsWith('(') && normalized.endsWith(')'));

  const cleaned = noSpaces.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;

  const parts = cleaned.split('.');
  const numericStr =
    parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('')}` : parts[0];

  const parsed = Math.round(Number(numericStr));
  if (Number.isNaN(parsed)) return 0;
  return isNegative ? -Math.abs(parsed) : parsed;
}

/**
 * Formats a number with localized Persian thousands separators and optional sign,
 * strictly returning authentic Persian digits (۰-۹).
 */
export function formatPersianRial(amount: number, showPlusSign = false): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '۰';
  }
  const absVal = Math.abs(Math.trunc(amount));
  const grouped = absVal.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const persianFormatted = toPersianDigits(grouped);
  if (amount < 0) {
    return `${persianFormatted}-`;
  }
  if (amount > 0 && showPlusSign) {
    return `${persianFormatted}+`;
  }
  return persianFormatted;
}

export function formatPersianCount(count: number): string {
  const absVal = Math.abs(Math.trunc(count || 0));
  const grouped = absVal.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return toPersianDigits(grouped);
}

/**
 * Determines whether a transaction is a withdrawal/expense ('برداشت' -> هزینه) or a deposit ('واریز')
 * strictly based on the 'نوع تراکنش' column (with fallback to amount sign only if unspecified).
 */
export function resolveTransactionNature(
  typeValue: string | null | undefined,
  rawAmount = 0
): 'withdrawal' | 'deposit' {
  const t = normalizePersianText(typeValue);

  // Explicit 'واریز' or 'پرداخت' (Payment / Deposit / Inflow / Credit)
  if (t === 'واریز' || t === 'پرداخت') {
    return 'deposit';
  }
  // Explicit 'برداشت' (Withdrawal / Debit)
  if (t === 'برداشت') {
    return 'withdrawal';
  }

  // Inflows, wages, earnings, deposits
  if (
    t.includes('واریز') ||
    t.includes('دریافت') ||
    t.includes('درآمد') ||
    t.includes('بستانکار') ||
    t.includes('ورود') ||
    t.includes('حقوق') ||
    t.includes('دستمزد') ||
    t.includes('کارکرد') ||
    t.includes('طلب') ||
    t.includes('خدمت') ||
    t.includes('فروش')
  ) {
    return 'deposit';
  }

  // Outflows, costs, expenses, advances
  if (
    t.includes('برداشت') ||
    t.includes('هزینه') ||
    t.includes('مساعده') ||
    t.includes('کسر') ||
    t.includes('بدهکار') ||
    t.includes('خروج')
  ) {
    return 'withdrawal';
  }

  if (t.includes('پرداخت')) {
    return 'deposit';
  }

  return rawAmount < 0 ? 'withdrawal' : 'deposit';
}

/**
 * Computes the signed amount (negative for 'برداشت'/expense, positive for 'واریز'/deposit)
 * based on the 'نوع تراکنش' column.
 */
export function resolveSignedAmountByType(
  rawAmount: number,
  typeValue: string | null | undefined
): number {
  const absVal = Math.abs(Math.trunc(Number(rawAmount) || 0));
  if (absVal === 0) return 0;
  const nature = resolveTransactionNature(typeValue, rawAmount);
  return nature === 'withdrawal' ? -absVal : absVal;
}

/**
 * Determines whether a transaction represents a positive received amount
 * (i.e. a receipt/deposit whose effective amount in the مبلغ column is > 0).
 */
export function isPositiveReceiptTransaction(
  tx: Pick<PersianTransactionDTO, 'نوع تراکنش' | 'مبلغ (ریال/تومان)'>
): boolean {
  const rawAmount = Number(tx['مبلغ (ریال/تومان)']) || 0;
  const signedAmount = resolveSignedAmountByType(rawAmount, tx['نوع تراکنش']);
  return signedAmount > 0;
}

/**
 * Persons Split Report:
 * Groups persons using normalized Persian text (unifying Arabic/Persian ی/ک & ZWNJ)
 * and compares dates chronologically via compareJalaliDates.
 */
export function computePersonsSplitReport(
  rows: PersianTransactionDTO[],
  sortField: 'totalAmount' | 'transactionCount' | 'personName' = 'totalAmount',
  sortOrder: 'asc' | 'desc' = 'desc',
  scope: PersonsReportScope = 'all'
): PersonReportItem[] {
  const filtered = rows.filter((row) => {
    const cat = normalizePersianText(row['دسته‌بندی']);
    const rawAmount = Number(row['مبلغ (ریال/تومان)']) || 0;
    const nature = resolveTransactionNature(row['نوع تراکنش'], rawAmount);
    const isDeposit = nature === 'deposit';
    const isWithdrawal = nature === 'withdrawal';

    if (scope === 'deposits_only') {
      return isDeposit;
    }
    if (scope === 'withdrawals_only') {
      return isWithdrawal;
    }
    if (scope === 'persons_category') {
      return cat === 'اشخاص';
    }
    if (scope === 'all_categories') {
      return true;
    }
    // Default 'all': Includes rows categorized as 'اشخاص', 'حقوق و دستمزد', rows with explicit person, or deposits
    const trimmedPerson = (row['شخص / محل'] || '').trim();
    const hasPerson = Boolean(trimmedPerson && trimmedPerson !== '-' && trimmedPerson !== '0');
    return cat === 'اشخاص' || cat.includes('حقوق') || cat.includes('دستمزد') || isDeposit || hasPerson;
  });

  const grouped = new Map<string, PersonReportItem>();

  for (const row of filtered) {
    let displayPerson = (row['شخص / محل'] || '').trim();
    if (!displayPerson || displayPerson === '-' || displayPerson === '0') {
      displayPerson = (row['دسته‌بندی'] || '').trim() || 'عمومی / نامشخص';
    }

    const groupKey = normalizePersianText(displayPerson) || displayPerson;
    const rawAmount = Number(row['مبلغ (ریال/تومان)']) || 0;
    const signedAmount = resolveSignedAmountByType(rawAmount, row['نوع تراکنش']);
    const rowDate = row['تاریخ'] || '';
    const existing = grouped.get(groupKey);

    if (!existing) {
      grouped.set(groupKey, {
        personName: displayPerson,
        transactionCount: 1,
        totalAmount: signedAmount,
        totalDeposits: signedAmount > 0 ? signedAmount : 0,
        totalWithdrawals: signedAmount < 0 ? signedAmount : 0,
        lastDate: rowDate,
      });
    } else {
      existing.transactionCount += 1;
      existing.totalAmount += signedAmount;
      if (signedAmount > 0) existing.totalDeposits += signedAmount;
      if (signedAmount < 0) existing.totalWithdrawals += signedAmount;
      if (rowDate && compareJalaliDates(rowDate, existing.lastDate) > 0) {
        existing.lastDate = rowDate;
      }
    }
  }

  const result = Array.from(grouped.values());

  result.sort((a, b) => {
    let comparison = 0;
    if (sortField === 'personName') {
      comparison = PERSIAN_COLLATOR.compare(a.personName, b.personName);
    } else if (sortField === 'transactionCount') {
      comparison = a.transactionCount - b.transactionCount;
    } else {
      comparison = a.totalAmount - b.totalAmount;
    }
    return sortOrder === 'asc' ? comparison : -comparison;
  });

  return result;
}

/**
 * Financial Summary:
 * Compute total record count, total deposits ('واریز'), and total withdrawals/expenses ('برداشت' / هزینه)
 * based on the 'نوع تراکنش' column.
 */
export function computeFinancialSummary(
  rows: PersianTransactionDTO[]
): FinancialSummaryMetrics {
  let totalDeposits = 0;
  let totalWithdrawals = 0;

  for (const row of rows) {
    const rawAmount = Number(row['مبلغ (ریال/تومان)']) || 0;
    const signedAmount = resolveSignedAmountByType(rawAmount, row['نوع تراکنش']);
    if (signedAmount > 0) {
      totalDeposits += signedAmount;
    } else if (signedAmount < 0) {
      totalWithdrawals += signedAmount;
    }
  }

  return {
    totalRecords: rows.length,
    totalDeposits,
    totalWithdrawals,
    netFlow: totalDeposits + totalWithdrawals,
  };
}

/**
 * Normalizes arbitrary raw CSV/Excel/JSON row objects into TransactionInputPayload
 * supporting exact headers from testcsv.csv + 'نام فایل' (sourceFile).
 */
export function normalizeRawRow(
  raw: Record<string, unknown>,
  fallbackRowIndex: number,
  fallbackSourceFile = 'ثبت دستی'
): TransactionInputPayload {
  const exactMap = new Map<string, unknown>();
  const normalizedMap = new Map<string, unknown>();

  for (const [key, value] of Object.entries(raw)) {
    if (value === null || value === undefined || String(value).trim() === '') {
      continue;
    }
    const cleanRawKey = key.replace(/^\uFEFF/, '').trim();
    if (!exactMap.has(cleanRawKey)) {
      exactMap.set(cleanRawKey, value);
    }
    const normalizedKey = normalizePersianText(cleanRawKey);
    if (!normalizedMap.has(normalizedKey)) {
      normalizedMap.set(normalizedKey, value);
    }
  }

  // Match in exact priority order of `candidates` in O(1) per candidate
  const getVal = (candidates: string[]): unknown => {
    for (const candidate of candidates) {
      if (exactMap.has(candidate)) {
        return exactMap.get(candidate);
      }
      const normalizedCand = normalizePersianText(candidate);
      if (normalizedMap.has(normalizedCand)) {
        return normalizedMap.get(normalizedCand);
      }
    }
    return undefined;
  };

  const rowNumberRaw = getVal(['ردیف', 'شماره ردیف', 'شماره', 'row', 'rowNumber']);
  const dateRaw = getVal(['تاریخ', 'تاریخ تراکنش', 'تاریخ سند', 'date']);
  const typeRaw = getVal(['نوع تراکنش', 'نوع سند', 'نوع', 'ماهیت', 'type']);
  const accountRaw = getVal([
    'حساب/صندوق',
    'حساب / صندوق',
    'حساب بانکی',
    'حساب',
    'صندوق',
    'بانک',
    'account',
  ]);
  const categoryRaw = getVal(['دسته‌بندی', 'دسته بندی', 'گروه', 'دسته', 'category']);
  const descriptionRaw = getVal([
    'شخص / محل',
    'شخص/محل',
    'نام شخص',
    'طرف حساب',
    'شخص',
    'مخاطب',
    'عنوان',
    'شرح تراکنش',
    'شرح',
    'description',
  ]);
  const amountRaw = getVal([
    'مبلغ (ریال/تومان)',
    'مبلغ (ریال / تومان)',
    'مبلغ (ریال)',
    'مبلغ(ریال)',
    'مبلغ (تومان)',
    'مبلغ(تومان)',
    'مبلغ تراکنش',
    'مبلغ کل',
    'مبلغ',
    'amount',
  ]);
  const debitRaw = getVal(['بدهکار', 'مبلغ بدهکار', 'برداشت', 'مبلغ برداشت', 'debit']);
  const creditRaw = getVal(['بستانکار', 'مبلغ بستانکار', 'واریز', 'مبلغ واریز', 'credit']);
  const noteRaw = getVal(['توضیحات', 'توضیح', 'شرح سند', 'شرح کامل', 'یادداشت', 'note']);
  const sourceFileRaw = getVal([
    'نام فایل',
    'فایل مرجع',
    'فایل',
    'منبع',
    'sourceFile',
    '__sourceFile',
  ]);
  const timeRaw = getVal(['زمان', 'ساعت', 'time']);
  const balanceRaw = getVal(['مانده', 'مانده (ریال)', 'مانده حساب', 'balance']);
  const paymentMethodRaw = getVal(['روش پرداخت', 'نحوه واریز', 'نوع دریافت', 'paymentMethod']);
  const paymentDetailsRaw = getVal(['جزییات پرداخت', 'جزئیات پرداخت', 'paymentDetails']);

  let parsedRawAmount = parsePersianNumber(amountRaw);
  let inferredTypeFromDebitCredit = '';

  if (parsedRawAmount === 0) {
    const debitVal = Math.abs(parsePersianNumber(debitRaw));
    const creditVal = Math.abs(parsePersianNumber(creditRaw));
    if (creditVal > 0 && debitVal === 0) {
      parsedRawAmount = creditVal;
      inferredTypeFromDebitCredit = 'واریز';
    } else if (debitVal > 0 && creditVal === 0) {
      parsedRawAmount = -debitVal;
      inferredTypeFromDebitCredit = 'برداشت';
    } else if (creditVal > 0 || debitVal > 0) {
      const net = creditVal - debitVal;
      parsedRawAmount = net;
      inferredTypeFromDebitCredit = net >= 0 ? 'واریز' : 'برداشت';
    }
  }

  const rowNumber = parsePersianNumber(rowNumberRaw) || fallbackRowIndex;
  const balance = balanceRaw !== undefined ? parsePersianNumber(balanceRaw) : undefined;

  const todayFallback = getTodayJalaliString();
  const date = normalizeJalaliDate(dateRaw, todayFallback) || todayFallback;

  const rawTypeStr = String(typeRaw ?? '').trim() || inferredTypeFromDebitCredit;
  const nature = resolveTransactionNature(rawTypeStr, parsedRawAmount);
  const type = rawTypeStr || (nature === 'withdrawal' ? 'برداشت' : 'واریز');
  const amount = resolveSignedAmountByType(parsedRawAmount, type);

  const account = String(accountRaw ?? 'بانک گردشگری').trim() || 'بانک گردشگری';
  const category = String(categoryRaw ?? 'اشخاص').trim() || 'اشخاص';
  const description = String(descriptionRaw ?? 'بدون شرح').trim() || 'بدون شرح';
  const note = String(noteRaw ?? '').trim();
  const sourceFile = String(sourceFileRaw ?? fallbackSourceFile).trim() || fallbackSourceFile;
  const time =
    timeRaw !== undefined
      ? toEnglishDigits(String(timeRaw)).trim() || undefined
      : undefined;
  const paymentMethod =
    paymentMethodRaw !== undefined
      ? nature === 'deposit'
        ? normalizePaymentMethod(paymentMethodRaw)
        : ''
      : undefined;
  const paymentDetails =
    paymentDetailsRaw !== undefined
      ? nature === 'deposit' && (paymentMethod || paymentMethodRaw)
        ? typeof paymentDetailsRaw === 'object' && paymentDetailsRaw !== null
          ? serializePaymentDetails(paymentDetailsRaw as PaymentDetailsData)
          : serializePaymentDetails(parsePaymentDetails(String(paymentDetailsRaw ?? '')))
        : ''
      : undefined;

  return {
    rowNumber,
    date,
    type,
    account,
    category,
    description,
    amount,
    note,
    sourceFile,
    time,
    balance,
    paymentMethod,
    paymentDetails,
  };
}
