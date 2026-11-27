import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  FileUp,
  Layers,
  Plus,
  TrendingUp,
  Users,
  Wallet,
  ArrowLeft,
} from 'lucide-react';
import { PersianTransactionDTO } from '../db/transactions.ts';
import {
  PersonReportItem,
  compareJalaliDates,
  formatPersianCount,
  formatPersianDate,
  formatPersianRial,
  isPositiveReceiptTransaction,
  normalizePaymentMethod,
  resolveSignedAmountByType,
  resolveTransactionNature,
  toEnglishDigits,
  toPersianDigits,
} from '../lib/financial-processing.ts';

interface DashboardOverviewProps {
  transactions: PersianTransactionDTO[];
  personsReport: PersonReportItem[];
  canAdd?: boolean;
  canEdit?: boolean;
  canImport?: boolean;
  canViewLedger?: boolean;
  canViewPersons?: boolean;
  canViewReceipts?: boolean;
  onNavigateTab: (tab: 'overview' | 'all' | 'persons' | 'receipts') => void;
  onFilterLedgerType: (type: 'ALL' | 'deposit' | 'withdrawal') => void;
  onFilterLedgerPerson: (personName: string) => void;
  onOpenAddModal: () => void;
  onOpenImportModal: () => void;
  onEditTransaction: (row: PersianTransactionDTO) => void;
}

const PERSIAN_MONTH_NAMES: Record<string, string> = {
  '01': 'فروردین',
  '02': 'اردیبهشت',
  '03': 'خرداد',
  '04': 'تیر',
  '05': 'مرداد',
  '06': 'شهریور',
  '07': 'مهر',
  '08': 'آبان',
  '09': 'آذر',
  '10': 'دی',
  '11': 'بهمن',
  '12': 'اسفند',
};

const DONUT_COLORS = [
  '#0F766E', // teal-700
  '#0284C7', // sky-600
  '#D97706', // amber-600
  '#6366F1', // indigo-500
  '#E11D48', // rose-600
  '#64748B', // slate-500
];

function extractYearMonthKey(dateStr: string): string | null {
  const clean = toEnglishDigits(String(dateStr || '').trim());
  const match = clean.match(/^(\d{4})[\/\-](\d{1,2})/);
  if (!match) return null;
  const year = match[1];
  const month = match[2].padStart(2, '0');
  return `${year}/${month}`;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('/');
  const monthName = PERSIAN_MONTH_NAMES[m] || m;
  return `${monthName} ${toPersianDigits(y.slice(-2))}`;
}

function formatCompactRial(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) {
    return `${toPersianDigits((abs / 1_000_000_000).toFixed(1))} میلیارد`;
  }
  if (abs >= 1_000_000) {
    return `${toPersianDigits(Math.round(abs / 1_000_000))} میلیون`;
  }
  return formatPersianRial(abs, false);
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = React.memo(({
  transactions,
  personsReport,
  canAdd = true,
  canEdit = true,
  canImport = true,
  canViewLedger = true,
  canViewPersons = true,
  canViewReceipts = true,
  onNavigateTab,
  onFilterLedgerType,
  onFilterLedgerPerson,
  onOpenAddModal,
  onOpenImportModal,
  onEditTransaction,
}) => {
  const [chartWindow, setChartWindow] = useState<6 | 12 | 0>(12);
  const [breakdownMode, setBreakdownMode] = useState<'categories' | 'methods'>('categories');
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);

  // 1. Core Financial Aggregates + Receipts Breakdown + Monthly Series
  const analytics = useMemo(() => {
    let totalDeposits = 0;
    let depositCount = 0;
    let totalWithdrawals = 0;
    let withdrawalCount = 0;

    let receiptsTotal = 0;
    let receiptsCount = 0;
    let cashTotal = 0;
    let earnestTotal = 0;
    let checkTotal = 0;
    let unclassifiedReceiptsTotal = 0;

    const categoryExpenses = new Map<string, number>();
    const monthlyMap = new Map<
      string,
      { key: string; deposits: number; withdrawals: number; count: number }
    >();

    for (const tx of transactions) {
      const rawAmount = Number(tx['مبلغ (ریال/تومان)']) || 0;
      const nature = resolveTransactionNature(tx['نوع تراکنش'], rawAmount);
      const signed = resolveSignedAmountByType(rawAmount, tx['نوع تراکنش']);
      const absVal = Math.abs(signed);

      if (signed > 0) {
        totalDeposits += signed;
        depositCount++;
      } else if (signed < 0) {
        totalWithdrawals += absVal;
        withdrawalCount++;
        const cat = (tx['دسته‌بندی'] || 'سایر').trim() || 'سایر';
        categoryExpenses.set(cat, (categoryExpenses.get(cat) || 0) + absVal);
      }

      if (isPositiveReceiptTransaction(tx)) {
        receiptsTotal += absVal;
        receiptsCount++;
        const method = normalizePaymentMethod(tx['روش پرداخت']);
        if (method === 'نقدی') cashTotal += absVal;
        else if (method === 'بیعانه') earnestTotal += absVal;
        else if (method === 'چک') checkTotal += absVal;
        else unclassifiedReceiptsTotal += absVal;
      }

      const ym = extractYearMonthKey(tx['تاریخ']);
      if (ym) {
        let entry = monthlyMap.get(ym);
        if (!entry) {
          entry = { key: ym, deposits: 0, withdrawals: 0, count: 0 };
          monthlyMap.set(ym, entry);
        }
        if (nature === 'deposit') {
          entry.deposits += absVal;
        } else {
          entry.withdrawals += absVal;
        }
        entry.count += 1;
      }
    }

    const netFlow = totalDeposits - totalWithdrawals;
    const totalTurnover = totalDeposits + totalWithdrawals;

    // Sort monthly buckets chronologically
    const allMonths = Array.from(monthlyMap.values()).sort((a, b) =>
      a.key.localeCompare(b.key)
    );

    // Sort expense categories descending, group tail into "سایر موارد"
    const sortedCategories = Array.from(categoryExpenses.entries())
      .sort((a, b) => b[1] - a[1]);
    const topCategories = sortedCategories.slice(0, 5).map(([label, value]) => ({
      label,
      value,
    }));
    if (sortedCategories.length > 5) {
      const restSum = sortedCategories
        .slice(5)
        .reduce((sum, [, val]) => sum + val, 0);
      if (restSum > 0) {
        topCategories.push({ label: 'سایر دسته‌ها', value: restSum });
      }
    }

    const receiptMethodSegments = [
      { label: 'نقدی', value: cashTotal, color: '#059669' },
      { label: 'بیعانه', value: earnestTotal, color: '#D97706' },
      { label: 'چک', value: checkTotal, color: '#4F46E5' },
      { label: 'تعیین‌نشده', value: unclassifiedReceiptsTotal, color: '#94A3B8' },
    ].filter((s) => s.value > 0);

    return {
      totalDeposits,
      depositCount,
      totalWithdrawals,
      withdrawalCount,
      netFlow,
      totalTurnover,
      receiptsTotal,
      receiptsCount,
      cashTotal,
      earnestTotal,
      checkTotal,
      unclassifiedReceiptsTotal,
      allMonths,
      topCategories,
      receiptMethodSegments,
    };
  }, [transactions]);

  const visibleMonths = useMemo(() => {
    if (chartWindow === 0) return analytics.allMonths;
    return analytics.allMonths.slice(-chartWindow);
  }, [analytics.allMonths, chartWindow]);

  const activeMonth = useMemo(() => {
    if (visibleMonths.length === 0) return null;
    if (hoveredMonthKey) {
      const found = visibleMonths.find((m) => m.key === hoveredMonthKey);
      if (found) return found;
    }
    return visibleMonths[visibleMonths.length - 1];
  }, [visibleMonths, hoveredMonthKey]);

  const topPersons = useMemo(() => {
    return [...personsReport]
      .sort(
        (a, b) =>
          b.totalDeposits + Math.abs(b.totalWithdrawals) -
          (a.totalDeposits + Math.abs(a.totalWithdrawals))
      )
      .slice(0, 6);
  }, [personsReport]);

  const recentTransactions = useMemo(() => {
    return [...transactions]
      .sort((a, b) => {
        const dateCmp = compareJalaliDates(b['تاریخ'], a['تاریخ']);
        if (dateCmp !== 0) return dateCmp;
        return (Number(b['ردیف']) || 0) - (Number(a['ردیف']) || 0);
      })
      .slice(0, 6);
  }, [transactions]);

  // Empty Workspace State
  if (transactions.length === 0) {
    return (
      <div className="bg-white border border-slate-200/80 rounded-xl p-10 sm:p-14 text-center max-w-2xl mx-auto my-6">
        <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto mb-4">
          <TrendingUp className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 mb-1.5">
          داشبورد مالی آماده ثبت داده‌های شماست
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 leading-relaxed max-w-md mx-auto mb-6">
          با درون‌ریزی فایل‌های اکسل یا CSV صورت‌حساب بانکی یا ثبت اولین تراکنش دستی، نمودارهای جریان نقدینگی، تراز اشخاص و تفکیک دریافت‌ها به‌صورت خودکار محاسبه می‌شوند.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {canImport && (
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              <span>درون‌ریزی فایل اکسل / CSV</span>
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت اولین تراکنش</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const maxMonthBarVal = Math.max(
    1,
    ...visibleMonths.map((m) => Math.max(m.deposits, m.withdrawals))
  );

  const depositSharePct =
    analytics.totalTurnover > 0
      ? Math.round((analytics.totalDeposits / analytics.totalTurnover) * 100)
      : 0;
  const withdrawalSharePct =
    analytics.totalTurnover > 0 ? 100 - depositSharePct : 0;

  const activeSegments =
    breakdownMode === 'categories'
      ? analytics.topCategories.map((c, idx) => ({
          label: c.label,
          value: c.value,
          color: DONUT_COLORS[idx % DONUT_COLORS.length],
        }))
      : analytics.receiptMethodSegments;
  const segmentsTotal = activeSegments.reduce((s, item) => s + item.value, 0);

  return (
    <div className="space-y-4">
      {/* 1. Executive KPI Strip (4 Equal Cards, Single Elevation) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-3.5">
        {/* KPI 1: Total Deposits */}
        <button
          type="button"
          onClick={() => {
            if (!canViewLedger) return;
            onFilterLedgerType('deposit');
            onNavigateTab('all');
          }}
          className={`text-right bg-white border border-slate-200/85 rounded-xl p-3.5 sm:p-4 transition-colors group ${
            canViewLedger ? 'hover:border-teal-400 cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5 sm:mb-2">
            <span className="font-semibold text-slate-600">مجموع واریزی‌ها</span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums tracking-tight truncate">
            +{formatPersianRial(analytics.totalDeposits, false)}
            <span className="text-xs font-normal text-slate-400 mr-1">ریال</span>
          </div>
          <div className="mt-2 sm:mt-2.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{formatPersianCount(analytics.depositCount)} سند واریز</span>
            <span className="text-emerald-700 font-semibold">
              {toPersianDigits(depositSharePct)}٪ از گردش
            </span>
          </div>
        </button>

        {/* KPI 2: Total Withdrawals */}
        <button
          type="button"
          onClick={() => {
            if (!canViewLedger) return;
            onFilterLedgerType('withdrawal');
            onNavigateTab('all');
          }}
          className={`text-right bg-white border border-slate-200/85 rounded-xl p-3.5 sm:p-4 transition-colors group ${
            canViewLedger ? 'hover:border-rose-300 cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5 sm:mb-2">
            <span className="font-semibold text-slate-600">مجموع برداشت و هزینه‌ها</span>
            <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums tracking-tight truncate">
            {analytics.totalWithdrawals > 0
              ? `-${formatPersianRial(analytics.totalWithdrawals, false)}`
              : '۰'}
            <span className="text-xs font-normal text-slate-400 mr-1">ریال</span>
          </div>
          <div className="mt-2 sm:mt-2.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{formatPersianCount(analytics.withdrawalCount)} سند هزینه</span>
            <span className="text-rose-700 font-semibold">
              {toPersianDigits(withdrawalSharePct)}٪ از گردش
            </span>
          </div>
        </button>

        {/* KPI 3: Net Flow */}
        <button
          type="button"
          onClick={() => {
            if (!canViewLedger) return;
            onFilterLedgerType('ALL');
            onNavigateTab('all');
          }}
          className={`text-right bg-white border border-slate-200/85 rounded-xl p-3.5 sm:p-4 transition-colors ${
            canViewLedger ? 'hover:border-slate-300 cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5 sm:mb-2">
            <span className="font-semibold text-slate-600">تراز خالص دوره</span>
            <Wallet className="w-4 h-4 text-teal-700 shrink-0" />
          </div>
          <div
            className={`text-lg sm:text-xl font-extrabold tabular-nums tracking-tight truncate ${
              analytics.netFlow >= 0 ? 'text-teal-700' : 'text-rose-700'
            }`}
          >
            {formatPersianRial(analytics.netFlow, true)}
            <span className="text-xs font-normal text-slate-400 mr-1">ریال</span>
          </div>
          <div className="mt-2 sm:mt-2.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{formatPersianCount(transactions.length)} کل اسناد</span>
            <span
              className={`font-semibold ${
                analytics.netFlow >= 0 ? 'text-teal-700' : 'text-rose-700'
              }`}
            >
              {analytics.netFlow > 0
                ? 'مازاد تراز'
                : analytics.netFlow < 0
                ? 'کسری تراز'
                : 'متعادل'}
            </span>
          </div>
        </button>

        {/* KPI 4: Positive Receipts Summary */}
        <button
          type="button"
          onClick={() => {
            if (!canViewReceipts) return;
            onNavigateTab('receipts');
          }}
          className={`text-right bg-white border border-slate-200/85 rounded-xl p-3.5 sm:p-4 transition-colors ${
            canViewReceipts ? 'hover:border-teal-400 cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5 sm:mb-2">
            <span className="font-semibold text-slate-600">دریافت‌های نقدی، بیعانه و چک</span>
            <Banknote className="w-4 h-4 text-teal-700 shrink-0" />
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums tracking-tight truncate">
            +{formatPersianRial(analytics.receiptsTotal, false)}
            <span className="text-xs font-normal text-slate-400 mr-1">ریال</span>
          </div>
          <div className="mt-2 sm:mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums truncate">
            <span>{formatPersianCount(analytics.receiptsCount)} فقره</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">
              نقدی {formatCompactRial(analytics.cashTotal)} · چک{' '}
              {formatCompactRial(analytics.checkTotal)}
            </span>
          </div>
        </button>
      </div>

      {/* 2. Analytical Charts Split Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Monthly Cashflow Chart (8 cols) */}
        <div className="lg:col-span-8 bg-white border border-slate-200/85 rounded-xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                روند ماهانه واریز و برداشت
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                مقایسه جریان ورودی و خروجی نقدینگی بر اساس ماه‌های شمسی
              </p>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200/60 text-[11px]">
              <button
                type="button"
                onClick={() => setChartWindow(6)}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  chartWindow === 6
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ۶ ماه اخیر
              </button>
              <button
                type="button"
                onClick={() => setChartWindow(12)}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  chartWindow === 12
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ۱۲ ماه
              </button>
              <button
                type="button"
                onClick={() => setChartWindow(0)}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  chartWindow === 0
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                همه
              </button>
            </div>
          </div>

          {/* Active / Hovered Month Summary Strip */}
          {activeMonth ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-slate-50 rounded-lg border border-slate-200/70 mb-4 text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-800">
                  <span>{formatMonthLabel(activeMonth.key)}</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="font-normal text-slate-500 tabular-nums">
                    {formatPersianCount(activeMonth.count)} سند
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums text-[11px]">
                  <span className="text-emerald-700 font-bold">
                    واریز: +{formatPersianRial(activeMonth.deposits, false)}
                  </span>
                  <span className="text-rose-700 font-bold">
                    برداشت: -{formatPersianRial(activeMonth.withdrawals, false)}
                  </span>
                  <span
                    className={`font-extrabold ${
                      activeMonth.deposits - activeMonth.withdrawals >= 0
                        ? 'text-teal-700'
                        : 'text-rose-700'
                    }`}
                  >
                    خالص:{' '}
                    {formatPersianRial(
                      activeMonth.deposits - activeMonth.withdrawals,
                      true
                    )}
                  </span>
                </div>
              </div>

              {/* Clean Responsive Bar Chart with safe horizontal scroll on >6 months */}
              <div className="relative pt-2">
                <div className="overflow-x-auto pb-1">
                  <div className={visibleMonths.length > 6 ? 'min-w-[440px] sm:min-w-0' : 'w-full'}>
                    <div className="h-44 sm:h-52 flex items-end gap-2 sm:gap-3 border-b border-slate-200 pb-2">
                      {visibleMonths.map((m) => {
                        const depH = Math.max(
                          m.deposits > 0 ? 4 : 0,
                          Math.round((m.deposits / maxMonthBarVal) * 100)
                        );
                        const wdH = Math.max(
                          m.withdrawals > 0 ? 4 : 0,
                          Math.round((m.withdrawals / maxMonthBarVal) * 100)
                        );
                        const isFocused = activeMonth?.key === m.key;

                        return (
                          <div
                            key={m.key}
                            onMouseEnter={() => setHoveredMonthKey(m.key)}
                            onClick={() => setHoveredMonthKey(m.key)}
                            className={`flex-1 min-w-[28px] h-full flex flex-col justify-end items-center gap-1.5 px-0.5 rounded-t-lg transition-colors cursor-pointer ${
                              isFocused ? 'bg-slate-50/90' : 'hover:bg-slate-50/60'
                            }`}
                          >
                            <div className="w-full h-full flex items-end justify-center gap-1 pt-2">
                              <div
                                style={{ height: `${depH}%` }}
                                className={`w-2.5 sm:w-3.5 rounded-t transition-all ${
                                  isFocused ? 'bg-emerald-600' : 'bg-emerald-500/80'
                                }`}
                                title={`واریز: ${formatPersianRial(m.deposits, false)} ریال`}
                              />
                              <div
                                style={{ height: `${wdH}%` }}
                                className={`w-2.5 sm:w-3.5 rounded-t transition-all ${
                                  isFocused ? 'bg-rose-600' : 'bg-rose-400/85'
                                }`}
                                title={`برداشت: ${formatPersianRial(m.withdrawals, false)} ریال`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* X-Axis Month Labels */}
                    <div className="flex items-center gap-2 sm:gap-3 pt-2">
                      {visibleMonths.map((m) => {
                        const isFocused = activeMonth?.key === m.key;
                        return (
                          <div
                            key={m.key}
                            className={`flex-1 min-w-[28px] text-center text-[10px] tabular-nums truncate ${
                              isFocused
                                ? 'font-bold text-slate-900'
                                : 'font-medium text-slate-500'
                            }`}
                          >
                            {formatMonthLabel(m.key)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Legend */}
                <div className="flex items-center justify-end gap-4 mt-3 text-[11px] text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                    <span>واریزی‌ها</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" />
                    <span>برداشت‌ها و هزینه‌ها</span>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="h-52 flex items-center justify-center text-xs text-slate-400">
              تاریخ معتبری برای رسم نمودار ماهانه ثبت نشده است.
            </div>
          )}
        </div>

        {/* Composition Donut & Breakdown (4 cols) */}
        <div className="lg:col-span-4 bg-white border border-slate-200/85 rounded-xl p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-bold text-slate-900">
                سهم و ترکیب مالی
              </h2>

              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200/60 text-[11px]">
                <button
                  type="button"
                  onClick={() => setBreakdownMode('categories')}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                    breakdownMode === 'categories'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  هزینه‌ها
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownMode('methods')}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                    breakdownMode === 'methods'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  دریافت‌ها
                </button>
              </div>
            </div>

            {segmentsTotal === 0 ? (
              <div className="h-52 flex items-center justify-center text-xs text-slate-400">
                داده‌ای برای این بخش ثبت نشده است.
              </div>
            ) : (
              <div className="space-y-4">
                {/* Crisp SVG Donut */}
                <div className="flex items-center justify-center py-1">
                  <div className="relative w-36 h-36">
                    <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                      <circle
                        cx="60"
                        cy="60"
                        r="46"
                        fill="none"
                        stroke="#F1F5F9"
                        strokeWidth="12"
                      />
                      {(() => {
                        const circumference = 2 * Math.PI * 46;
                        let offset = 0;
                        return activeSegments.map((seg) => {
                          const fraction = seg.value / segmentsTotal;
                          const dash = fraction * circumference;
                          const currentOffset = offset;
                          offset += dash;
                          return (
                            <circle
                              key={seg.label}
                              cx="60"
                              cy="60"
                              r="46"
                              fill="none"
                              stroke={seg.color}
                              strokeWidth="12"
                              strokeDasharray={`${Math.max(0, dash - 1.5)} ${circumference}`}
                              strokeDashoffset={-currentOffset}
                              strokeLinecap="butt"
                            />
                          );
                        });
                      })()}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                      <span className="text-[10px] text-slate-500">
                        {breakdownMode === 'categories' ? 'کل هزینه‌ها' : 'کل دریافت‌ها'}
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 tabular-nums mt-0.5">
                        {formatCompactRial(segmentsTotal)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Breakdown Rows */}
                <div className="space-y-2.5">
                  {activeSegments.map((seg) => {
                    const pct = Math.round((seg.value / segmentsTotal) * 100);
                    return (
                      <div key={seg.label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: seg.color }}
                            />
                            <span className="font-semibold text-slate-700 truncate">
                              {seg.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 tabular-nums shrink-0">
                            <span className="font-bold text-slate-900">
                              {formatCompactRial(seg.value)}
                            </span>
                            <span className="text-[11px] text-slate-400 w-8 text-left">
                              {toPersianDigits(pct)}٪
                            </span>
                          </div>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(3, pct)}%`,
                              backgroundColor: seg.color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Operational Bottom Split Row: Top Persons + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Top Persons Balances (6 cols) */}
        <div className="lg:col-span-6 bg-white border border-slate-200/85 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">
                برترین طرف‌های حساب
              </h2>
            </div>
            {canViewPersons && (
              <button
                type="button"
                onClick={() => onNavigateTab('persons')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
              >
                <span>مشاهده همه</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {topPersons.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              هنوز طرف حسابی ثبت نشده است.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {topPersons.map((p, idx) => {
                const isCreditor = p.totalAmount > 0;
                const isDebtor = p.totalAmount < 0;
                return (
                  <button
                    key={p.personName}
                    type="button"
                    onClick={() => canViewLedger && onFilterLedgerPerson(p.personName)}
                    className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-right transition-colors ${
                      canViewLedger ? 'hover:bg-slate-50 cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-5 text-xs font-semibold text-slate-400 tabular-nums shrink-0">
                        {formatPersianCount(idx + 1)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {p.personName}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {formatPersianCount(p.transactionCount)} سند
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span>آخرین: {formatPersianDate(p.lastDate) || '—'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-left shrink-0">
                      <div
                        className={`text-xs font-extrabold tabular-nums ${
                          isCreditor
                            ? 'text-emerald-700'
                            : isDebtor
                            ? 'text-rose-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {formatPersianRial(p.totalAmount, true)}
                        <span className="text-[10px] font-normal text-slate-400 mr-1">
                          ریال
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {isCreditor ? 'بستانکار' : isDebtor ? 'بدهکار' : 'تسویه'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Transactions Feed (6 cols) */}
        <div className="lg:col-span-6 bg-white border border-slate-200/85 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">
                آخرین تراکنش‌ها
              </h2>
            </div>
            {canViewLedger && (
              <button
                type="button"
                onClick={() => {
                  onFilterLedgerType('ALL');
                  onNavigateTab('all');
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
              >
                <span>دفتر کل</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {recentTransactions.map((tx) => {
              const rawAmount = Number(tx['مبلغ (ریال/تومان)']) || 0;
              const signed = resolveSignedAmountByType(rawAmount, tx['نوع تراکنش']);
              const isDeposit = signed > 0;

              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => {
                    if (canEdit) {
                      onEditTransaction(tx);
                    } else if (canViewLedger) {
                      onNavigateTab('all');
                    }
                  }}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-right transition-colors ${
                    canEdit || canViewLedger
                      ? 'hover:bg-slate-50 cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {tx['شخص / محل'] || tx['توضیحات'] || 'تراکنش بدون عنوان'}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5 truncate">
                      <span>{formatPersianDate(tx['تاریخ'])}</span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span>{tx['دسته‌بندی'] || 'سایر'}</span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span>{tx['حساب/صندوق'] || 'بانک گردشگری'}</span>
                    </div>
                  </div>

                  <div className="text-left shrink-0">
                    <div
                      className={`text-xs font-extrabold tabular-nums ${
                        isDeposit ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatPersianRial(signed, true)}
                      <span className="text-[10px] font-normal text-slate-400 mr-1">
                        ریال
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {tx['نوع تراکنش']}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});
