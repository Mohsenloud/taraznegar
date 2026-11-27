import React, { useState, useMemo, useEffect, useDeferredValue } from 'react';
import {
  Banknote,
  BookmarkCheck,
  FileCheck2,
  Search,
  Plus,
  Download,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Table as TableIcon,
  LayoutGrid,
  Calendar,
  Eye,
  X,
  Info,
  Users,
} from 'lucide-react';
import { PersianTransactionDTO } from '../db/transactions.ts';
import {
  DepositPaymentMethod,
  CheckStatusType,
  PERSIAN_COLLATOR,
  formatPersianRial,
  formatPersianCount,
  formatPersianDate,
  isPositiveReceiptTransaction,
  normalizePaymentMethod,
  parsePaymentDetails,
  formatPaymentDetailsSummary,
  normalizePersianText,
  compareJalaliDates,
} from '../lib/financial-processing.ts';
import { useIsMobile } from '../hooks/useIsMobile.ts';
import { ReceiptPersonDetailModal } from './ReceiptPersonDetailModal.tsx';
import { TablePagination } from './TablePagination.tsx';

interface ReceiptsTrackingTableProps {
  transactions: PersianTransactionDTO[];
  canAdd?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canExport?: boolean;
  onBatchDeleteRows?: (ids: number[]) => Promise<void>;
  onEditRow: (row: PersianTransactionDTO) => void;
  onDeleteRow: (rowId: number) => void;
  onOpenAddReceiptModal: (
    preferredMethod: DepositPaymentMethod,
    preferredPersonName?: string
  ) => void;
  onQuickAssignMethod?: (
    row: PersianTransactionDTO,
    method: Exclude<DepositPaymentMethod, ''>
  ) => Promise<void>;
}

interface PersonReceiptSummary {
  personName: string;
  rows: PersianTransactionDTO[];
  totalCount: number;
  totalAmount: number;
  cashAmount: number;
  cashCount: number;
  earnestAmount: number;
  earnestCount: number;
  checkAmount: number;
  checkCount: number;
  unclassifiedAmount: number;
  unclassifiedCount: number;
  lastDate: string;
}

type ReceiptMethodFilter = 'ALL' | 'نقدی' | 'بیعانه' | 'چک' | 'UNCLASSIFIED';
type PersonGroupSortKey =
  | 'personName'
  | 'totalCount'
  | 'cashAmount'
  | 'earnestAmount'
  | 'checkAmount'
  | 'totalAmount'
  | 'lastDate';

export const ReceiptsTrackingTable: React.FC<ReceiptsTrackingTableProps> = React.memo(({
  transactions,
  canAdd = true,
  canEdit = true,
  canDelete = false,
  canExport = true,
  onBatchDeleteRows,
  onEditRow,
  onDeleteRow,
  onOpenAddReceiptModal,
  onQuickAssignMethod,
}) => {
  const [methodFilter, setMethodFilter] = useState<ReceiptMethodFilter>('ALL');
  const [checkStatusFilter, setCheckStatusFilter] = useState<'ALL' | CheckStatusType>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [sortKey, setSortKey] = useState<PersonGroupSortKey>('totalAmount');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [viewMode, setViewMode] = useState<'auto' | 'table' | 'cards'>('auto');
  const isMobileScreen = useIsMobile();
  const [selectedPersonName, setSelectedPersonName] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(100);

  // All positive deposit/received transactions
  const positiveReceipts = useMemo(() => {
    return transactions.filter((tx) => isPositiveReceiptTransaction(tx));
  }, [transactions]);

  // Global Summary Metrics across all positive receipts
  const stats = useMemo(() => {
    let cashTotal = 0;
    let cashCount = 0;
    let earnestTotal = 0;
    let earnestCount = 0;
    let checkTotal = 0;
    let checkCount = 0;
    let checkPendingTotal = 0;
    let checkClearedTotal = 0;
    let unclassifiedTotal = 0;
    let unclassifiedCount = 0;

    for (const tx of positiveReceipts) {
      const method = normalizePaymentMethod(tx['روش پرداخت']);
      const amt = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);

      if (method === 'نقدی') {
        cashTotal += amt;
        cashCount++;
      } else if (method === 'بیعانه') {
        earnestTotal += amt;
        earnestCount++;
      } else if (method === 'چک') {
        checkTotal += amt;
        checkCount++;
        const details = tx['جزییات پرداخت']
          ? parsePaymentDetails(tx['جزییات پرداخت'])
          : {};
        if (details.checkStatus === 'وصول شده') {
          checkClearedTotal += amt;
        } else if (details.checkStatus !== 'برگشتی') {
          checkPendingTotal += amt;
        }
      } else {
        unclassifiedTotal += amt;
        unclassifiedCount++;
      }
    }

    return {
      totalAmount: cashTotal + earnestTotal + checkTotal + unclassifiedTotal,
      totalCount: positiveReceipts.length,
      cashTotal,
      cashCount,
      earnestTotal,
      earnestCount,
      checkTotal,
      checkCount,
      checkPendingTotal,
      checkClearedTotal,
      unclassifiedTotal,
      unclassifiedCount,
    };
  }, [positiveReceipts]);

  const resolvePersonGroupKey = (tx: PersianTransactionDTO): string => {
    const rawName = (tx['شخص / محل'] || '').trim();
    if (rawName && rawName !== '-' && rawName !== '0') return rawName;
    return (tx['دسته‌بندی'] || '').trim() || 'بدون عنوان';
  };

  // Filtered individual receipts matching active search & method/status filters
  const filteredReceipts = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();

    return positiveReceipts.filter((tx) => {
      const method = normalizePaymentMethod(tx['روش پرداخت']);
      if (methodFilter === 'UNCLASSIFIED') {
        if (method !== '') return false;
      } else if (methodFilter !== 'ALL' && method !== methodFilter) {
        return false;
      }

      if (checkStatusFilter !== 'ALL') {
        if (method !== 'چک') return false;
        const details = tx['جزییات پرداخت']
          ? parsePaymentDetails(tx['جزییات پرداخت'])
          : {};
        const status = details.checkStatus || 'در جریان وصول';
        if (status !== checkStatusFilter) return false;
      }

      if (!q) return true;
      const methodLabel = method || 'تعیین‌نشده';
      if (
        String(tx['شخص / محل'] || '').toLowerCase().includes(q) ||
        String(tx['تاریخ'] || '').toLowerCase().includes(q) ||
        String(tx['حساب/صندوق'] || '').toLowerCase().includes(q) ||
        String(tx['توضیحات'] || '').toLowerCase().includes(q) ||
        String(tx['مبلغ (ریال/تومان)'] || '').includes(q) ||
        methodLabel.toLowerCase().includes(q)
      ) {
        return true;
      }
      if (!tx['جزییات پرداخت']) return false;
      const details = parsePaymentDetails(tx['جزییات پرداخت']);
      const summary = formatPaymentDetailsSummary(method, details).toLowerCase();
      return summary.includes(q);
    });
  }, [positiveReceipts, methodFilter, checkStatusFilter, deferredSearchQuery]);

  // Group filtered receipts by Person / Place so the main list displays totals per person/place
  const personGroups = useMemo(() => {
    const map = new Map<string, PersonReceiptSummary>();

    for (const tx of filteredReceipts) {
      const displayName = resolvePersonGroupKey(tx);
      const mapKey = normalizePersianText(displayName);
      const method = normalizePaymentMethod(tx['روش پرداخت']);
      const amt = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
      const txDate = tx['تاریخ'] || '';

      let group = map.get(mapKey);
      if (!group) {
        group = {
          personName: displayName,
          rows: [],
          totalCount: 0,
          totalAmount: 0,
          cashAmount: 0,
          cashCount: 0,
          earnestAmount: 0,
          earnestCount: 0,
          checkAmount: 0,
          checkCount: 0,
          unclassifiedAmount: 0,
          unclassifiedCount: 0,
          lastDate: txDate,
        };
        map.set(mapKey, group);
      }

      group.rows.push(tx);
      group.totalCount += 1;
      group.totalAmount += amt;
      if (compareJalaliDates(txDate, group.lastDate) > 0) {
        group.lastDate = txDate;
      }

      if (method === 'نقدی') {
        group.cashAmount += amt;
        group.cashCount += 1;
      } else if (method === 'بیعانه') {
        group.earnestAmount += amt;
        group.earnestCount += 1;
      } else if (method === 'چک') {
        group.checkAmount += amt;
        group.checkCount += 1;
      } else {
        group.unclassifiedAmount += amt;
        group.unclassifiedCount += 1;
      }
    }

    const list = Array.from(map.values());
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'personName') {
        cmp = PERSIAN_COLLATOR.compare(a.personName, b.personName);
      } else if (sortKey === 'lastDate') {
        cmp = compareJalaliDates(a.lastDate, b.lastDate);
      } else {
        cmp = a[sortKey] - b[sortKey];
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [filteredReceipts, sortKey, sortOrder]);

  const effectivePageSize =
    pageSize <= 0 ? (personGroups.length > 1000 ? 500 : 0) : pageSize;
  const totalPages =
    effectivePageSize <= 0 ? 1 : Math.max(1, Math.ceil(personGroups.length / effectivePageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  const paginatedGroups = useMemo(() => {
    if (effectivePageSize <= 0) return personGroups;
    const start = (safePage - 1) * effectivePageSize;
    return personGroups.slice(start, start + effectivePageSize);
  }, [personGroups, safePage, effectivePageSize]);

  const pageOffset = effectivePageSize <= 0 ? 0 : (safePage - 1) * effectivePageSize;

  // Reactive list of ALL positive receipts for the currently open person modal
  const selectedPersonAllRows = useMemo(() => {
    if (!selectedPersonName) return [];
    const targetKey = normalizePersianText(selectedPersonName);
    return positiveReceipts.filter(
      (tx) => normalizePersianText(resolvePersonGroupKey(tx)) === targetKey
    );
  }, [positiveReceipts, selectedPersonName]);

  const handleSort = (key: PersonGroupSortKey) => {
    if (sortKey === key) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortOrder(key === 'personName' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (key: PersonGroupSortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0 opacity-60" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    );
  };

  const handleExportExcel = async () => {
    if (personGroups.length === 0) return;
    const XLSX = await import('xlsx');

    const summaryRows = personGroups.map((g, idx) => ({
      'ردیف': idx + 1,
      'شخص / محل': g.personName,
      'تعداد کل فقره': g.totalCount,
      'مجموع نقدی (ریال)': g.cashAmount,
      'مجموع بیعانه (ریال)': g.earnestAmount,
      'مجموع چک (ریال)': g.checkAmount,
      'سایر / تعیین‌نشده (ریال)': g.unclassifiedAmount,
      'مجموع کل پرداخت‌ها (ریال)': g.totalAmount,
      'آخرین تاریخ دریافت': g.lastDate,
    }));

    const detailRows = filteredReceipts.map((tx) => {
      const method = normalizePaymentMethod(tx['روش پرداخت']);
      const details = parsePaymentDetails(tx['جزییات پرداخت']);
      return {
        'ردیف': tx['ردیف'],
        'تاریخ': tx['تاریخ'],
        'شخص / محل': resolvePersonGroupKey(tx),
        'نحوه دریافت': method || 'تعیین‌نشده',
        'مبلغ (ریال)': Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0),
        'حساب / صندوق': tx['حساب/صندوق'],
        'جزییات پرداخت': formatPaymentDetailsSummary(method, details),
        'توضیحات سند': tx['توضیحات'],
      };
    });

    const workbook = XLSX.utils.book_new();
    workbook.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(summaryRows),
      'جمع بر اساس شخص و محل'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(detailRows),
      'ریز جزییات دریافت‌ها'
    );

    const dateStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `receipts-by-person-${dateStr}.xlsx`);
  };

  const showCardView = viewMode === 'cards' || (viewMode === 'auto' && isMobileScreen);

  return (
    <div className="space-y-3">
      {/* 1. Compact Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {/* Total Positive Receipts */}
        <div
          onClick={() => {
            setMethodFilter('ALL');
            setCheckStatusFilter('ALL');
          }}
          className={`bg-white border rounded-xl px-2.5 sm:px-3 py-2.5 sm:py-2 shadow-2xs cursor-pointer transition-all min-w-0 ${
            methodFilter === 'ALL'
              ? 'border-teal-500 ring-1 ring-teal-500/30'
              : 'border-slate-200/90 hover:border-teal-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-0.5">
            <span className="font-semibold truncate">کل دریافت‌ها</span>
            <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 tabular-nums text-[10px] font-bold shrink-0">
              {formatPersianCount(stats.totalCount)}
            </span>
          </div>
          <div className="text-[13px] min-[400px]:text-sm sm:text-base font-black text-slate-900 tabular-nums truncate">
            +{formatPersianRial(stats.totalAmount, false)}
            <span className="text-[10px] font-normal text-slate-500 mr-1">ریال</span>
          </div>
          {stats.unclassifiedCount > 0 && (
            <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums truncate">
              {formatPersianCount(stats.unclassifiedCount)} تعیین‌نشده ({formatPersianRial(stats.unclassifiedTotal, false)})
            </p>
          )}
        </div>

        {/* Cash Receipts */}
        <div
          onClick={() => setMethodFilter((prev) => (prev === 'نقدی' ? 'ALL' : 'نقدی'))}
          className={`bg-white border rounded-xl px-2.5 sm:px-3 py-2.5 sm:py-2 shadow-2xs cursor-pointer transition-all min-w-0 ${
            methodFilter === 'نقدی'
              ? 'border-emerald-500 ring-1 ring-emerald-500/30'
              : 'border-emerald-200/80 hover:border-emerald-400'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-emerald-800 mb-0.5">
            <span className="font-bold flex items-center gap-1 truncate">
              <Banknote className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>نقدی</span>
            </span>
            <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200/80 tabular-nums text-[10px] font-bold shrink-0">
              {formatPersianCount(stats.cashCount)}
            </span>
          </div>
          <div className="text-[13px] min-[400px]:text-sm sm:text-base font-black text-emerald-700 tabular-nums truncate">
            +{formatPersianRial(stats.cashTotal, false)}
            <span className="text-[10px] font-normal text-emerald-600 mr-1">ریال</span>
          </div>
        </div>

        {/* Earnest / Deposit Receipts */}
        <div
          onClick={() => setMethodFilter((prev) => (prev === 'بیعانه' ? 'ALL' : 'بیعانه'))}
          className={`bg-white border rounded-xl px-2.5 sm:px-3 py-2.5 sm:py-2 shadow-2xs cursor-pointer transition-all min-w-0 ${
            methodFilter === 'بیعانه'
              ? 'border-amber-500 ring-1 ring-amber-500/30'
              : 'border-amber-200/80 hover:border-amber-400'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-amber-800 mb-0.5">
            <span className="font-bold flex items-center gap-1 truncate">
              <BookmarkCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>بیعانه</span>
            </span>
            <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200/80 tabular-nums text-[10px] font-bold shrink-0">
              {formatPersianCount(stats.earnestCount)}
            </span>
          </div>
          <div className="text-[13px] min-[400px]:text-sm sm:text-base font-black text-amber-700 tabular-nums truncate">
            +{formatPersianRial(stats.earnestTotal, false)}
            <span className="text-[10px] font-normal text-amber-600 mr-1">ریال</span>
          </div>
        </div>

        {/* Check Receipts */}
        <div
          onClick={() => setMethodFilter((prev) => (prev === 'چک' ? 'ALL' : 'چک'))}
          className={`bg-white border rounded-xl px-2.5 sm:px-3 py-2.5 sm:py-2 shadow-2xs cursor-pointer transition-all min-w-0 ${
            methodFilter === 'چک'
              ? 'border-indigo-500 ring-1 ring-indigo-500/30'
              : 'border-indigo-200/80 hover:border-indigo-400'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-indigo-800 mb-0.5">
            <span className="font-bold flex items-center gap-1 truncate">
              <FileCheck2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>چک</span>
            </span>
            <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/80 tabular-nums text-[10px] font-bold shrink-0">
              {formatPersianCount(stats.checkCount)}
            </span>
          </div>
          <div className="text-[13px] min-[400px]:text-sm sm:text-base font-black text-indigo-700 tabular-nums truncate">
            +{formatPersianRial(stats.checkTotal, false)}
            <span className="text-[10px] font-normal text-indigo-600 mr-1">ریال</span>
          </div>
          {stats.checkCount > 0 && (
            <p className="text-[10px] text-indigo-600/80 mt-0.5 tabular-nums truncate">
              وصول: {formatPersianRial(stats.checkClearedTotal, false)} | در جریان:{' '}
              {formatPersianRial(stats.checkPendingTotal, false)}
            </p>
          )}
        </div>
      </div>

      {/* 2. Person/Place Summary List Card */}
      <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
        {/* Toolbar Header */}
        <div className="px-3 sm:px-4 py-3 sm:py-3.5 bg-slate-50/80 border-b border-slate-200/80 space-y-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Users className="w-4 h-4 text-teal-700 shrink-0" />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  مجموع دریافتی‌ها به تفکیک شخص / محل
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 tabular-nums text-[11px] font-bold">
                  {formatPersianCount(personGroups.length)} شخص/محل
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 hidden sm:block">
                برای مشاهده ریز جزییات پرداخت‌های نقدی، بیعانه و چک هر شخص یا محل، روی ردیف مربوطه کلیک کنید.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canAdd && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenAddReceiptModal(
                      methodFilter === 'ALL' || methodFilter === 'UNCLASSIFIED'
                        ? 'نقدی'
                        : methodFilter
                    )
                  }
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-2xs transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    ثبت دریافت{' '}
                    {methodFilter === 'ALL' || methodFilter === 'UNCLASSIFIED'
                      ? 'جدید'
                      : methodFilter}
                  </span>
                </button>
              )}

              {canExport && (
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={personGroups.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 rounded-xl transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>خروجی اکسل</span>
                </button>
              )}

              {/* View Mode Toggle */}
              <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg border border-slate-300/60">
                <button
                  type="button"
                  onClick={() => setViewMode('auto')}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                    viewMode === 'auto' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  خودکار
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1 rounded-md cursor-pointer ${
                    viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <TableIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={`p-1 rounded-md cursor-pointer ${
                    viewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Filters Row */}
          <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5 pt-2 border-t border-slate-200/70">
            {/* Search Input */}
            <div className="relative w-full lg:flex-1 lg:min-w-[220px] lg:max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجوی شخص، شماره چک، صیادی، بانک، رسید..."
                className="w-full pr-9 pl-8 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Method Filter Pills */}
              <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl text-[11px] sm:text-xs w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setMethodFilter('ALL');
                    setCheckStatusFilter('ALL');
                  }}
                  className={`px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                    methodFilter === 'ALL'
                      ? 'bg-slate-800 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  همه ({formatPersianCount(stats.totalCount)})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMethodFilter('نقدی');
                    setCheckStatusFilter('ALL');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                    methodFilter === 'نقدی'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>نقدی ({formatPersianCount(stats.cashCount)})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMethodFilter('بیعانه');
                    setCheckStatusFilter('ALL');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                    methodFilter === 'بیعانه'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-amber-700 hover:bg-amber-50'
                  }`}
                >
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  <span>بیعانه ({formatPersianCount(stats.earnestCount)})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMethodFilter('چک')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                    methodFilter === 'چک'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-indigo-700 hover:bg-indigo-50'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>چک ({formatPersianCount(stats.checkCount)})</span>
                </button>
                {stats.unclassifiedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMethodFilter('UNCLASSIFIED');
                      setCheckStatusFilter('ALL');
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                      methodFilter === 'UNCLASSIFIED'
                        ? 'bg-slate-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span>تعیین‌نشده ({formatPersianCount(stats.unclassifiedCount)})</span>
                  </button>
                )}
              </div>

              {/* Check Status Filter */}
              {(methodFilter === 'چک' || (methodFilter === 'ALL' && stats.checkCount > 0)) && (
                <select
                  value={checkStatusFilter}
                  onChange={(e) =>
                    setCheckStatusFilter(e.target.value as 'ALL' | CheckStatusType)
                  }
                  className="w-full sm:w-auto px-3 py-2 sm:py-1.5 text-xs border border-indigo-200 rounded-xl bg-indigo-50/50 text-indigo-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-600 cursor-pointer"
                >
                  <option value="ALL">وضعیت چک: همه</option>
                  <option value="در جریان وصول">در جریان وصول</option>
                  <option value="وصول شده">وصول شده</option>
                  <option value="برگشتی">برگشتی</option>
                  <option value="واگذار شده">واگذار شده</option>
                </select>
              )}
            </div>
          </div>
        </div>

        {/* Empty State */}
        {personGroups.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
              <Banknote className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800">
              مبلغ دریافتی مثبتی مطابق با فیلتر یافت نشد
            </h4>
            <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
              می‌توانید از دکمه «ثبت دریافت» تراکنش واریزی جدید با روش نقدی، بیعانه یا چک ثبت کنید یا فایل صورت‌حساب درون‌ریزی نمایید.
            </p>
            {canAdd && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() =>
                    onOpenAddReceiptModal(
                      methodFilter === 'ALL' || methodFilter === 'UNCLASSIFIED'
                        ? 'نقدی'
                        : methodFilter
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن دریافت جدید</span>
                </button>
              </div>
            )}
          </div>
        ) : showCardView ? (
          /* Mobile Cards View (Grouped by Person/Place) */
          <div className="p-3 sm:p-4 space-y-3 bg-slate-50/50">
            {paginatedGroups.map((group) => (
              <div
                key={group.personName}
                onClick={() => setSelectedPersonName(group.personName)}
                className="p-3.5 rounded-xl bg-white border border-slate-200/90 hover:border-teal-400 hover:shadow-xs transition-all cursor-pointer space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{group.personName}</h4>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      <span>{formatPersianCount(group.totalCount)} فقره</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        آخرین: {formatPersianDate(group.lastDate)}
                      </span>
                    </div>
                  </div>

                  <div className="text-left shrink-0">
                    <div className="text-[10px] text-slate-400">مجموع پرداخت‌ها</div>
                    <div className="text-base font-black text-emerald-700 tabular-nums">
                      +{formatPersianRial(group.totalAmount, false)}{' '}
                      <span className="text-[10px] font-normal text-slate-500">ریال</span>
                    </div>
                  </div>
                </div>

                {/* Breakdown grid */}
                <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 text-[11px]">
                  <div className="p-1.5 rounded-lg bg-emerald-50/70 border border-emerald-100">
                    <div className="text-emerald-800 font-semibold">نقدی</div>
                    <div className="font-bold text-emerald-700 tabular-nums truncate">
                      {group.cashAmount > 0 ? formatPersianRial(group.cashAmount, false) : '—'}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-amber-50/70 border border-amber-100">
                    <div className="text-amber-800 font-semibold">بیعانه</div>
                    <div className="font-bold text-amber-700 tabular-nums truncate">
                      {group.earnestAmount > 0
                        ? formatPersianRial(group.earnestAmount, false)
                        : '—'}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-indigo-50/70 border border-indigo-100">
                    <div className="text-indigo-800 font-semibold">چک</div>
                    <div className="font-bold text-indigo-700 tabular-nums truncate">
                      {group.checkAmount > 0
                        ? formatPersianRial(group.checkAmount, false)
                        : '—'}
                    </div>
                  </div>
                </div>

                {group.unclassifiedAmount > 0 && (
                  <div className="text-[11px] text-slate-600 bg-slate-100 px-2 py-1 rounded-lg tabular-nums">
                    تعیین‌نشده: {formatPersianRial(group.unclassifiedAmount, false)} ریال (
                    {formatPersianCount(group.unclassifiedCount)} مورد)
                  </div>
                )}

                <div className="flex items-center justify-end pt-1">
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-teal-700">
                    <Eye className="w-3.5 h-3.5" />
                    <span>مشاهده جزییات</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Desktop Grouped Summary Table */
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-right text-xs">
              <thead>
                <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-bold text-slate-700 select-none">
                  <th className="px-3 py-3 border-l border-slate-200/80 w-[5%] text-center whitespace-nowrap">
                    ردیف
                  </th>
                  <th
                    onClick={() => handleSort('personName')}
                    className="px-3 py-3 border-l border-slate-200/80 w-[20%] cursor-pointer hover:bg-slate-200/60"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>شخص / محل</span>
                      {renderSortIcon('personName')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('totalCount')}
                    className="px-3 py-3 border-l border-slate-200/80 w-[13%] text-center cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>تعداد و تفکیک</span>
                      {renderSortIcon('totalCount')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('cashAmount')}
                    className="px-3 py-3 border-l border-slate-200/80 w-[12%] cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>نقدی (ریال)</span>
                      {renderSortIcon('cashAmount')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('earnestAmount')}
                    className="px-3 py-3 border-l border-slate-200/80 w-[12%] cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>بیعانه (ریال)</span>
                      {renderSortIcon('earnestAmount')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('checkAmount')}
                    className="px-3 py-3 border-l border-slate-200/80 w-[12%] cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>چک (ریال)</span>
                      {renderSortIcon('checkAmount')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('totalAmount')}
                    className="px-3 py-3 border-l border-slate-200/80 w-[14%] cursor-pointer hover:bg-slate-200/60 whitespace-nowrap bg-emerald-50/50 text-emerald-900"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>مجموع کل پرداخت‌ها</span>
                      {renderSortIcon('totalAmount')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('lastDate')}
                    className="px-3 py-3 border-l border-slate-200/80 w-[7%] cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>آخرین تاریخ</span>
                      {renderSortIcon('lastDate')}
                    </div>
                  </th>
                  <th className="px-2.5 py-3 text-center w-[5%] min-w-[92px] whitespace-nowrap">
                    جزییات
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {paginatedGroups.map((group, idx) => (
                  <tr
                    key={group.personName}
                    onClick={() => setSelectedPersonName(group.personName)}
                    className="hover:bg-teal-50/60 cursor-pointer transition-colors"
                  >
                    <td className="px-3 py-3 border-l border-slate-100 text-center tabular-nums text-slate-500 font-medium">
                      {formatPersianCount(pageOffset + idx + 1)}
                    </td>
                    <td className="px-3 py-3 border-l border-slate-100">
                      <div className="font-bold text-slate-900 text-[13px]">
                        {group.personName}
                      </div>
                      {group.unclassifiedCount > 0 && (
                        <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          شامل {formatPersianCount(group.unclassifiedCount)} مورد تعیین‌نشده (
                          {formatPersianRial(group.unclassifiedAmount, false)} ریال)
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 border-l border-slate-100 text-center">
                      <div className="flex flex-wrap items-center justify-center gap-1">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-bold text-[11px] tabular-nums">
                          {formatPersianCount(group.totalCount)} فقره
                        </span>
                        {group.cashCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold tabular-nums">
                            نقد: {formatPersianCount(group.cashCount)}
                          </span>
                        )}
                        {group.earnestCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold tabular-nums">
                            بیعانه: {formatPersianCount(group.earnestCount)}
                          </span>
                        )}
                        {group.checkCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold tabular-nums">
                            چک: {formatPersianCount(group.checkCount)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 border-l border-slate-100 tabular-nums whitespace-nowrap font-semibold text-emerald-700">
                      {group.cashAmount > 0
                        ? formatPersianRial(group.cashAmount, false)
                        : '—'}
                    </td>
                    <td className="px-3 py-3 border-l border-slate-100 tabular-nums whitespace-nowrap font-semibold text-amber-700">
                      {group.earnestAmount > 0
                        ? formatPersianRial(group.earnestAmount, false)
                        : '—'}
                    </td>
                    <td className="px-3 py-3 border-l border-slate-100 tabular-nums whitespace-nowrap font-semibold text-indigo-700">
                      {group.checkAmount > 0
                        ? formatPersianRial(group.checkAmount, false)
                        : '—'}
                    </td>
                    <td className="px-3 py-3 border-l border-slate-100 tabular-nums whitespace-nowrap bg-emerald-50/30">
                      <span className="font-black text-emerald-800 text-[13px]">
                        +{formatPersianRial(group.totalAmount, false)}
                      </span>
                      <span className="font-normal text-[10px] text-slate-400 mr-1">
                        ریال
                      </span>
                    </td>
                    <td className="px-3 py-3 border-l border-slate-100 tabular-nums whitespace-nowrap text-slate-600 text-[11px]">
                      {formatPersianDate(group.lastDate)}
                    </td>
                    <td
                      className="px-2.5 py-2.5 text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedPersonName(group.personName)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>جزییات</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        <TablePagination
          totalItems={personGroups.length}
          currentPage={safePage}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="شخص / محل"
        />

        {/* Info Footer */}
        {stats.unclassifiedCount > 0 && (
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200/80 flex items-center gap-2 text-[11px] text-slate-600">
            <Info className="w-4 h-4 text-teal-700 shrink-0" />
            <span>
              تعداد{' '}
              <strong className="tabular-nums font-bold text-slate-800">
                {formatPersianCount(stats.unclassifiedCount)}
              </strong>{' '}
              مبلغ دریافتی مثبت با روش «تعیین‌نشده» در مجموع‌ها لحاظ شده است؛ روی شخص/محل مربوطه کلیک کنید تا در پنجره جزییات نوع پرداخت آن‌ها را تعیین نمایید.
            </span>
          </div>
        )}
      </div>

      {/* Dedicated Modal for Viewing Full Receipts & Details of Selected Person/Place */}
      <ReceiptPersonDetailModal
        isOpen={Boolean(selectedPersonName)}
        personName={selectedPersonName}
        personRows={selectedPersonAllRows}
        canAdd={canAdd}
        canEdit={canEdit}
        canDelete={canDelete}
        canExport={canExport}
        onBatchDeleteRows={onBatchDeleteRows}
        onEditRow={onEditRow}
        onDeleteRow={onDeleteRow}
        onOpenAddForPerson={(pName, preferredMethod) =>
          onOpenAddReceiptModal(preferredMethod, pName)
        }
        onQuickAssignMethod={onQuickAssignMethod}
        onClose={() => setSelectedPersonName(null)}
      />
    </div>
  );
});
