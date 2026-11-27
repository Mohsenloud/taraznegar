import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Edit3,
  Trash2,
  FileSpreadsheet,
  Plus,
  FileUp,
  LayoutGrid,
  Table as TableIcon,
  Calendar,
  Tag,
  FileText,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import { PersianTransactionDTO } from '../db/transactions.ts';
import {
  PERSIAN_COLUMNS,
  PERSIAN_COLLATOR,
  PersianColumnKey,
  formatPersianRial,
  formatPersianCount,
  formatPersianDate,
  resolveTransactionNature,
  resolveSignedAmountByType,
  normalizePaymentMethod,
  parsePaymentDetails,
  formatPaymentDetailsSummary,
  compareJalaliDates,
} from '../lib/financial-processing.ts';
import { useIsMobile } from '../hooks/useIsMobile.ts';
import { TablePagination } from './TablePagination.tsx';

interface TransactionsTableProps {
  rows: PersianTransactionDTO[];
  visibleColumns: Record<PersianColumnKey, boolean>;
  selectedRowId: number | null;
  selectedIds: number[];
  canAdd?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canImport?: boolean;
  onSelectRow: (row: PersianTransactionDTO) => void;
  onToggleRowSelection: (rowId: number) => void;
  onToggleSelectAllVisible: (visibleIds: number[]) => void;
  onClearMultiSelection: () => void;
  onBatchDeleteSelected: () => void;
  onDeleteFilteredRows: () => void;
  onOpenClearAllModal: () => void;
  totalLedgerCount: number;
  onEditRow: (row: PersianTransactionDTO) => void;
  onDeleteRow: (rowId: number) => void;
  onOpenAddModal: () => void;
  onOpenImportModal: () => void;
}

// Proportional fluid width percentages for desktop screens to fit 100% of any viewport
const FLUID_COLUMN_WIDTHS: Record<PersianColumnKey, string> = {
  'ردیف': 'w-[5%] min-w-[55px]',
  'تاریخ': 'w-[9%] min-w-[95px]',
  'نوع تراکنش': 'w-[9%] min-w-[100px]',
  'حساب/صندوق': 'w-[10%] min-w-[110px]',
  'دسته‌بندی': 'w-[9%] min-w-[100px]',
  'شخص / محل': 'w-[15%] min-w-[130px]',
  'مبلغ (ریال/تومان)': 'w-[14%] min-w-[135px]',
  'توضیحات': 'w-[18%] min-w-[160px]',
  'نام فایل': 'w-[11%] min-w-[110px]',
};

export const TransactionsTable: React.FC<TransactionsTableProps> = React.memo(({
  rows,
  visibleColumns,
  selectedRowId,
  selectedIds,
  canAdd = true,
  canEdit = true,
  canDelete = false,
  canImport = true,
  onSelectRow,
  onToggleRowSelection,
  onToggleSelectAllVisible,
  onClearMultiSelection: _onClearMultiSelection,
  onBatchDeleteSelected: _onBatchDeleteSelected,
  onDeleteFilteredRows,
  onOpenClearAllModal,
  totalLedgerCount,
  onEditRow,
  onDeleteRow,
  onOpenAddModal,
  onOpenImportModal,
}) => {
  const [sortCol, setSortCol] = useState<PersianColumnKey>('ردیف');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(100);

  // View mode: 'auto' (table on desktop >=768px, cards on mobile <768px), or manual force 'table' / 'cards'
  const [viewMode, setViewMode] = useState<'auto' | 'table' | 'cards'>('auto');

  // Detect screen size for 'auto' mode via shared matchMedia hook
  const isMobileScreen = useIsMobile();

  const activeColumns = useMemo(
    () => PERSIAN_COLUMNS.filter((col) => visibleColumns[col]),
    [visibleColumns]
  );

  const handleSort = (col: PersianColumnKey) => {
    if (sortCol === col) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortOrder('asc');
    }
    setCurrentPage(1);
  };

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const valA = a[sortCol];
      const valB = b[sortCol];

      let cmp = 0;
      if (sortCol === 'تاریخ') {
        cmp = compareJalaliDates(String(valA ?? ''), String(valB ?? ''));
      } else if (typeof valA === 'number' && typeof valB === 'number') {
        cmp = valA - valB;
      } else {
        cmp = PERSIAN_COLLATOR.compare(String(valA ?? ''), String(valB ?? ''));
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [rows, sortCol, sortOrder]);

  // Clamp page when filtered dataset shrinks & guard against rendering >1000 rows at once
  const effectivePageSize =
    pageSize <= 0 ? (sortedRows.length > 1000 ? 500 : Math.max(1, sortedRows.length)) : pageSize;
  const totalPages = Math.max(1, Math.ceil(sortedRows.length / effectivePageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * effectivePageSize;
    return sortedRows.slice(start, start + effectivePageSize);
  }, [sortedRows, safePage, effectivePageSize]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleIds = useMemo(() => paginatedRows.map((r) => r.id), [paginatedRows]);
  const selectedVisibleCount = useMemo(
    () => visibleIds.filter((id) => selectedSet.has(id)).length,
    [visibleIds, selectedSet]
  );

  const renderSortIcon = (col: PersianColumnKey) => {
    if (sortCol !== col)
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0 opacity-60" />;
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    );
  };

  // Determine whether to show cards or table based on viewMode and screen size
  const showCardView =
    viewMode === 'cards' || (viewMode === 'auto' && isMobileScreen);

  if (sortedRows.length === 0) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-12 text-center shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto mb-3 shadow-xs">
          <FileSpreadsheet className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-slate-800 mb-1">
          هیچ تراکنشی برای نمایش وجود ندارد
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto mb-6 leading-relaxed">
          می‌توانید فایل‌های اکسل (XLSX) یا CSV صورت‌حساب بانکی را درون‌ریزی نمایید یا به صورت دستی تراکنش ثبت کنید.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {canImport && (
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors shadow-xs active:scale-95"
            >
              <FileUp className="w-4 h-4" />
              <span>درون‌ریزی فایل‌های اکسل / CSV</span>
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>افزودن دستی تراکنش</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const allVisibleSelected =
    paginatedRows.length > 0 && selectedVisibleCount === paginatedRows.length;
  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < paginatedRows.length;
  const isFilteredView =
    sortedRows.length > 0 && sortedRows.length < totalLedgerCount;

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
      {/* Top Controls Bar: Compact view mode toggles & batch/clear actions */}
      <div className="px-3 py-2 sm:py-1.5 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200/80 tabular-nums font-bold">
            {formatPersianCount(sortedRows.length)} رکورد
          </span>

          {canDelete && (
            <>
              {showCardView && (
                <button
                  type="button"
                  onClick={() => onToggleSelectAllVisible(visibleIds)}
                  className="px-2 py-0.5 font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  {allVisibleSelected ? 'لغو انتخاب همه' : 'انتخاب همه'}
                </button>
              )}

              {isFilteredView && (
                <button
                  type="button"
                  onClick={onDeleteFilteredRows}
                  className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md transition-colors cursor-pointer"
                  title="حذف دسته‌ای رکوردهای مطابق با فیلتر فعلی"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>حذف فیلترشده ({formatPersianCount(sortedRows.length)})</span>
                </button>
              )}

              {totalLedgerCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenClearAllModal}
                  className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md transition-colors cursor-pointer"
                  title="پاکسازی و حذف کلیه رکوردهای سامانه"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>حذف کل</span>
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Mobile Quick Sort Selector */}
          {showCardView && (
            <div className="flex items-center gap-1">
              <select
                value={sortCol}
                onChange={(e) => setSortCol(e.target.value as PersianColumnKey)}
                className="px-1.5 py-0.5 text-[11px] border border-slate-200 rounded-md bg-white text-slate-700 font-medium focus:ring-1 focus:ring-teal-600"
              >
                <option value="ردیف">ردیف</option>
                <option value="تاریخ">تاریخ</option>
                <option value="مبلغ (ریال/تومان)">مبلغ</option>
                <option value="شخص / محل">شخص / محل</option>
                <option value="نوع تراکنش">نوع</option>
              </select>
              <button
                type="button"
                onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                className="p-0.5 border border-slate-200 rounded-md bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                title="تغییر جهت مرتب‌سازی"
              >
                {sortOrder === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
              </button>
            </div>
          )}

          {/* View Mode Toggle: Auto / Table / Cards */}
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md border border-slate-300/60">
            <button
              type="button"
              onClick={() => setViewMode('auto')}
              title="تطبیق خودکار با اندازه صفحه (جدول در دسکتاپ، کارت در موبایل)"
              className={`px-1.5 py-0.5 rounded text-[11px] font-bold transition-colors cursor-pointer ${
                viewMode === 'auto'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              خودکار
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="نمایش جدولی"
              className={`p-0.5 rounded transition-colors cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TableIcon className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              title="نمایش کارتی موبایل"
              className={`p-0.5 rounded transition-colors cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* VIEW 1: Mobile-Optimized Responsive Card List (<768px or forced 'cards') */}
      {showCardView ? (
        <div className="p-3 sm:p-4 space-y-3 bg-slate-50/50">
          {paginatedRows.map((row) => {
            const isSelected = row.id === selectedRowId;
            const isChecked = selectedSet.has(row.id);
            const rawAmount = Number(row['مبلغ (ریال/تومان)']) || 0;
            const nature = resolveTransactionNature(row['نوع تراکنش'], rawAmount);
            const signedAmount = resolveSignedAmountByType(rawAmount, row['نوع تراکنش']);
            const isDeposit = nature === 'deposit';
            const isWithdrawal = nature === 'withdrawal';

            return (
              <div
                key={row.id}
                onClick={() => onSelectRow(row)}
                className={`p-3.5 rounded-xl border transition-all cursor-pointer relative space-y-2.5 ${
                  isChecked
                    ? 'bg-rose-50/50 border-rose-300 shadow-xs ring-1 ring-rose-300'
                    : isSelected
                    ? 'bg-teal-50/90 border-teal-500 shadow-xs ring-1 ring-teal-500'
                    : 'bg-white border-slate-200/90 hover:border-slate-300 hover:shadow-xs'
                }`}
              >
                {/* Card Header: Checkbox + Person / Place & Transaction Nature Badge */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {canDelete && (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => onToggleRowSelection(row.id)}
                        aria-label={`انتخاب ردیف ${row['ردیف']}`}
                        className="mt-1 w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer shrink-0"
                      />
                    )}
                    <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="tabular-nums text-[11px] font-bold text-slate-400 shrink-0">
                        #{formatPersianCount(row['ردیف'])}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 leading-snug truncate">
                        {row['شخص / محل'] || 'بدون عنوان شخص/محل'}
                      </h4>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        {formatPersianDate(row['تاریخ'])}
                      </span>
                      <span>·</span>
                      <span className="truncate text-slate-600">
                        {row['حساب/صندوق'] || 'بانک گردشگری'}
                      </span>
                    </div>
                  </div>
                  </div>

                  {/* Nature Badge & Payment Method */}
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <div
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold ${
                        isDeposit
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : isWithdrawal
                          ? 'bg-red-50 text-red-800 border border-red-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {isDeposit ? (
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      )}
                      <span>{row['نوع تراکنش']}</span>
                    </div>
                    {!isWithdrawal && normalizePaymentMethod(row['روش پرداخت']) && (
                      <span
                        title={
                          row['جزییات پرداخت']
                            ? formatPaymentDetailsSummary(
                                normalizePaymentMethod(row['روش پرداخت']),
                                parsePaymentDetails(row['جزییات پرداخت'])
                              )
                            : undefined
                        }
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200"
                      >
                        {normalizePaymentMethod(row['روش پرداخت'])}
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Middle: Amount & Category */}
                <div className="flex items-baseline justify-between gap-2 pt-1.5 border-t border-slate-100">
                  <div className="text-xs text-slate-500 flex items-center gap-1 min-w-0">
                    <Tag className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="shrink-0">دسته‌بندی:</span>
                    <strong className="text-slate-700 font-semibold truncate">
                      {row['دسته‌بندی']}
                    </strong>
                  </div>

                  <div className="text-right shrink-0">
                    <span
                      style={{ fontFamily: 'Vazirmatn' }}
                      className={`text-base font-extrabold tabular-nums ${
                        isDeposit
                          ? 'text-emerald-700'
                          : isWithdrawal
                          ? 'text-red-700'
                          : 'text-slate-800'
                      }`}
                    >
                      {formatPersianRial(signedAmount, true)}
                    </span>
                    <span className="text-[11px] text-slate-500 mr-1">ریال</span>
                  </div>
                </div>

                {/* Card Footer: Notes & Source File & Quick Touch Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 min-w-0 flex-1">
                    {row['توضیحات'] ? (
                      <span className="line-clamp-2 leading-relaxed" title={row['توضیحات']}>
                        💬 {row['توضیحات']}
                      </span>
                    ) : (
                      <span className="text-slate-400 italic">بدون توضیحات اضافی</span>
                    )}
                  </div>

                  {/* Actions for Mobile */}
                  <div
                    className="flex items-center gap-1.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onEditRow(row)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 rounded-lg transition-colors min-h-[40px]"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-amber-600" />
                        <span>ویرایش</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => onDeleteRow(row.id)}
                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
                        title="حذف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Source File tag */}
                {row['نام فایل'] && (
                  <div className="text-[10px] text-slate-400 tabular-nums flex items-center gap-1">
                    <FileText className="w-2.5 h-2.5 text-slate-400" />
                    <span>مأخذ: {row['نام فایل']}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* VIEW 2: Desktop Screen-Proportional Responsive Table (>=768px or forced 'table') */
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-bold text-slate-700 select-none">
                {canDelete && (
                  <th className="px-2.5 py-3 border-l border-slate-200/80 w-[38px] text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someVisibleSelected;
                      }}
                      onChange={() => onToggleSelectAllVisible(visibleIds)}
                      aria-label="انتخاب همه ردیف‌ها"
                      title={allVisibleSelected ? 'لغو انتخاب همه' : 'انتخاب همه ردیف‌های نمایش‌داده‌شده'}
                      className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer align-middle"
                    />
                  </th>
                )}
                {activeColumns.map((col) => {
                  const widthClass = FLUID_COLUMN_WIDTHS[col] || 'w-auto min-w-[100px]';
                  return (
                    <th
                      key={col}
                      onClick={() => handleSort(col)}
                      className={`px-3 py-3 border-l border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors ${widthClass}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">{col}</span>
                        {renderSortIcon(col)}
                      </div>
                    </th>
                  );
                })}
                <th className="px-3 py-3 text-center w-[6%] min-w-[68px]">
                  <span>عملیات</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {paginatedRows.map((row) => {
                const isSelected = row.id === selectedRowId;
                const isChecked = selectedSet.has(row.id);
                const rawAmount = Number(row['مبلغ (ریال/تومان)']) || 0;
                const nature = resolveTransactionNature(row['نوع تراکنش'], rawAmount);
                const signedAmount = resolveSignedAmountByType(
                  rawAmount,
                  row['نوع تراکنش']
                );
                const isDeposit = nature === 'deposit';
                const isWithdrawal = nature === 'withdrawal';

                return (
                  <tr
                    key={row.id}
                    onClick={() => onSelectRow(row)}
                    onDoubleClick={() => {
                      if (canEdit) onEditRow(row);
                    }}
                    className={`cursor-pointer transition-colors h-11 ${
                      isChecked
                        ? 'bg-rose-50/60 hover:bg-rose-100/60 font-medium'
                        : isSelected
                        ? 'bg-teal-50/90 hover:bg-teal-100/70 font-medium'
                        : 'hover:bg-slate-50/90'
                    }`}
                  >
                    {canDelete && (
                      <td
                        className="px-2.5 py-2 border-l border-slate-100 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => onToggleRowSelection(row.id)}
                          aria-label={`انتخاب ردیف ${row['ردیف']}`}
                          className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer align-middle"
                        />
                      </td>
                    )}
                    {activeColumns.map((col) => {
                      if (col === 'ردیف') {
                        return (
                          <td
                            key={col}
                            className="px-3 py-2 text-slate-600 font-medium tabular-nums border-l border-slate-100 truncate"
                          >
                            {formatPersianCount(row['ردیف'])}
                          </td>
                        );
                      }
                      if (col === 'تاریخ') {
                        return (
                          <td
                            key={col}
                            className="px-3 py-2 text-slate-600 tabular-nums border-l border-slate-100 truncate text-[11px]"
                          >
                            {formatPersianDate(row['تاریخ'])}
                          </td>
                        );
                      }
                      if (col === 'نوع تراکنش') {
                        const paymentMethod = !isWithdrawal
                          ? normalizePaymentMethod(row['روش پرداخت'])
                          : '';
                        const paymentSummary =
                          paymentMethod && row['جزییات پرداخت']
                            ? formatPaymentDetailsSummary(
                                paymentMethod,
                                parsePaymentDetails(row['جزییات پرداخت'])
                              )
                            : '';
                        return (
                          <td
                            key={col}
                            title={paymentSummary || row['نوع تراکنش']}
                            className={`px-3 py-2 font-bold border-l border-slate-100 truncate ${
                              isWithdrawal ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            <span>{row['نوع تراکنش']}</span>
                            {paymentMethod ? (
                              <span
                                className={`inline-block mr-1.5 px-1.5 py-0.2 rounded text-[10px] font-bold border ${
                                  paymentMethod === 'نقدی'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : paymentMethod === 'بیعانه'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                }`}
                              >
                                {paymentMethod}
                              </span>
                            ) : (
                              <span className="font-normal text-[10px] text-slate-400 mr-1">
                                ({isWithdrawal ? 'هزینه' : 'واریز'})
                              </span>
                            )}
                          </td>
                        );
                      }
                      if (col === 'حساب/صندوق') {
                        return (
                          <td
                            key={col}
                            title={row['حساب/صندوق']}
                            className="px-3 py-2 text-slate-700 border-l border-slate-100 truncate"
                          >
                            {row['حساب/صندوق'] || 'بانک گردشگری'}
                          </td>
                        );
                      }
                      if (col === 'دسته‌بندی') {
                        return (
                          <td
                            key={col}
                            title={row['دسته‌بندی']}
                            className="px-3 py-2 text-slate-700 border-l border-slate-100 truncate"
                          >
                            {row['دسته‌بندی']}
                          </td>
                        );
                      }
                      if (col === 'شخص / محل') {
                        return (
                          <td
                            key={col}
                            title={row['شخص / محل']}
                            className="px-3 py-2 font-bold text-slate-900 border-l border-slate-100 truncate"
                          >
                            {row['شخص / محل']}
                          </td>
                        );
                      }
                      if (col === 'مبلغ (ریال/تومان)') {
                        return (
                          <td
                            key={col}
                            className={`px-3 py-2 font-bold tabular-nums border-l border-slate-100 truncate ${
                              isDeposit
                                ? 'text-emerald-700'
                                : isWithdrawal
                                ? 'text-red-700'
                                : 'text-slate-700'
                            }`}
                          >
                            <span>{formatPersianRial(signedAmount, true)}</span>
                            <span className="font-normal text-[10px] text-slate-400 mr-1">
                              ریال
                            </span>
                          </td>
                        );
                      }
                      if (col === 'توضیحات') {
                        return (
                          <td
                            key={col}
                            title={row['توضیحات'] || ''}
                            className="px-3 py-2 text-slate-600 border-l border-slate-100 truncate max-w-0"
                          >
                            {row['توضیحات'] || '—'}
                          </td>
                        );
                      }
                      if (col === 'نام فایل') {
                        return (
                          <td
                            key={col}
                            title={row['نام فایل']}
                            className="px-3 py-2 text-teal-800 tabular-nums text-[11px] border-l border-slate-100 truncate"
                          >
                            {row['نام فایل'] || 'ثبت دستی'}
                          </td>
                        );
                      }
                      return (
                        <td
                          key={col}
                          title={String(row[col] ?? '')}
                          className="px-3 py-2 text-slate-600 border-l border-slate-100 truncate"
                        >
                          {row[col] || '—'}
                        </td>
                      );
                    })}
                    <td
                      className="px-2 py-1.5 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onEditRow(row)}
                            title="ویرایش رکورد"
                            className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteRow(row.id)}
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
      )}

      {/* Pagination Bar */}
      <TablePagination
        totalItems={sortedRows.length}
        currentPage={safePage}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        itemLabel="تراکنش"
      />
    </div>
  );
});
