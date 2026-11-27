import React from 'react';
import { ChevronRight, ChevronLeft, ChevronsRight, ChevronsLeft } from 'lucide-react';
import { formatPersianCount } from '../lib/financial-processing.ts';

interface TablePaginationProps {
  totalItems: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  itemLabel?: string;
}

const PAGE_SIZE_OPTIONS = [50, 100, 200, 500, 0] as const; // 0 = همه (فقط تا ۱٬۰۰۰ رکورد)
const MAX_SHOW_ALL_ITEMS = 1000;

export const TablePagination: React.FC<TablePaginationProps> = ({
  totalItems,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  itemLabel = 'رکورد',
}) => {
  if (totalItems === 0) return null;

  const allowShowAll = totalItems <= MAX_SHOW_ALL_ITEMS;
  const availableOptions = allowShowAll
    ? PAGE_SIZE_OPTIONS
    : PAGE_SIZE_OPTIONS.filter((opt) => opt !== 0);
  const effectivePageSize =
    pageSize <= 0 ? (allowShowAll ? totalItems : 500) : pageSize;
  const displaySelectValue =
    pageSize <= 0 && !allowShowAll ? 500 : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * effectivePageSize + 1;
  const endIndex = Math.min(totalItems, safePage * effectivePageSize);

  return (
    <div className="px-3 sm:px-4 py-2.5 sm:py-2 bg-slate-50/90 border-t border-slate-200/80 flex flex-col sm:flex-row sm:flex-wrap items-center justify-between gap-2.5 sm:gap-2 text-[11px] text-slate-600">
      {/* Range summary & page size selector */}
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 sm:gap-3 w-full sm:w-auto">
        <span className="tabular-nums">
          نمایش{' '}
          <strong className="text-slate-900 font-bold">
            {formatPersianCount(startIndex)} تا {formatPersianCount(endIndex)}
          </strong>{' '}
          از{' '}
          <strong className="text-slate-900 font-bold">
            {formatPersianCount(totalItems)}
          </strong>{' '}
          {itemLabel}
        </span>

        <div className="flex items-center gap-1">
          <span className="text-slate-500">تعداد در صفحه:</span>
          <select
            value={displaySelectValue}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="px-2 py-1 sm:py-0.5 text-[11px] font-semibold border border-slate-200 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-600 cursor-pointer tabular-nums"
          >
            {availableOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 0 ? 'همه' : formatPersianCount(opt)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Navigation controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5 sm:gap-1 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={safePage <= 1}
            className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 sm:p-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            title="صفحه اول"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onPageChange(safePage - 1)}
            disabled={safePage <= 1}
            className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-0.5 px-2.5 sm:px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
            title="صفحه قبل"
          >
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">قبلی</span>
          </button>

          <span className="px-2.5 py-1 font-bold text-slate-800 tabular-nums">
            صفحه {formatPersianCount(safePage)} از {formatPersianCount(totalPages)}
          </span>

          <button
            type="button"
            onClick={() => onPageChange(safePage + 1)}
            disabled={safePage >= totalPages}
            className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-0.5 px-2.5 sm:px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
            title="صفحه بعد"
          >
            <span className="hidden sm:inline">بعدی</span>
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onPageChange(totalPages)}
            disabled={safePage >= totalPages}
            className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 sm:p-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            title="صفحه آخر"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
