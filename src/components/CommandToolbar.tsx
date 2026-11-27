import React, { useState, useRef, useEffect } from 'react';
import {
  Trash2,
  Search,
  Columns,
  Check,
  RotateCcw,
  ChevronDown,
  X,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import {
  PERSIAN_COLUMNS,
  PersianColumnKey,
  formatPersianCount,
  toPersianDigits,
} from '../lib/financial-processing.ts';
import { WorkspaceTab } from './AppSidebar.tsx';

interface CommandToolbarProps {
  currentUserRole?: 'admin' | 'accountant' | 'viewer';
  canDelete?: boolean;

  // Active Tab
  activeTab: WorkspaceTab;

  // Multi-selection
  selectedIds: number[];
  onClearMultiSelection: () => void;
  onBatchDeleteSelected: () => void;

  // Search & Filters
  searchQuery: string;
  onSearchChange: (query: string) => void;
  filterColumn: 'ALL' | PersianColumnKey;
  onFilterColumnChange: (col: 'ALL' | PersianColumnKey) => void;
  categoryFilter: string;
  onCategoryFilterChange: (cat: string) => void;
  availableCategories: string[];
  sourceFileFilter: string;
  onSourceFileFilterChange: (sf: string) => void;
  availableSourceFiles: string[];
  transactionTypeFilter: 'ALL' | 'deposit' | 'withdrawal';
  onTransactionTypeFilterChange: (type: 'ALL' | 'deposit' | 'withdrawal') => void;
  onClearAllFilters: () => void;

  // Column Visibility
  visibleColumns: Record<PersianColumnKey, boolean>;
  onToggleColumn: (col: PersianColumnKey) => void;
  onSelectAllColumns: () => void;
  onResetDefaultColumns: () => void;
}

export const CommandToolbar: React.FC<CommandToolbarProps> = ({
  currentUserRole = 'accountant',
  canDelete = false,
  activeTab,
  selectedIds,
  onClearMultiSelection,
  onBatchDeleteSelected,
  searchQuery,
  onSearchChange,
  filterColumn,
  onFilterColumnChange,
  categoryFilter,
  onCategoryFilterChange,
  availableCategories,
  sourceFileFilter,
  onSourceFileFilterChange,
  availableSourceFiles,
  transactionTypeFilter,
  onTransactionTypeFilterChange,
  onClearAllFilters,
  visibleColumns,
  onToggleColumn,
  onSelectAllColumns,
  onResetDefaultColumns,
}) => {
  const isAdmin = currentUserRole === 'admin';
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const columnMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
        setColumnMenuOpen(false);
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColumnMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const showSelectionBanner = (canDelete || isAdmin) && selectedIds.length > 0;
  const showLedgerFilters = activeTab === 'all';

  if (!showSelectionBanner && !showLedgerFilters) {
    return null;
  }

  const activeColumnsCount = Object.values(visibleColumns).filter(Boolean).length;
  const isAnyFilterActive =
    searchQuery.trim().length > 0 ||
    filterColumn !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    sourceFileFilter !== 'ALL' ||
    transactionTypeFilter !== 'ALL';

  return (
    <div className="bg-white border border-slate-200/85 rounded-xl overflow-visible">
      {/* Contextual Multi-Row Selection Alert */}
      {showSelectionBanner && (
        <div
          className={`px-3.5 sm:px-4 py-2.5 bg-rose-50/90 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 text-xs ${
            showLedgerFilters ? 'border-b border-rose-200/80 rounded-t-xl' : 'rounded-xl'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="font-bold text-rose-900 tabular-nums">
              {formatPersianCount(selectedIds.length)} رکورد انتخاب شده
            </span>
            <span aria-hidden="true" className="text-rose-300 hidden sm:inline">
              ·
            </span>
            <span className="text-rose-800 font-medium hidden sm:inline">
              آماده برای حذف دسته‌ای از پایگاه داده
            </span>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-1.5">
            <button
              type="button"
              onClick={onBatchDeleteSelected}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف دسته‌ای ({formatPersianCount(selectedIds.length)})</span>
            </button>
            <button
              type="button"
              onClick={onClearMultiSelection}
              className="px-2.5 py-2 sm:py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              لغو انتخاب همه
            </button>
          </div>
        </div>
      )}

      {/* Ledger Instant Search, Filter Bar & Column Visibility */}
      {showLedgerFilters && (
        <div className="p-3 sm:px-4 sm:py-3 space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5">
            {/* Instant Search Bar */}
            <div className="relative w-full lg:flex-1 lg:min-w-[220px] lg:max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="جستجوی آنی (شخص، شرح، مبلغ، تاریخ، حساب...)"
                className="w-full pr-9 pl-8 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 bg-slate-50/60 hover:bg-white transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                  title="پاک کردن جستجو"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Transaction Nature Filter Segmented Control */}
            <div className="grid grid-cols-3 sm:inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200/60 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => onTransactionTypeFilterChange('ALL')}
                className={`px-2.5 py-2 sm:py-1 text-xs font-bold rounded-md transition-colors whitespace-nowrap cursor-pointer text-center ${
                  transactionTypeFilter === 'ALL'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                همه
              </button>
              <button
                type="button"
                onClick={() => onTransactionTypeFilterChange('deposit')}
                className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1 text-xs font-bold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  transactionTypeFilter === 'deposit'
                    ? 'bg-emerald-600 text-white'
                    : 'text-emerald-700 hover:text-emerald-900'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>واریزها (+)</span>
              </button>
              <button
                type="button"
                onClick={() => onTransactionTypeFilterChange('withdrawal')}
                className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1 text-xs font-bold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  transactionTypeFilter === 'withdrawal'
                    ? 'bg-rose-600 text-white'
                    : 'text-rose-700 hover:text-rose-900'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>برداشت‌ها (-)</span>
              </button>
            </div>

            {/* Filter Selects & Column Picker */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
              <select
                value={categoryFilter}
                onChange={(e) => onCategoryFilterChange(e.target.value)}
                className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/70 text-slate-800 hover:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 font-medium cursor-pointer"
              >
                <option value="ALL">همه دسته‌بندی‌ها</option>
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    دسته‌بندی: {cat}
                  </option>
                ))}
              </select>

              {availableSourceFiles.length > 1 && (
                <select
                  value={sourceFileFilter}
                  onChange={(e) => onSourceFileFilterChange(e.target.value)}
                  className="w-full sm:w-auto sm:max-w-[160px] px-2.5 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/70 text-slate-800 hover:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 font-medium truncate cursor-pointer"
                >
                  <option value="ALL">همه فایل‌ها</option>
                  {availableSourceFiles.map((sf) => (
                    <option key={sf} value={sf}>
                      فایل: {sf}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={filterColumn}
                onChange={(e) =>
                  onFilterColumnChange(e.target.value as 'ALL' | PersianColumnKey)
                }
                className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/70 text-slate-800 hover:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 font-medium cursor-pointer"
              >
                <option value="ALL">ستون جستجو: همه</option>
                {PERSIAN_COLUMNS.map((col) => (
                  <option key={col} value={col}>
                    ستون: {col}
                  </option>
                ))}
              </select>

              {/* Column Visibility Dropdown */}
              <div className="relative w-full sm:w-auto" ref={columnMenuRef}>
                <button
                  type="button"
                  onClick={() => setColumnMenuOpen((prev) => !prev)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-2.5 py-2 sm:py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Columns className="w-3.5 h-3.5 text-slate-500" />
                  <span>ستون‌ها</span>
                  <span className="text-[11px] tabular-nums text-slate-500 font-bold">
                    {toPersianDigits(activeColumnsCount)}/{toPersianDigits(PERSIAN_COLUMNS.length)}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      columnMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {columnMenuOpen && (
                  <div className="absolute left-0 mt-2 w-60 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-xl shadow-xl p-2 z-40 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100">
                      <span className="font-bold text-slate-700">ستون‌های جدول</span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={onSelectAllColumns}
                          className="text-teal-700 hover:underline font-semibold cursor-pointer"
                        >
                          همه
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={onResetDefaultColumns}
                          className="text-slate-500 hover:underline cursor-pointer"
                        >
                          پیش‌فرض
                        </button>
                      </div>
                    </div>

                    <div className="max-h-64 overflow-y-auto space-y-0.5">
                      {PERSIAN_COLUMNS.map((col) => {
                        const isActive = visibleColumns[col];
                        return (
                          <button
                            key={col}
                            type="button"
                            onClick={() => onToggleColumn(col)}
                            className={`w-full flex items-center justify-between px-2.5 py-2 sm:py-1.5 rounded-lg text-right transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-teal-50/70 text-teal-900 font-medium'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <span>{col}</span>
                            {isActive && <Check className="w-4 h-4 text-teal-700" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Active Filters Strip */}
          {isAnyFilterActive && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-600">
                <span className="text-slate-400 font-medium text-[11px]">
                  فیلترهای فعال:
                </span>

                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200/80 text-xs hover:bg-teal-100/70 cursor-pointer"
                  >
                    <span>جستجو: «{searchQuery}»</span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {transactionTypeFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => onTransactionTypeFilterChange('ALL')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs border cursor-pointer ${
                      transactionTypeFilter === 'deposit'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200/80'
                        : 'bg-rose-50 text-rose-800 border-rose-200/80'
                    }`}
                  >
                    <span>
                      نوع: {transactionTypeFilter === 'deposit' ? 'واریزی‌ها' : 'برداشت‌ها'}
                    </span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {categoryFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => onCategoryFilterChange('ALL')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200/80 text-xs cursor-pointer"
                  >
                    <span>دسته: {categoryFilter}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {sourceFileFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => onSourceFileFilterChange('ALL')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-800 border border-purple-200/80 text-xs cursor-pointer"
                  >
                    <span>فایل: {sourceFileFilter}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {filterColumn !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => onFilterColumnChange('ALL')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200 text-xs cursor-pointer"
                  >
                    <span>ستون: {filterColumn}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onClearAllFilters}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-800 transition-colors py-1 px-2 hover:bg-rose-50 rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>حذف فیلترها</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
