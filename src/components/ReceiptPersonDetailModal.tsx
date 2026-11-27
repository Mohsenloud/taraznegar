import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Banknote,
  BookmarkCheck,
  FileCheck2,
  Search,
  Plus,
  Edit3,
  Trash2,
  Download,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Maximize2,
  Minimize2,
  Calendar,
  Building,
  UserCheck,
} from 'lucide-react';
import { PersianTransactionDTO } from '../db/transactions.ts';
import {
  DepositPaymentMethod,
  CheckStatusType,
  formatPersianRial,
  formatPersianCount,
  formatPersianDate,
  toPersianDigits,
  normalizePaymentMethod,
  parsePaymentDetails,
  formatPaymentDetailsSummary,
  compareJalaliDates,
} from '../lib/financial-processing.ts';

interface ReceiptPersonDetailModalProps {
  isOpen: boolean;
  personName: string | null;
  personRows: PersianTransactionDTO[];
  canAdd?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canExport?: boolean;
  onBatchDeleteRows?: (ids: number[]) => Promise<void>;
  onEditRow: (row: PersianTransactionDTO) => void;
  onDeleteRow: (rowId: number) => void;
  onOpenAddForPerson: (
    personName: string,
    preferredMethod: DepositPaymentMethod
  ) => void;
  onQuickAssignMethod?: (
    row: PersianTransactionDTO,
    method: Exclude<DepositPaymentMethod, ''>
  ) => Promise<void>;
  onClose: () => void;
}

type ModalMethodFilter = 'ALL' | 'نقدی' | 'بیعانه' | 'چک' | 'UNCLASSIFIED';
type DetailSortKey = 'rowNumber' | 'date' | 'method' | 'amount' | 'account';

export const ReceiptPersonDetailModal: React.FC<ReceiptPersonDetailModalProps> = ({
  isOpen,
  personName,
  personRows,
  canAdd = true,
  canEdit = true,
  canDelete = false,
  canExport = true,
  onBatchDeleteRows,
  onEditRow,
  onDeleteRow,
  onOpenAddForPerson,
  onQuickAssignMethod,
  onClose,
}) => {
  const [methodFilter, setMethodFilter] = useState<ModalMethodFilter>('ALL');
  const [checkStatusFilter, setCheckStatusFilter] = useState<'ALL' | CheckStatusType>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortKey, setSortKey] = useState<DetailSortKey>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [isMaximized, setIsMaximized] = useState<boolean>(false);
  const [assigningRowId, setAssigningRowId] = useState<number | null>(null);
  const [localSelectedIds, setLocalSelectedIds] = useState<number[]>([]);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState<boolean>(false);
  const [batchDeleting, setBatchDeleting] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    setMethodFilter('ALL');
    setCheckStatusFilter('ALL');
    setSearchQuery('');
    setLocalSelectedIds([]);
    setConfirmBatchDelete(false);
    setBatchDeleting(false);
  }, [isOpen, personName]);

  useEffect(() => {
    const validIds = new Set(personRows.map((r) => r.id));
    setLocalSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [personRows]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const stats = useMemo(() => {
    let cashTotal = 0;
    let cashCount = 0;
    let earnestTotal = 0;
    let earnestCount = 0;
    let checkTotal = 0;
    let checkCount = 0;
    let checkClearedTotal = 0;
    let checkPendingTotal = 0;
    let unclassifiedTotal = 0;
    let unclassifiedCount = 0;

    for (const tx of personRows) {
      const method = normalizePaymentMethod(tx['روش پرداخت']);
      const amt = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
      const details = parsePaymentDetails(tx['جزییات پرداخت']);

      if (method === 'نقدی') {
        cashTotal += amt;
        cashCount++;
      } else if (method === 'بیعانه') {
        earnestTotal += amt;
        earnestCount++;
      } else if (method === 'چک') {
        checkTotal += amt;
        checkCount++;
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
      totalCount: personRows.length,
      cashTotal,
      cashCount,
      earnestTotal,
      earnestCount,
      checkTotal,
      checkCount,
      checkClearedTotal,
      checkPendingTotal,
      unclassifiedTotal,
      unclassifiedCount,
    };
  }, [personRows]);

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = personRows.filter((tx) => {
      const method = normalizePaymentMethod(tx['روش پرداخت']);
      if (methodFilter === 'UNCLASSIFIED') {
        if (method !== '') return false;
      } else if (methodFilter !== 'ALL' && method !== methodFilter) {
        return false;
      }

      const details = parsePaymentDetails(tx['جزییات پرداخت']);
      if (checkStatusFilter !== 'ALL') {
        if (method !== 'چک') return false;
        const status = details.checkStatus || 'در جریان وصول';
        if (status !== checkStatusFilter) return false;
      }

      if (!q) return true;
      const summary = formatPaymentDetailsSummary(method, details).toLowerCase();
      return (
        String(tx['تاریخ'] || '').toLowerCase().includes(q) ||
        String(tx['حساب/صندوق'] || '').toLowerCase().includes(q) ||
        String(tx['توضیحات'] || '').toLowerCase().includes(q) ||
        String(tx['مبلغ (ریال/تومان)'] || '').includes(q) ||
        String(method || 'تعیین‌نشده').toLowerCase().includes(q) ||
        summary.includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'rowNumber') {
        cmp = (Number(a['ردیف']) || 0) - (Number(b['ردیف']) || 0);
      } else if (sortKey === 'date') {
        cmp = compareJalaliDates(String(a['تاریخ'] || ''), String(b['تاریخ'] || ''));
        if (cmp === 0) cmp = (Number(a['ردیف']) || 0) - (Number(b['ردیف']) || 0);
      } else if (sortKey === 'method') {
        cmp = String(a['روش پرداخت'] || 'تعیین‌نشده').localeCompare(
          String(b['روش پرداخت'] || 'تعیین‌نشده'),
          'fa'
        );
      } else if (sortKey === 'account') {
        cmp = String(a['حساب/صندوق'] || '').localeCompare(
          String(b['حساب/صندوق'] || ''),
          'fa'
        );
      } else if (sortKey === 'amount') {
        cmp =
          Math.abs(Number(a['مبلغ (ریال/تومان)']) || 0) -
          Math.abs(Number(b['مبلغ (ریال/تومان)']) || 0);
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [personRows, methodFilter, checkStatusFilter, searchQuery, sortKey, sortOrder]);

  if (!isOpen || !personName) return null;

  const selectedSet = new Set(localSelectedIds);
  const selectedInPerson = filteredAndSortedRows.filter((r) => selectedSet.has(r.id));

  const toggleLocalRowSelection = (rowId: number) => {
    setConfirmBatchDelete(false);
    setLocalSelectedIds((prev) =>
      prev.includes(rowId) ? prev.filter((id) => id !== rowId) : [...prev, rowId]
    );
  };

  const clearLocalSelection = () => {
    setLocalSelectedIds([]);
    setConfirmBatchDelete(false);
  };

  const handleConfirmBatchDelete = async () => {
    const ids = selectedInPerson.map((r) => r.id);
    if (ids.length === 0) return;
    setBatchDeleting(true);
    try {
      if (onBatchDeleteRows) {
        await onBatchDeleteRows(ids);
      } else {
        for (const id of ids) {
          onDeleteRow(id);
        }
      }
      setLocalSelectedIds([]);
      setConfirmBatchDelete(false);
    } finally {
      setBatchDeleting(false);
    }
  };

  const handleSort = (key: DetailSortKey) => {
    if (sortKey === key) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortOrder(key === 'amount' || key === 'date' ? 'desc' : 'asc');
    }
  };

  const renderSortIcon = (key: DetailSortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0 opacity-60" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    );
  };

  const handleQuickAssign = async (
    row: PersianTransactionDTO,
    method: Exclude<DepositPaymentMethod, ''>
  ) => {
    if (!onQuickAssignMethod || assigningRowId === row.id) return;
    setAssigningRowId(row.id);
    try {
      await onQuickAssignMethod(row, method);
    } finally {
      setAssigningRowId(null);
    }
  };

  const handleExportPersonReceipts = async () => {
    if (filteredAndSortedRows.length === 0) return;
    const XLSX = await import('xlsx');
    const rows = filteredAndSortedRows.map((tx) => {
      const method = normalizePaymentMethod(tx['روش پرداخت']);
      const details = parsePaymentDetails(tx['جزییات پرداخت']);
      return {
        'ردیف': tx['ردیف'],
        'تاریخ': tx['تاریخ'],
        'شخص / محل': tx['شخص / محل'],
        'نحوه دریافت': method || 'تعیین‌نشده',
        'مبلغ (ریال)': Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0),
        'حساب / صندوق': tx['حساب/صندوق'],
        'جزییات پرداخت': formatPaymentDetailsSummary(method, details),
        'توضیحات سند': tx['توضیحات'],
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    workbook.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(workbook, worksheet, 'جزییات دریافت‌ها');
    const safeName = personName.replace(/[\\/:*?"<>|]/g, '_').slice(0, 30);
    XLSX.writeFile(workbook, `receipts-${safeName}.xlsx`);
  };

  const renderMethodBadge = (method: DepositPaymentMethod) => {
    if (method === 'نقدی') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <Banknote className="w-3.5 h-3.5 text-emerald-600" />
          <span>نقدی</span>
        </span>
      );
    }
    if (method === 'بیعانه') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
          <BookmarkCheck className="w-3.5 h-3.5 text-amber-600" />
          <span>بیعانه</span>
        </span>
      );
    }
    if (method === 'چک') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
          <FileCheck2 className="w-3.5 h-3.5 text-indigo-600" />
          <span>چک</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
        <span>تعیین‌نشده</span>
      </span>
    );
  };

  const renderCheckStatusBadge = (status?: CheckStatusType) => {
    const s = status || 'در جریان وصول';
    const cls =
      s === 'وصول شده'
        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
        : s === 'برگشتی'
        ? 'bg-red-100 text-red-900 border-red-300'
        : s === 'واگذار شده'
        ? 'bg-slate-100 text-slate-800 border-slate-300'
        : 'bg-blue-100 text-blue-900 border-blue-300';
    return (
      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${cls}`}>
        {s}
      </span>
    );
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex ${
        isMaximized ? 'items-center justify-center p-0' : 'items-end sm:items-center justify-center p-0 sm:p-4'
      }`}
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white flex flex-col overflow-hidden shadow-2xl border border-slate-200 transition-all ${
          isMaximized
            ? 'w-full h-[100dvh] rounded-none'
            : 'w-full max-w-6xl max-h-[95dvh] sm:max-h-[92vh] rounded-t-2xl sm:rounded-2xl'
        }`}
      >
        {/* Modal Header */}
        <div className="px-3.5 sm:px-6 py-3 sm:py-4 bg-gradient-to-l from-teal-800 to-teal-700 text-white flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-lg font-black truncate max-w-[210px] sm:max-w-none">
                  جزییات پرداخت‌ها: {personName}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-[11px] font-bold tabular-nums shrink-0">
                  {formatPersianCount(stats.totalCount)} فقره
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-teal-100 mt-0.5 tabular-nums truncate">
                مجموع دریافتی‌ها: +{formatPersianRial(stats.totalAmount, false)} ریال
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 w-full sm:w-auto justify-end">
            {canAdd && (
              <button
                type="button"
                onClick={() =>
                  onOpenAddForPerson(
                    personName,
                    methodFilter === 'ALL' || methodFilter === 'UNCLASSIFIED'
                      ? 'نقدی'
                      : methodFilter
                  )
                }
                className="flex-1 sm:flex-initial min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-white rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>ثبت دریافت جدید</span>
              </button>
            )}

            {canExport && (
              <button
                type="button"
                onClick={handleExportPersonReceipts}
                disabled={filteredAndSortedRows.length === 0}
                className="min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white rounded-xl transition-colors cursor-pointer"
                title="خروجی اکسل جزییات این شخص/محل"
              >
                <Download className="w-3.5 h-3.5" />
                <span>اکسل</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsMaximized((prev) => !prev)}
              className="hidden sm:inline-flex p-2 hover:bg-white/15 rounded-xl transition-colors cursor-pointer"
              title={isMaximized ? 'حالت پنجره' : 'تمام‌صفحه'}
            >
              {isMaximized ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-2 hover:bg-white/15 rounded-xl transition-colors cursor-pointer"
              title="بستن پنجره"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="px-3.5 sm:px-6 py-2.5 sm:py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5 shrink-0">
          <div className="p-2.5 rounded-xl bg-white border border-slate-200/80 min-w-0">
            <div className="text-[11px] text-slate-500 font-semibold truncate">مجموع کل دریافتی</div>
            <div className="text-xs sm:text-sm font-black text-slate-900 tabular-nums mt-0.5 truncate">
              +{formatPersianRial(stats.totalAmount, false)}{' '}
              <span className="text-[10px] font-normal text-slate-400">ریال</span>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 min-w-0">
            <div className="flex items-center justify-between text-[11px] text-emerald-800 font-bold gap-1">
              <span>نقدی</span>
              <span className="tabular-nums truncate">{formatPersianCount(stats.cashCount)} مورد</span>
            </div>
            <div className="text-xs sm:text-sm font-black text-emerald-700 tabular-nums mt-0.5 truncate">
              +{formatPersianRial(stats.cashTotal, false)}{' '}
              <span className="text-[10px] font-normal text-emerald-600">ریال</span>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 min-w-0">
            <div className="flex items-center justify-between text-[11px] text-amber-800 font-bold gap-1">
              <span>بیعانه</span>
              <span className="tabular-nums truncate">{formatPersianCount(stats.earnestCount)} مورد</span>
            </div>
            <div className="text-xs sm:text-sm font-black text-amber-700 tabular-nums mt-0.5 truncate">
              +{formatPersianRial(stats.earnestTotal, false)}{' '}
              <span className="text-[10px] font-normal text-amber-600">ریال</span>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200/80 min-w-0">
            <div className="flex items-center justify-between text-[11px] text-indigo-800 font-bold gap-1">
              <span>چک</span>
              <span className="tabular-nums truncate">{formatPersianCount(stats.checkCount)} فقره</span>
            </div>
            <div className="text-xs sm:text-sm font-black text-indigo-700 tabular-nums mt-0.5 truncate">
              +{formatPersianRial(stats.checkTotal, false)}{' '}
              <span className="text-[10px] font-normal text-indigo-600">ریال</span>
            </div>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="px-3.5 sm:px-6 py-2.5 bg-white border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shrink-0">
          <div className="relative w-full lg:flex-1 lg:max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در شماره چک، صیادی، بانک، تاریخ، رسید..."
              className="w-full pr-9 pl-8 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-xl bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            {canDelete && selectedInPerson.length > 0 && (
              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                {confirmBatchDelete ? (
                  <>
                    <button
                      type="button"
                      disabled={batchDeleting}
                      onClick={handleConfirmBatchDelete}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 text-[11px] font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {batchDeleting
                          ? 'در حال حذف...'
                          : `تأیید حذف (${formatPersianCount(selectedInPerson.length)})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={batchDeleting}
                      onClick={() => setConfirmBatchDelete(false)}
                      className="px-2.5 py-1.5 sm:py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      انصراف
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirmBatchDelete(true)}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف انتخاب‌شده ({formatPersianCount(selectedInPerson.length)})</span>
                    </button>
                    <button
                      type="button"
                      onClick={clearLocalSelection}
                      className="px-2.5 py-1.5 sm:py-1 text-[11px] font-medium text-slate-600 bg-slate-100 sm:bg-transparent hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      لغو
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl text-[11px] sm:text-xs w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setMethodFilter('ALL');
                  setCheckStatusFilter('ALL');
                }}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg font-bold cursor-pointer ${
                  methodFilter === 'ALL'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:bg-white'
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
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg font-bold cursor-pointer ${
                  methodFilter === 'نقدی'
                    ? 'bg-emerald-600 text-white'
                    : 'text-emerald-700 hover:bg-white'
                }`}
              >
                نقدی ({formatPersianCount(stats.cashCount)})
              </button>
              <button
                type="button"
                onClick={() => {
                  setMethodFilter('بیعانه');
                  setCheckStatusFilter('ALL');
                }}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg font-bold cursor-pointer ${
                  methodFilter === 'بیعانه'
                    ? 'bg-amber-600 text-white'
                    : 'text-amber-700 hover:bg-white'
                }`}
              >
                بیعانه ({formatPersianCount(stats.earnestCount)})
              </button>
              <button
                type="button"
                onClick={() => setMethodFilter('چک')}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg font-bold cursor-pointer ${
                  methodFilter === 'چک'
                    ? 'bg-indigo-600 text-white'
                    : 'text-indigo-700 hover:bg-white'
                }`}
              >
                چک ({formatPersianCount(stats.checkCount)})
              </button>
              {stats.unclassifiedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMethodFilter('UNCLASSIFIED');
                    setCheckStatusFilter('ALL');
                  }}
                  className={`px-2.5 py-1.5 sm:py-1 rounded-lg font-bold cursor-pointer ${
                    methodFilter === 'UNCLASSIFIED'
                      ? 'bg-slate-600 text-white'
                      : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  تعیین‌نشده ({formatPersianCount(stats.unclassifiedCount)})
                </button>
              )}
            </div>

            {(methodFilter === 'چک' || (methodFilter === 'ALL' && stats.checkCount > 0)) && (
              <select
                value={checkStatusFilter}
                onChange={(e) =>
                  setCheckStatusFilter(e.target.value as 'ALL' | CheckStatusType)
                }
                className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 text-xs border border-indigo-200 rounded-xl bg-indigo-50/50 text-indigo-900 font-semibold cursor-pointer"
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

        {/* Scrollable Details Table / Cards */}
        <div className="flex-1 overflow-y-auto bg-slate-50/40">
          {filteredAndSortedRows.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">
                موردی مطابق با فیلتر انتخابی یافت نشد
              </p>
              <p className="text-xs text-slate-500">
                فیلترها را تغییر دهید یا دریافت جدیدی برای این شخص/محل ثبت نمایید.
              </p>
            </div>
          ) : (
            <>
            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-slate-200 bg-white">
              {filteredAndSortedRows.map((tx) => {
                const method = normalizePaymentMethod(tx['روش پرداخت']);
                const details = parsePaymentDetails(tx['جزییات پرداخت']);
                const amt = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
                const isChecked = selectedSet.has(tx.id);

                return (
                  <div
                    key={tx.id}
                    className={`p-3.5 space-y-2.5 transition-colors ${
                      isChecked ? 'bg-rose-50/70' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {canDelete && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleLocalRowSelection(tx.id)}
                            className="w-4 h-4 rounded border-slate-300 text-teal-700 cursor-pointer shrink-0"
                          />
                        )}
                        <span className="text-[11px] font-bold text-slate-500 tabular-nums shrink-0">
                          #{formatPersianCount(tx['ردیف'])}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 tabular-nums">
                          <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                          {formatPersianDate(tx['تاریخ'])}
                        </span>
                      </div>
                      <div className="shrink-0">{renderMethodBadge(method)}</div>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <div className="text-sm font-black text-emerald-700 tabular-nums">
                        +{formatPersianRial(amt, false)}{' '}
                        <span className="text-[10px] font-normal text-slate-400">ریال</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 truncate max-w-[50%]">
                        <Building className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{tx['حساب/صندوق'] || '—'}</span>
                      </span>
                    </div>

                    {/* Details Section */}
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] text-slate-700 space-y-1">
                      {method === 'چک' ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {renderCheckStatusBadge(details.checkStatus)}
                            {details.checkNumber && (
                              <span className="font-bold text-slate-800 tabular-nums">
                                چک {toPersianDigits(details.checkNumber)}
                              </span>
                            )}
                            {details.checkBank && (
                              <span className="text-slate-600">({details.checkBank})</span>
                            )}
                            {details.checkDueDate && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold tabular-nums">
                                سررسید: {toPersianDigits(details.checkDueDate)}
                              </span>
                            )}
                          </div>
                          {(details.sayadId || details.checkOwner || details.detailsNote || tx['توضیحات']) && (
                            <div className="text-slate-500 flex flex-wrap gap-x-2.5 gap-y-0.5">
                              {details.sayadId && (
                                <span className="tabular-nums">صیادی: {toPersianDigits(details.sayadId)}</span>
                              )}
                              {details.checkOwner && <span>صاحب: {details.checkOwner}</span>}
                              {(details.detailsNote || tx['توضیحات']) && (
                                <span>{details.detailsNote || tx['توضیحات']}</span>
                              )}
                            </div>
                          )}
                        </>
                      ) : method === 'بیعانه' ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {details.contractOrOrder && (
                              <span className="font-semibold text-slate-800">
                                بابت: {details.contractOrOrder}
                              </span>
                            )}
                            {details.settlementDueDate && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold tabular-nums">
                                تسویه: {toPersianDigits(details.settlementDueDate)}
                              </span>
                            )}
                          </div>
                          {(details.receiptNumber || details.detailsNote || tx['توضیحات']) && (
                            <div className="text-slate-500 flex flex-wrap gap-x-2.5">
                              {details.receiptNumber && (
                                <span className="tabular-nums">رسید: {toPersianDigits(details.receiptNumber)}</span>
                              )}
                              {(details.detailsNote || tx['توضیحات']) && (
                                <span>{details.detailsNote || tx['توضیحات']}</span>
                              )}
                            </div>
                          )}
                        </>
                      ) : method === 'نقدی' ? (
                        <>
                          <div className="flex flex-wrap items-center gap-x-2.5">
                            {details.payerOrDeliverer && (
                              <span className="font-semibold text-slate-800">
                                تحویل‌دهنده: {details.payerOrDeliverer}
                              </span>
                            )}
                            {details.receiptNumber && (
                              <span className="text-slate-600 tabular-nums">
                                رسید: {toPersianDigits(details.receiptNumber)}
                              </span>
                            )}
                          </div>
                          {(details.detailsNote || tx['توضیحات']) && (
                            <div className="text-slate-500">{details.detailsNote || tx['توضیحات']}</div>
                          )}
                          {!details.payerOrDeliverer &&
                            !details.receiptNumber &&
                            !details.detailsNote &&
                            !tx['توضیحات'] && <div className="text-slate-400">دریافت نقدی</div>}
                        </>
                      ) : (
                        <div className="space-y-1.5">
                          {tx['توضیحات'] && <div className="text-slate-600">{tx['توضیحات']}</div>}
                          {canEdit && onQuickAssignMethod && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span className="text-[10px] text-slate-500">تعیین روش:</span>
                              {(['نقدی', 'بیعانه', 'چک'] as const).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  disabled={assigningRowId === tx.id}
                                  onClick={() => handleQuickAssign(tx, m)}
                                  className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-white hover:bg-teal-50 text-slate-700 hover:text-teal-800 border border-slate-200 hover:border-teal-300 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {m}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {(canEdit || canDelete) && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onEditRow(tx)}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 rounded-xl transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>ویرایش جزییات</span>
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteRow(tx.id)}
                            className="min-h-[40px] min-w-[44px] inline-flex items-center justify-center px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors cursor-pointer"
                            title="حذف رکورد"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block w-full overflow-x-auto">
              <table className="w-full border-collapse text-right text-xs bg-white">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 font-bold text-slate-700 select-none">
                  <tr>
                    {canDelete && (
                      <th className="px-2.5 py-3 border-l border-slate-200/80 w-[36px] text-center">
                        #
                      </th>
                    )}
                    <th
                      onClick={() => handleSort('rowNumber')}
                      className="px-3 py-3 border-l border-slate-200/80 w-[7%] whitespace-nowrap cursor-pointer hover:bg-slate-200/60"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>ردیف</span>
                        {renderSortIcon('rowNumber')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('date')}
                      className="px-3 py-3 border-l border-slate-200/80 w-[10%] whitespace-nowrap cursor-pointer hover:bg-slate-200/60"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>تاریخ</span>
                        {renderSortIcon('date')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('method')}
                      className="px-3 py-3 border-l border-slate-200/80 w-[11%] text-center whitespace-nowrap cursor-pointer hover:bg-slate-200/60"
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>نحوه دریافت</span>
                        {renderSortIcon('method')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('amount')}
                      className="px-3 py-3 border-l border-slate-200/80 w-[15%] whitespace-nowrap cursor-pointer hover:bg-slate-200/60"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>مبلغ (ریال)</span>
                        {renderSortIcon('amount')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('account')}
                      className="px-3 py-3 border-l border-slate-200/80 w-[13%] whitespace-nowrap cursor-pointer hover:bg-slate-200/60"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>حساب / صندوق</span>
                        {renderSortIcon('account')}
                      </div>
                    </th>
                    <th className="px-3 py-3 border-l border-slate-200/80 w-[36%]">
                      جزییات پرداخت و مشخصات سند
                    </th>
                    <th className="px-2.5 py-3 text-center w-[8%] whitespace-nowrap">
                      عملیات
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredAndSortedRows.map((tx) => {
                    const method = normalizePaymentMethod(tx['روش پرداخت']);
                    const details = parsePaymentDetails(tx['جزییات پرداخت']);
                    const amt = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
                    const isChecked = selectedSet.has(tx.id);

                    return (
                      <tr
                        key={tx.id}
                        onDoubleClick={() => canEdit && onEditRow(tx)}
                        className={`transition-colors ${
                          isChecked ? 'bg-rose-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        {canDelete && (
                          <td className="px-2.5 py-2.5 border-l border-slate-100 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleLocalRowSelection(tx.id)}
                              className="w-4 h-4 rounded border-slate-300 text-teal-700 cursor-pointer align-middle"
                            />
                          </td>
                        )}
                        <td className="px-3 py-2.5 tabular-nums text-slate-500 border-l border-slate-100 whitespace-nowrap">
                          {formatPersianCount(tx['ردیف'])}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-slate-700 border-l border-slate-100 whitespace-nowrap text-[11px]">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            {formatPersianDate(tx['تاریخ'])}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 border-l border-slate-100 text-center whitespace-nowrap">
                          {renderMethodBadge(method)}
                        </td>
                        <td className="px-3 py-2.5 border-l border-slate-100 whitespace-nowrap font-extrabold text-emerald-700 tabular-nums">
                          <span>+{formatPersianRial(amt, false)}</span>
                          <span className="font-normal text-[10px] text-slate-400 mr-1">
                            ریال
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 border-l border-slate-100">
                          <span className="inline-flex items-center gap-1 truncate max-w-[140px]">
                            <Building className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{tx['حساب/صندوق'] || '—'}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5 border-l border-slate-100 text-slate-700">
                          {method === 'چک' ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {renderCheckStatusBadge(details.checkStatus)}
                                {details.checkNumber && (
                                  <span className="text-[11px] font-bold text-slate-800 tabular-nums">
                                    شماره چک: {toPersianDigits(details.checkNumber)}
                                  </span>
                                )}
                                {details.checkBank && (
                                  <span className="text-[11px] text-slate-600">
                                    ({details.checkBank})
                                  </span>
                                )}
                                {details.checkDueDate && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold tabular-nums">
                                    سررسید: {toPersianDigits(details.checkDueDate)}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3">
                                {details.sayadId && (
                                  <span className="tabular-nums">
                                    صیادی: {toPersianDigits(details.sayadId)}
                                  </span>
                                )}
                                {details.checkOwner && (
                                  <span>صاحب چک: {details.checkOwner}</span>
                                )}
                                {(details.detailsNote || tx['توضیحات']) && (
                                  <span>{details.detailsNote || tx['توضیحات']}</span>
                                )}
                              </div>
                            </div>
                          ) : method === 'بیعانه' ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {details.contractOrOrder && (
                                  <span className="font-semibold text-slate-800">
                                    بابت: {details.contractOrOrder}
                                  </span>
                                )}
                                {details.settlementDueDate && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold tabular-nums">
                                    مهلت تسویه: {toPersianDigits(details.settlementDueDate)}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3">
                                {details.receiptNumber && (
                                  <span className="tabular-nums">
                                    رسید: {toPersianDigits(details.receiptNumber)}
                                  </span>
                                )}
                                {(details.detailsNote || tx['توضیحات']) && (
                                  <span>{details.detailsNote || tx['توضیحات']}</span>
                                )}
                              </div>
                            </div>
                          ) : method === 'نقدی' ? (
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-x-3 text-[11px]">
                                {details.payerOrDeliverer && (
                                  <span className="font-semibold text-slate-800">
                                    تحویل‌دهنده: {details.payerOrDeliverer}
                                  </span>
                                )}
                                {details.receiptNumber && (
                                  <span className="text-slate-600 tabular-nums">
                                    شماره رسید: {toPersianDigits(details.receiptNumber)}
                                  </span>
                                )}
                              </div>
                              {(details.detailsNote || tx['توضیحات']) && (
                                <div className="text-[11px] text-slate-500">
                                  {details.detailsNote || tx['توضیحات']}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              {tx['توضیحات'] && (
                                <div className="text-[11px] text-slate-600">
                                  {tx['توضیحات']}
                                </div>
                              )}
                              {canEdit && onQuickAssignMethod && (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10px] text-slate-400 ml-1">
                                    تعیین روش:
                                  </span>
                                  {(['نقدی', 'بیعانه', 'چک'] as const).map((m) => (
                                    <button
                                      key={m}
                                      type="button"
                                      disabled={assigningRowId === tx.id}
                                      onClick={() => handleQuickAssign(tx, m)}
                                      className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 hover:bg-teal-50 text-slate-700 hover:text-teal-800 border border-slate-200 hover:border-teal-300 transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      {m}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onEditRow(tx)}
                                title="ویرایش دریافت و جزییات"
                                className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => onDeleteRow(tx.id)}
                                title="حذف رکورد"
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-slate-600 text-center sm:text-right">
            نمایش{' '}
            <strong className="tabular-nums font-bold text-slate-900">
              {formatPersianCount(filteredAndSortedRows.length)}
            </strong>{' '}
            از مجموع{' '}
            <strong className="tabular-nums font-bold text-slate-900">
              {formatPersianCount(stats.totalCount)}
            </strong>{' '}
            دریافتی برای «{personName}»
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-4 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer"
          >
            بستن پنجره
          </button>
        </div>
      </div>
    </div>
  );
};
